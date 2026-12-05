import { beforeEach, describe, expect, it, vi } from "vitest";
import { MASKED_CONTACT } from "@/lib/relay/io-contact";

const RAW_BILL = "raw-bill-to-value";
const RAW_FROM = "raw-from-value";
const LEAK = 'relation "deals" does not exist';

const { getShowProfileByUserId, isShowsAdmin, state } = vi.hoisted(() => ({
  getShowProfileByUserId: vi.fn(),
  isShowsAdmin: vi.fn(),
  state: {
    data: [] as unknown[] | null,
    error: null as { message?: string } | null,
    select: "",
    ids: [] as string[],
    reads: 0,
  },
}));

vi.mock("@/lib/data/queries", () => ({
  getShowProfileByUserId: (...args: unknown[]) => getShowProfileByUserId(...args),
}));

vi.mock("@/lib/shows/can-edit-show", () => ({
  isShowsAdmin: (...args: unknown[]) => isShowsAdmin(...args),
}));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      if (table !== "insertion_orders") throw new Error(`unexpected table ${table}`);
      state.reads += 1;
      return {
        select: (cols: string) => {
          state.select = cols;
          return {
            in: async (_column: string, ids: string[]) => {
              state.ids = ids;
              return { data: state.data, error: state.error };
            },
          };
        },
      };
    },
  },
}));

import { maskInvoiceForViewer, maskInvoicesForViewer } from "./contact-mask";

function invoice(ioId = "io-1", id = "inv-1") {
  return {
    id,
    io_id: ioId,
    bill_to_email: RAW_BILL,
    from_email: RAW_FROM,
    invoice_number: "INV-1",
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

function unlockedDeal() {
  return deal({
    show_signed_at: "2026-03-01T00:00:00.000Z",
    brand_signed_at: "2026-03-02T00:00:00.000Z",
    status: "delivering",
  });
}

beforeEach(() => {
  state.data = [];
  state.error = null;
  state.select = "";
  state.ids = [];
  state.reads = 0;
  isShowsAdmin.mockResolvedValue(false);
  getShowProfileByUserId.mockResolvedValue(null);
});

describe("maskInvoiceForViewer", () => {
  it("always masks the bill-to address and keeps the publisher contact only when asked", () => {
    const original = invoice();
    const hidden = maskInvoiceForViewer(original, { revealPublisher: false });
    const shown = maskInvoiceForViewer(original, { revealPublisher: true });

    expect(original.bill_to_email).toBe(RAW_BILL);
    expect(original.from_email).toBe(RAW_FROM);
    expect(hidden.bill_to_email).toBe(MASKED_CONTACT);
    expect(hidden.from_email).toBe(MASKED_CONTACT);
    expect(shown.bill_to_email).toBe(MASKED_CONTACT);
    expect(shown.from_email).toBe(RAW_FROM);
    expect(hidden.invoice_number).toBe("INV-1");
  });
});

describe("maskInvoicesForViewer", () => {
  it("masks a brand on a locked deal and does not select contact columns", async () => {
    state.data = [{ id: "io-1", deals: deal() }];
    const [masked] = await maskInvoicesForViewer([invoice()], "brand-user");
    expect(masked.bill_to_email).toBe(MASKED_CONTACT);
    expect(masked.from_email).toBe(MASKED_CONTACT);
    expect(JSON.stringify(masked)).not.toContain(RAW_BILL);
    expect(JSON.stringify(masked)).not.toContain(RAW_FROM);
    expect(state.reads).toBe(1);
    expect(state.ids).toEqual(["io-1"]);
    expect(state.select).toContain("deals!deal_id");
    expect(state.select).toContain("show_signed_at");
    expect(state.select).toContain("show_profile_id");
    expect(state.select.toLowerCase()).not.toContain("email");
  });

  it("shows from_email to the publisher on agent_id", async () => {
    state.data = [{ id: "io-1", deals: deal() }];
    const [masked] = await maskInvoicesForViewer([invoice()], "publisher-user");
    expect(masked.bill_to_email).toBe(MASKED_CONTACT);
    expect(masked.from_email).toBe(RAW_FROM);
    expect(JSON.stringify(masked)).not.toContain(RAW_BILL);
  });

  it("shows from_email to the caller whose show profile owns the deal", async () => {
    getShowProfileByUserId.mockResolvedValue({ id: "sp-1" });
    state.data = [{ id: "io-1", deals: deal({ agent_id: null }) }];
    const [masked] = await maskInvoicesForViewer([invoice()], "show-login");
    expect(masked.from_email).toBe(RAW_FROM);
    expect(masked.bill_to_email).toBe(MASKED_CONTACT);
    expect(isShowsAdmin).toHaveBeenCalledWith("show-login");
  });

  it("shows from_email to an admin and to a brand after the Wave 12 relay unlocks", async () => {
    isShowsAdmin.mockResolvedValueOnce(true);
    state.data = [{ id: "io-1", deals: deal() }];
    const [adminView] = await maskInvoicesForViewer([invoice()], "brand-user");
    expect(adminView.from_email).toBe(RAW_FROM);

    state.data = [{ id: "io-1", deals: [unlockedDeal()] }];
    const [brandView] = await maskInvoicesForViewer([invoice()], "brand-user");
    expect(brandView.from_email).toBe(RAW_FROM);
    expect(brandView.bill_to_email).toBe(MASKED_CONTACT);
  });

  it("keeps a cancelled deal masked for the brand", async () => {
    state.data = [{ id: "io-1", deals: { ...unlockedDeal(), status: "cancelled" } }];
    const [masked] = await maskInvoicesForViewer([invoice()], "brand-user");
    expect(masked.from_email).toBe(MASKED_CONTACT);
  });

  it("masks when the deal row is missing", async () => {
    state.data = [{ id: "io-1", deals: null }];
    const [masked] = await maskInvoicesForViewer([invoice()], "publisher-user");
    expect(masked.from_email).toBe(MASKED_CONTACT);
    expect(masked.bill_to_email).toBe(MASKED_CONTACT);
  });

  it("masks every invoice from one read and skips the read when there is no io", async () => {
    state.data = [
      { id: "io-1", deals: deal() },
      { id: "io-2", deals: unlockedDeal() },
    ];
    const masked = await maskInvoicesForViewer(
      [invoice("io-1", "inv-1"), invoice("io-2", "inv-2"), { ...invoice("", "inv-3"), io_id: "" }],
      "brand-user"
    );
    expect(state.reads).toBe(1);
    expect(state.ids.sort()).toEqual(["io-1", "io-2"]);
    expect(masked[0].from_email).toBe(MASKED_CONTACT);
    expect(masked[1].from_email).toBe(RAW_FROM);
    expect(masked[2].from_email).toBe(MASKED_CONTACT);
    expect(masked.every((row) => row.bill_to_email === MASKED_CONTACT)).toBe(true);
  });

  it("throws the database message so the route can log it", async () => {
    state.error = { message: LEAK, code: "42P01" } as { message: string };
    await expect(maskInvoicesForViewer([invoice()], "brand-user")).rejects.toThrow(LEAK);
  });
});
