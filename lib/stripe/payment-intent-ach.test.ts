import { beforeEach, describe, expect, it, vi } from "vitest";

interface TableState {
  row?: Record<string, unknown> | null;
  error?: { code?: string; message?: string } | null;
  missingAch?: boolean;
  method?: string | null;
  mandate?: string | null;
  plan?: string | null;
  precheck?: Record<string, unknown> | null;
  insertError?: { code?: string; message?: string } | null;
  inserted?: Record<string, unknown> | null;
}

const { stripe, tables } = vi.hoisted(() => ({
  stripe: {
    customers: { retrieve: vi.fn() },
    paymentIntents: { create: vi.fn() },
  },
  tables: {} as Record<string, TableState>,
}));

vi.mock("./server", () => ({ stripe }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    from(table: string) {
      let selected = "";
      let inserted: Record<string, unknown> | null = null;
      const builder = {
        select(cols?: string) {
          if (typeof cols === "string") selected = cols;
          return builder;
        },
        eq() {
          return builder;
        },
        neq() {
          return builder;
        },
        not() {
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        insert(payload: Record<string, unknown>) {
          inserted = payload;
          const state = tables[table] ?? {};
          state.inserted = payload;
          tables[table] = state;
          return builder;
        },
        maybeSingle: async () => {
          const state = tables[table] ?? {};
          if (table === "payments") return { data: state.precheck ?? null, error: null };
          return { data: null, error: null };
        },
        single: async () => {
          const state = tables[table] ?? {};
          if (table === "deals" && selected.includes("payment_method_type")) {
            if (state.missingAch) {
              return {
                data: null,
                error: { code: "42703", message: "column deals.payment_method_type does not exist" },
              };
            }
            return {
              data: { payment_method_type: state.method ?? null, mandate_id: state.mandate ?? null },
              error: null,
            };
          }
          if (table === "profiles" && selected === "plan") {
            return { data: { plan: state.plan ?? null }, error: state.plan ? null : { message: "missing plan" } };
          }
          if (table === "payments" && inserted) {
            if (state.insertError) return { data: null, error: state.insertError };
            return { data: { id: "pay_row_1" }, error: null };
          }
          return { data: state.row ?? null, error: state.error ?? null };
        },
      };
      return builder;
    },
  },
}));
vi.mock("@/lib/data/events", () => ({ logEvent: vi.fn().mockResolvedValue(null) }));

import { logEvent } from "@/lib/data/events";
import { chargeForEpisode } from "./payment-intent";

function readyDeal(method: string | null, mandate: string | null = null) {
  tables.deals = {
    row: {
      id: "deal_1",
      brand_id: "user_brand_1",
      brand_profile_id: null,
      payment_method_id: method === "us_bank_account" ? "pm_bank" : "pm_card",
      ad_type: "host_read",
    },
    method,
    mandate,
  };
  tables.insertion_orders = { row: { id: "io_1", deal_id: "deal_1" } };
  tables.io_line_items = { row: { id: "li_1", gross_rate: "250.00", io_id: "io_1", verified: true } };
  tables.profiles = {
    row: {
      id: "user_brand_1",
      email: "brand@example.com",
      stripe_customer_id: "cus_brand_1",
      platform_fee_percentage: "0.07",
    },
    plan: "pay_as_you_go",
  };
  tables.payments = {};
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Object.keys(tables)) delete tables[key];
  stripe.paymentIntents.create.mockResolvedValue({ id: "pi_1", status: "processing" });
  stripe.customers.retrieve.mockResolvedValue({
    id: "cus_brand_1",
    invoice_settings: { default_payment_method: "pm_card_visa" },
  });
});

