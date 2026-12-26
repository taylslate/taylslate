import { beforeEach, describe, expect, it, vi } from "vitest";

const STORED = "seti_stored_for_brand";
const ROW_SECRET = "seti_row_secret_must_not_leak";

const {
  getAuthenticatedUser,
  getBrandProfileByUserId,
  getOutreachById,
  getShowProfileByUserId,
  getWave12DealById,
  getDealSetupSecret,
  listMakeGoodsFailSoft,
  from,
} = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  getBrandProfileByUserId: vi.fn(),
  getOutreachById: vi.fn(),
  getShowProfileByUserId: vi.fn(),
  getWave12DealById: vi.fn(),
  getDealSetupSecret: vi.fn(),
  listMakeGoodsFailSoft: vi.fn(),
  from: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("notFound");
  },
}));
vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
  getBrandProfileByUserId: (...args: unknown[]) => getBrandProfileByUserId(...args),
  getOutreachById: (...args: unknown[]) => getOutreachById(...args),
  getShowProfileByUserId: (...args: unknown[]) => getShowProfileByUserId(...args),
  getWave12DealById: (...args: unknown[]) => getWave12DealById(...args),
}));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin: { from } }));
vi.mock("@/lib/make-goods/propose", () => ({
  listMakeGoodsFailSoft: (...args: unknown[]) => listMakeGoodsFailSoft(...args),
}));
vi.mock("@/lib/deals/payment-secrets", () => ({
  getDealSetupSecret: (...args: unknown[]) => getDealSetupSecret(...args),
}));
vi.mock("@/components/deals/Wave12DealClient", () => ({
  default: function Wave12DealClient() {
    return null;
  },
}));
vi.mock("./legacy-client", () => ({
  default: function LegacyDealClient() {
    return null;
  },
}));

import DealDetailPage from "./page";

let profileRow: Record<string, unknown> = { platform_fee_percentage: 0.07, plan: "pay_as_you_go" };
let paymentRows: unknown[] = [];
let dealProbe: unknown = { payment_method_type: null };
let dealProbeError: unknown = null;

const DEAL = {
  id: "deal_1",
  outreach_id: "out_1",
  brand_profile_id: "bp_1",
  show_profile_id: "sp_1",
  status: "brand_signed",
  agreed_cpm: 25,
  agreed_episode_count: 3,
  agreed_placement: "mid-roll",
  agreed_flight_start: "2026-05-01",
  agreed_flight_end: "2026-05-31",
  promo_code: null,
  setup_intent_client_secret: ROW_SECRET,
};

function tableResult(data: unknown, error: unknown = null) {
  const rows = Array.isArray(data) ? data : data == null ? [] : [data];
  const singleData = Array.isArray(data) ? data[0] ?? null : data;
  const builder = {
    select: vi.fn(() => builder),
    eq: vi.fn(() => builder),
    order: vi.fn(() => builder),
    is: vi.fn(() => builder),
    single: vi.fn(async () => ({ data: singleData, error })),
    maybeSingle: vi.fn(async () => ({ data: singleData, error })),
    then(resolve: (value: unknown) => unknown) {
      return Promise.resolve({ data: rows, error }).then(resolve);
    },
  };
  return builder;
}

beforeEach(() => {
  vi.clearAllMocks();
  getAuthenticatedUser.mockResolvedValue({ id: "user_1", email: "a@example.com" });
  getWave12DealById.mockResolvedValue(DEAL);
  getOutreachById.mockResolvedValue({ show_name: "Night Desk" });
  listMakeGoodsFailSoft.mockResolvedValue([]);
  getDealSetupSecret.mockResolvedValue(STORED);
  profileRow = { platform_fee_percentage: 0.07, plan: "pay_as_you_go", email: "a@example.com" };
  paymentRows = [];
  dealProbe = { payment_method_type: null };
  dealProbeError = null;
  from.mockImplementation((table: string) => {
    if (table === "brand_profiles") {
      return tableResult({ brand_identity: "Acme", brand_website: "https://acme.example" });
    }
    if (table === "show_profiles") {
      return tableResult({ show_name: "Night Desk", audience_size: 10000 });
    }
    if (table === "profiles") {
      return tableResult(profileRow);
    }
    if (table === "payments") return tableResult(paymentRows);
    if (table === "deals") return tableResult(dealProbe, dealProbeError);
    throw new Error(`unexpected table ${table}`);
  });
});

function propsOf(element: unknown): { deal: { setup_intent_client_secret?: string | null }; viewerRole: string } {
  if (!element || typeof element !== "object" || !("props" in element)) {
    throw new Error("expected a page element");
  }
  return (element as { props: { deal: { setup_intent_client_secret?: string | null }; viewerRole: string } }).props;
}

