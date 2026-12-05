import { beforeEach, describe, expect, it, vi } from "vitest";
import { MASKED_CONTACT } from "@/lib/relay/io-contact";

const RAW_BILL = "raw-bill-to-value";
const RAW_FROM = "raw-from-value";
const LEAK = 'relation "invoices" does not exist';

const { getAuthenticatedUser, createInvoiceFromIO, getShowProfileByUserId, isShowsAdmin, state } =
  vi.hoisted(() => ({
    getAuthenticatedUser: vi.fn(),
    createInvoiceFromIO: vi.fn(),
    getShowProfileByUserId: vi.fn(),
    isShowsAdmin: vi.fn(),
    state: { data: [] as unknown[] | null, error: null as { message?: string } | null },
  }));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
  createInvoiceFromIO: (...args: unknown[]) => createInvoiceFromIO(...args),
  getShowProfileByUserId: (...args: unknown[]) => getShowProfileByUserId(...args),
}));
vi.mock("@/lib/shows/can-edit-show", () => ({
  isShowsAdmin: (...args: unknown[]) => isShowsAdmin(...args),
}));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        in: async () => ({ data: state.data, error: state.error }),
      }),
    }),
  },
}));

import { POST } from "./route";

function req() {
  return new Request("http://x/api/invoices/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ io_id: "io-1" }),
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  isShowsAdmin.mockResolvedValue(false);
  getShowProfileByUserId.mockResolvedValue(null);
  getAuthenticatedUser.mockResolvedValue({ id: "brand-user" });
  state.error = null;
  state.data = [
    {
      id: "io-1",
      deals: {
        id: "deal-1",
        agent_id: "publisher-user",
        brand_id: "brand-user",
        agency_id: null,
        outreach_id: "out-1",
        show_profile_id: "sp-1",
        show_signed_at: null,
        brand_signed_at: null,
        status: "planning",
      },
    },
  ];
  createInvoiceFromIO.mockResolvedValue({
    id: "inv-1",
    io_id: "io-1",
    bill_to_email: RAW_BILL,
    from_email: RAW_FROM,
  });
});

describe("POST /api/invoices/generate", () => {
  it("masks both contacts for a brand on a locked deal", async () => {
    const res = await POST(req() as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.invoice.bill_to_email).toBe(MASKED_CONTACT);
    expect(body.invoice.from_email).toBe(MASKED_CONTACT);
    expect(JSON.stringify(body)).not.toContain(RAW_BILL);
    expect(JSON.stringify(body)).not.toContain(RAW_FROM);
  });

  it("shows from_email to the publisher", async () => {
    getAuthenticatedUser.mockResolvedValue({ id: "publisher-user" });
    const res = await POST(req() as never);
    const body = await res.json();
    expect(body.invoice.from_email).toBe(RAW_FROM);
    expect(body.invoice.bill_to_email).toBe(MASKED_CONTACT);
    expect(JSON.stringify(body)).not.toContain(RAW_BILL);
  });

  it("returns a fixed sentence when generation throws", async () => {
    createInvoiceFromIO.mockRejectedValueOnce(new Error(LEAK));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(req() as never);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Failed to generate invoice." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(errorSpy).toHaveBeenCalledWith("[invoices/generate]", LEAK);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns a fixed sentence when generation throws a non-Error", async () => {
    createInvoiceFromIO.mockRejectedValueOnce({ message: LEAK, code: "42P01" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(req() as never);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Failed to generate invoice." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(JSON.stringify(body)).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith("[invoices/generate]", "Unknown error");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
