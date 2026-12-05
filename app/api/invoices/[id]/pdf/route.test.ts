import { beforeEach, describe, expect, it, vi } from "vitest";
import { MASKED_CONTACT } from "@/lib/relay/io-contact";

const RAW_BILL = "raw-bill-to-value";
const RAW_FROM = "raw-from-value";
const LEAK = 'relation "invoices" does not exist';

const {
  getAuthenticatedUser,
  getInvoiceById,
  getShowProfileByUserId,
  isShowsAdmin,
  generateInvoicePdf,
  state,
} = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  getInvoiceById: vi.fn(),
  getShowProfileByUserId: vi.fn(),
  isShowsAdmin: vi.fn(),
  generateInvoicePdf: vi.fn(),
  state: { data: [] as unknown[] | null, error: null as { message?: string } | null },
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
  getInvoiceById: (...args: unknown[]) => getInvoiceById(...args),
  getShowProfileByUserId: (...args: unknown[]) => getShowProfileByUserId(...args),
}));
vi.mock("@/lib/shows/can-edit-show", () => ({
  isShowsAdmin: (...args: unknown[]) => isShowsAdmin(...args),
}));
vi.mock("@/lib/pdf/invoice-pdf", () => ({
  generateInvoicePdf: (...args: unknown[]) => generateInvoicePdf(...args),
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

const params = Promise.resolve({ id: "inv-1" });

function invoice() {
  return {
    id: "inv-1",
    io_id: "io-1",
    invoice_number: "INV 1001",
    bill_to_email: RAW_BILL,
    from_email: RAW_FROM,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  isShowsAdmin.mockResolvedValue(false);
  getShowProfileByUserId.mockResolvedValue(null);
  getAuthenticatedUser.mockResolvedValue({ id: "brand-user" });
  getInvoiceById.mockResolvedValue(invoice());
  generateInvoicePdf.mockReturnValue(Buffer.from("pdf"));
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
});

describe("GET /api/invoices/[id]/pdf", () => {
  it("passes a masked invoice to the PDF generator for a brand", async () => {
    const res = await GET(new Request("http://x/api/invoices/inv-1/pdf") as never, { params });
    expect(res.status).toBe(200);
    const passed = generateInvoicePdf.mock.calls[0][0];
    expect(passed.bill_to_email).toBe(MASKED_CONTACT);
    expect(passed.from_email).toBe(MASKED_CONTACT);
    expect(JSON.stringify(passed)).not.toContain(RAW_BILL);
    expect(JSON.stringify(passed)).not.toContain(RAW_FROM);
  });

  it("passes the publisher from contact and still masks bill-to", async () => {
    getAuthenticatedUser.mockResolvedValue({ id: "publisher-user" });
    await GET(new Request("http://x/api/invoices/inv-1/pdf") as never, { params });
    const passed = generateInvoicePdf.mock.calls[0][0];
    expect(passed.from_email).toBe(RAW_FROM);
    expect(passed.bill_to_email).toBe(MASKED_CONTACT);
    expect(JSON.stringify(passed)).not.toContain(RAW_BILL);
  });

  it("returns 404 and does not render a PDF for a non-party", async () => {
    getInvoiceById.mockResolvedValueOnce(null);
    const res = await GET(new Request("http://x/api/invoices/inv-1/pdf") as never, { params });
    expect(res.status).toBe(404);
    expect(generateInvoicePdf).not.toHaveBeenCalled();
  });

  it("returns a fixed sentence when PDF generation throws", async () => {
    generateInvoicePdf.mockImplementationOnce(() => {
      throw new Error(LEAK);
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await GET(new Request("http://x/api/invoices/inv-1/pdf") as never, { params });
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Failed to generate PDF." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(errorSpy).toHaveBeenCalledWith("[invoices/pdf]", LEAK);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns a fixed sentence when PDF generation throws a non-Error", async () => {
    generateInvoicePdf.mockImplementationOnce(() => {
      throw { message: LEAK, code: "42P01" };
    });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await GET(new Request("http://x/api/invoices/inv-1/pdf") as never, { params });
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Failed to generate PDF." });
      expect(JSON.stringify(body)).not.toContain(LEAK);
      expect(JSON.stringify(body)).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith("[invoices/pdf]", "Unknown error");
    } finally {
      errorSpy.mockRestore();
    }
  });
});