describe("deal page secret payload", () => {
  it("gives the show viewer a null secret", async () => {
    getBrandProfileByUserId.mockResolvedValue(null);
    getShowProfileByUserId.mockResolvedValue({ id: "sp_1" });

    const props = propsOf(await DealDetailPage({ params: Promise.resolve({ id: "deal_1" }) }));

    expect(props.viewerRole).toBe("show");
    expect(props.deal.setup_intent_client_secret).toBeNull();
    expect(getDealSetupSecret).not.toHaveBeenCalled();
  });

  it("gives the brand viewer the stored secret", async () => {
    getBrandProfileByUserId.mockResolvedValue({ id: "bp_1" });
    getShowProfileByUserId.mockResolvedValue(null);

    const props = propsOf(await DealDetailPage({ params: Promise.resolve({ id: "deal_1" }) }));

    expect(props.viewerRole).toBe("brand");
    expect(props.deal.setup_intent_client_secret).toBe(STORED);
    expect(props.deal.setup_intent_client_secret).not.toBe(ROW_SECRET);
    expect(getDealSetupSecret).toHaveBeenCalledWith("deal_1");
  });

  it("uses the bank rate for a bank deal and passes episode payments", async () => {
    getBrandProfileByUserId.mockResolvedValue({ id: "bp_1" });
    getShowProfileByUserId.mockResolvedValue(null);
    getWave12DealById.mockResolvedValue({
      ...DEAL,
      payment_method_type: "us_bank_account",
    });
    profileRow = {
      platform_fee_percentage: 0.07,
      plan: "starter",
      email: "brand@example.com",
      company_name: "Acme Co",
    };
    paymentRows = [
      {
        status: "processing",
        payment_method_type: "us_bank_account",
        charged_at: "2026-12-01T00:00:00Z",
        settled_at: null,
        returned_at: null,
        io_line_item_id: "li_1",
        amount_charged_cents: 25750,
        gross_amount_cents: 25000,
      },
    ];

    const props = propsOf(await DealDetailPage({ params: Promise.resolve({ id: "deal_1" }) })) as unknown as {
      episodeCharge: { chargedCents: number; feePercentage: number };
      payments: Array<{ status: string }>;
      bankAvailable: boolean;
      payerEmail: string;
    };

    expect(props.episodeCharge.feePercentage).toBe(0.03);
    expect(props.episodeCharge.chargedCents).toBe(25750);
    expect(props.payments).toHaveLength(1);
    expect(props.bankAvailable).toBe(true);
    expect(props.payerEmail).toBe("brand@example.com");
  });

  it("hides the bank option when the ACH columns are missing", async () => {
    getBrandProfileByUserId.mockResolvedValue({ id: "bp_1" });
    getShowProfileByUserId.mockResolvedValue(null);
    dealProbe = null;
    dealProbeError = { code: "42703", message: "column deals.payment_method_type does not exist" };

    const props = propsOf(await DealDetailPage({ params: Promise.resolve({ id: "deal_1" }) })) as unknown as {
      bankAvailable: boolean;
      episodeCharge: { feePercentage: number };
      payerEmail: string | null;
    };

    expect(props.bankAvailable).toBe(false);
    expect(props.episodeCharge.feePercentage).toBe(0.07);
  });

  it("does not give the host the brand email", async () => {
    getBrandProfileByUserId.mockResolvedValue(null);
    getShowProfileByUserId.mockResolvedValue({ id: "sp_1" });
    paymentRows = [
      {
        status: "processing",
        payment_method_type: "us_bank_account",
        charged_at: "2026-12-01T00:00:00Z",
        io_line_item_id: "li_1",
        amount_charged_cents: 26750,
        gross_amount_cents: 25000,
      },
    ];

    const props = propsOf(await DealDetailPage({ params: Promise.resolve({ id: "deal_1" }) })) as unknown as {
      viewerRole: string;
      payerEmail: string | null;
      payments: Array<Record<string, unknown>>;
      episodeCharge: unknown;
      cardFeePercentage: number | null;
      bankFeePercentage: number | null;
    };

    expect(props.viewerRole).toBe("show");
    expect(props.payerEmail).toBeNull();
    expect(props.episodeCharge).toBeNull();
    expect(props.cardFeePercentage).toBeNull();
    expect(props.bankFeePercentage).toBeNull();
    expect(props.payments).toHaveLength(1);
    expect(props.payments[0]).not.toHaveProperty("amount_charged_cents");
    expect(props.payments[0]).not.toHaveProperty("gross_amount_cents");
    expect(JSON.stringify(props.payments)).not.toContain("26750");
    expect(JSON.stringify(props.payments)).not.toContain("25000");
  });
});