describe("chargeForEpisode bank", () => {
  it.each([
    ["pay_as_you_go", 0.05, 26250],
    ["starter", 0.03, 25750],
    ["operator", 0.02, 25500],
  ] as const)("charges gross plus the %s bank fee", async (plan, fee, amount) => {
    readyDeal("us_bank_account", "mandate_1");
    tables.profiles!.plan = plan;
    stripe.paymentIntents.create.mockResolvedValueOnce({ id: "pi_bank", status: "processing" });

    const result = await chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" });

    expect(result.amountChargedCents).toBe(amount);
    expect(result.platformFeePercentageAtCharge).toBe(fee);
    expect(result.status).toBe("processing");
    const [params, opts] = stripe.paymentIntents.create.mock.calls[0];
    expect(params).toEqual({
      amount,
      currency: "usd",
      customer: "cus_brand_1",
      payment_method: "pm_bank",
      payment_method_types: ["us_bank_account"],
      mandate: "mandate_1",
      off_session: true,
      confirm: true,
      metadata: {
        deal_id: "deal_1",
        io_line_item_id: "li_1",
        platform_fee_percentage_at_charge: String(fee),
        application_fee_amount_cents: String(Math.round(25000 * fee)),
        payment_method_kind: "us_bank_account",
      },
    });
    expect(params).not.toHaveProperty("transfer_data");
    expect(params).not.toHaveProperty("application_fee_amount");
    expect(params).not.toHaveProperty("automatic_tax");
    expect(opts).toEqual({ idempotencyKey: "pi-bank:v1:deal_1:li_1" });
    expect(tables.payments?.inserted).toMatchObject({
      payment_method_type: "us_bank_account",
      platform_fee_percentage_at_charge: fee,
      status: "processing",
    });
    expect(stripe.customers.retrieve).not.toHaveBeenCalled();
    expect(logEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        payload: expect.objectContaining({ payment_method_type: "us_bank_account" }),
      })
    );
  });

  it("does not change the snapshot when the plan changes after the charge", async () => {
    readyDeal("us_bank_account", "mandate_1");
    await chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" });
    tables.profiles!.plan = "operator";
    tables.payments!.precheck = {
      id: "pay_row_1",
      stripe_payment_intent_id: "pi_1",
      amount_charged_cents: 26250,
      application_fee_amount_cents: 1250,
      platform_fee_percentage_at_charge: 0.05,
      status: "processing",
    };

    const again = await chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" });
    expect(again.platformFeePercentageAtCharge).toBe(0.05);
    expect(stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
  });

  it("refuses a bank charge with no mandate and does not call Stripe", async () => {
    readyDeal("us_bank_account", null);
    await expect(chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" })).rejects.toThrow(
      /saved bank account/
    );
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    expect(stripe.customers.retrieve).not.toHaveBeenCalled();
  });

  it("throws on an unknown plan before Stripe", async () => {
    readyDeal("us_bank_account", "mandate_1");
    tables.profiles!.plan = "nope";
    await expect(chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" })).rejects.toThrow(/Unknown plan/);
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
  });

  it("keeps the card PaymentIntent params and pi:v3 key", async () => {
    readyDeal("card");
    stripe.paymentIntents.create.mockResolvedValueOnce({ id: "pi_card", status: "succeeded" });
    const result = await chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" });
    expect(result.status).toBe("succeeded");
    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      {
        amount: 26750,
        currency: "usd",
        customer: "cus_brand_1",
        payment_method: "pm_card",
        off_session: true,
        confirm: true,
        metadata: {
          deal_id: "deal_1",
          io_line_item_id: "li_1",
          platform_fee_percentage_at_charge: "0.07",
          application_fee_amount_cents: "1750",
        },
      },
      { idempotencyKey: "pi:v3:deal_1:li_1" }
    );
    expect(tables.payments?.inserted).not.toHaveProperty("payment_method_type");
  });

  it("keeps the card path when migration 110 is missing", async () => {
    readyDeal(null);
    tables.deals!.missingAch = true;
    tables.deals!.row!.payment_method_id = null;
    stripe.paymentIntents.create.mockResolvedValueOnce({ id: "pi_card", status: "succeeded" });
    await chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" });
    expect(stripe.customers.retrieve).toHaveBeenCalledWith("cus_brand_1");
    const [, opts] = stripe.paymentIntents.create.mock.calls[0];
    expect(opts).toEqual({ idempotencyKey: "pi:v3:deal_1:li_1" });
    expect(stripe.paymentIntents.create.mock.calls[0][0]).not.toHaveProperty("payment_method_types");
  });
});
