import { beforeEach, describe, expect, it, vi } from "vitest";
import { MASKED_CONTACT } from "@/lib/relay/io-contact";

const RAW_BILL = "raw-bill-to-value";
const RAW_FROM = "raw-from-value";
const LEAK = 'relation "invoices" does not exist';

const {
  getAuthenticatedUser,
  getInvoiceById,
  updateInvoiceStatus,
  getShowProfileByUserId,
  isShowsAdmin,
  state,
} = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  getInvoiceById: vi.fn(),
  updateInvoiceStatus: vi.fn(),
  getShowProfileByUserId: vi.fn(),
  isShowsAdmin: vi.fn(),
  state: { data: [] as unknown[] | null, error: null as { message?: string } | null },
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
  getInvoiceById: (...args: unknown[]) => getInvoiceById(...args),
  updateInvoiceStatus: (...args: unknown[]) => updateInvoiceStatus(...args),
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

import { GET, PATCH } from "./route";

const params = Promise.resolve({ id: "inv-1" });

function invoice() {
  return {
    id: "inv-1",
    io_id: "io-1",
    bill_to_email: RAW_BILL,
    from_email: RAW_FROM,
    status: "draft",
  };
}

function deal(overrides: Record<string, unknown> = {}) {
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
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  isShowsAdmin.mockResolvedValue(false);
  getShowProfileByUserId.mockResolvedValue(null);
  getAuthenticatedUser.mockResolvedValue({ id: "brand-user" });
  getInvoiceById.mockResolvedValue(invoice());
  updateInvoiceStatus.mockResolvedValue(invoice());
  state.error = null;
  state.data = [{ id: "io-1", deals: deal() }];
});

describe("GET /api/invoices/[id]", () => {
  it("returns 404 for a missing or non-party invoice", async () => {
    getInvoiceById.mockResolvedValueOnce(null);
    const res = await GET(new Request("http://x/api/invoices/inv-1") as never, { params });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Invoice not found" });
  });

  it("masks both contacts for a brand on a locked deal", async () => {
    const res = await GET(new Request("http://x/api/invoices/inv-1") as never, { params });
    const body = await res.json();
    expect(body.invoice.bill_to_email).toBe(MASKED_CONTACT);
    expect(body.invoice.from_email).toBe(MASKED_CONTACT);
    expect(JSON.stringify(body)).not.toContain(RAW_BILL);
    expect(JSON.stringify(body)).not.toContain(RAW_FROM);
  });

  it("shows from_email to the publisher and the show profile", async () => {
    getAuthenticatedUser.mockResolvedValueOnce({ id: "publisher-user" });
    const publisher = await GET(new Request("http://x/api/invoices/inv-1") as never, { params });
    const publisherBody = await publisher.json();
    expect(publisherBody.invoice.from_email).toBe(RAW_FROM);
    expect(publisherBody.invoice.bill_to_email).toBe(MASKED_CONTACT);

    getAuthenticatedUser.mockResolvedValueOnce({ id: "show-login" });
    getShowProfileByUserId.mockResolvedValueOnce({ id: "sp-1" });
    state.data = [{ id: "io-1", deals: deal({ agent_id: null }) }];
    const show = await GET(new Request("http://x/api/invoices/inv-1") as never, { params });
    const showBody = await show.json();
    expect(showBody.invoice.from_email).toBe(RAW_FROM);
    expect(JSON.stringify(showBody)).not.toContain(RAW_BILL);
  });

  it("shows from_email to a brand after the Wave 12 relay unlocks", async () => {
    state.data = [
      {
        id: "io-1",
        deals: deal({
          show_signed_at: "2026-03-01T00:00:00.000Z",
          brand_signed_at: "2026-03-02T00:00:00.000Z",
          status: "delivering",
        }),
      },
    ];
    const res = await GET(new Request("http://x/api/invoices/inv-1") as never, { params });
    const body = await res.json();
    expect(body.invoice.from_email).toBe(RAW_FROM);
    expect(body.invoice.bill_to_email).toBe(MASKED_CONTACT);
    expect(JSON.stringify(body)).not.toContain(RAW_BILL);
  });

  it("returns a fixed sentence when the read throws", async () => {
    getInvoiceById.mockRejectedValueOnce(new Error(LEAK));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await GET(new Request("http://x/api/invoices/inv-1") as never, { params });
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Failed to fetch invoice." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(errorSpy).toHaveBeenCalledWith("[invoices/id]", LEAK);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns a fixed sentence when the read throws a non-Error", async () => {
    getInvoiceById.mockRejectedValueOnce({ message: LEAK, code: "42P01" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await GET(new Request("http://x/api/invoices/inv-1") as never, { params });
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Failed to fetch invoice." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(JSON.stringify(body)).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith("[invoices/id]", "Unknown error");
    } finally {
      errorSpy.mockRestore();
    }
  });
});

function patchReq() {
  return new Request("http://x/api/invoices/inv-1", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ status: "sent" }),
  });
}

describe("PATCH /api/invoices/[id]", () => {
  it("masks the updated invoice", async () => {
    const res = await PATCH(patchReq() as never, { params });
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.invoice.bill_to_email).toBe(MASKED_CONTACT);
    expect(body.invoice.from_email).toBe(MASKED_CONTACT);
    expect(JSON.stringify(body)).not.toContain(RAW_BILL);
    expect(JSON.stringify(body)).not.toContain(RAW_FROM);
  });

  it("returns a fixed 400 when the status transition is rejected", async () => {
    const leak = 'Cannot transition invoice from "draft" to "paid"';
    updateInvoiceStatus.mockRejectedValueOnce(new Error(leak));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await PATCH(patchReq() as never, { params });
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body).toEqual({ error: "This status change is not allowed." });
      expect(JSON.stringify(body)).not.toContain(leak);
      expect(JSON.stringify(body)).not.toContain("draft");
      expect(errorSpy).toHaveBeenCalledWith("[invoices/id]", leak);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns a fixed sentence when the update throws", async () => {
    updateInvoiceStatus.mockRejectedValueOnce(new Error(LEAK));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await PATCH(patchReq() as never, { params });
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Failed to update invoice." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(errorSpy).toHaveBeenCalledWith("[invoices/id]", LEAK);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns a fixed sentence when the update throws a non-Error", async () => {
    updateInvoiceStatus.mockRejectedValueOnce({ message: LEAK, code: "42P01" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await PATCH(patchReq() as never, { params });
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Failed to update invoice." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(JSON.stringify(body)).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith("[invoices/id]", "Unknown error");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
