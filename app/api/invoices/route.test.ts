import { beforeEach, describe, expect, it, vi } from "vitest";
import { MASKED_CONTACT } from "@/lib/relay/io-contact";

const RAW_BILL = "raw-bill-to-value";
const RAW_FROM = "raw-from-value";
const LEAK = 'relation "invoices" does not exist';

const { getAuthenticatedUser, getInvoicesForUser, getShowProfileByUserId, isShowsAdmin, state } =
  vi.hoisted(() => ({
    getAuthenticatedUser: vi.fn(),
    getInvoicesForUser: vi.fn(),
    getShowProfileByUserId: vi.fn(),
    isShowsAdmin: vi.fn(),
    state: {
      data: [] as unknown[] | null,
      error: null as { message?: string } | null,
    },
  }));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
  getInvoicesForUser: (...args: unknown[]) => getInvoicesForUser(...args),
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

import { GET } from "./route";

function invoice(id = "inv-1", ioId = "io-1") {
  return {
    id,
    io_id: ioId,
    bill_to_email: RAW_BILL,
    from_email: RAW_FROM,
    invoice_number: "INV-1",
  };
}

function lockedDeal() {
  return {
    id: "deal-1",
    agent_id: "publisher-user",
    brand_id: "brand-user",
    agency_id: null,
    outreach_id: "out-1",
    show_profile_id: "sp-1",
    show_signed_at: null,
    brand_signed_at: null,
    status: "planning",
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  state.data = [{ id: "io-1", deals: lockedDeal() }];
  state.error = null;
  isShowsAdmin.mockResolvedValue(false);
  getShowProfileByUserId.mockResolvedValue(null);
  getAuthenticatedUser.mockResolvedValue({ id: "brand-user" });
  getInvoicesForUser.mockResolvedValue({
    invoices: [invoice()],
    stats: { total_outstanding: 10, total_paid_this_month: 0, count_by_status: { draft: 1 } },
  });
});

describe("GET /api/invoices", () => {
  it("returns 401 when the caller is signed out", async () => {
    getAuthenticatedUser.mockResolvedValueOnce(null);
    const res = await GET(new Request("http://x/api/invoices") as never);
    expect(res.status).toBe(401);
    expect(getInvoicesForUser).not.toHaveBeenCalled();
  });

  it("masks bill-to and from for a brand on a locked deal", async () => {
    const res = await GET(new Request("http://x/api/invoices") as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.invoices[0].bill_to_email).toBe(MASKED_CONTACT);
    expect(body.invoices[0].from_email).toBe(MASKED_CONTACT);
    expect(body.stats.total_outstanding).toBe(10);
    expect(JSON.stringify(body)).not.toContain(RAW_BILL);
    expect(JSON.stringify(body)).not.toContain(RAW_FROM);
  });

  it("shows from_email to the publisher and still masks bill-to", async () => {
    getAuthenticatedUser.mockResolvedValue({ id: "publisher-user" });
    const res = await GET(new Request("http://x/api/invoices") as never);
    const body = await res.json();
    expect(body.invoices[0].from_email).toBe(RAW_FROM);
    expect(body.invoices[0].bill_to_email).toBe(MASKED_CONTACT);
    expect(JSON.stringify(body)).not.toContain(RAW_BILL);
  });

  it("returns a fixed sentence when the query throws", async () => {
    getInvoicesForUser.mockRejectedValueOnce(new Error(LEAK));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await GET(new Request("http://x/api/invoices") as never);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Failed to fetch invoices." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(errorSpy).toHaveBeenCalledWith("[invoices]", LEAK);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns a fixed sentence when the query throws a non-Error", async () => {
    getInvoicesForUser.mockRejectedValueOnce({ message: LEAK, code: "42P01" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await GET(new Request("http://x/api/invoices") as never);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Failed to fetch invoices." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(JSON.stringify(body)).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith("[invoices]", "Unknown error");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
