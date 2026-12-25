import { describe, it, expect, vi, beforeEach } from "vitest";

// ---- Hoist all mocks BEFORE the module under test imports them. ----

interface MockQueryBuilder {
  select: ReturnType<typeof vi.fn>;
  eq: ReturnType<typeof vi.fn>;
  neq: ReturnType<typeof vi.fn>;
  not: ReturnType<typeof vi.fn>;
  order: ReturnType<typeof vi.fn>;
  limit: ReturnType<typeof vi.fn>;
  insert: ReturnType<typeof vi.fn>;
  single: ReturnType<typeof vi.fn>;
  maybeSingle: ReturnType<typeof vi.fn>;
  _inserted: () => unknown;
}

const { stripe, supabaseAdmin, logEvent, supabaseTables } = vi.hoisted(() => {
  // Per-table query-builder factory. Each `from(table)` returns a fresh
  // builder so the tests can stage rows independently.
  //
  // The payments table has three distinct access shapes, staged under
  // separate keys:
  //   tables["payments:precheck"] — the existing-payment pre-check
  //     (…maybeSingle after the delivery guard in chargeForEpisode)
  //   tables["payments_insert"]   — the insert result (stage an error
  //     with code "23505" to simulate the unique-index collision)
  //   tables["payments:lookup"]   — the select-by-stripe_payment_intent_id
  //     replay lookup after a 23505
  const tables: Record<string, { row?: unknown; error?: unknown }> = {};
  function makeBuilder(table: string): MockQueryBuilder {
    let inserted: unknown = null;
    let selected = "";
    const builder: MockQueryBuilder = {
      select: vi.fn((cols?: string) => {
        if (typeof cols === "string") selected = cols;
        return builder;
      }),
      eq: vi.fn().mockReturnThis(),
      neq: vi.fn().mockReturnThis(),
      not: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      insert: vi.fn((payload: unknown) => {
        inserted = payload;
        return builder;
      }),
      maybeSingle: vi.fn().mockImplementation(async () => {
        const key = table === "payments_insert" ? "payments:precheck" : `${table}:maybe`;
        return {
          data: tables[key]?.row ?? null,
          error: tables[key]?.error ?? null,
        };
      }),
      single: vi.fn().mockImplementation(async () => {
        if (table === "deals") {
          const staged = tables.deals as { row?: unknown; error?: unknown; missingAdType?: boolean } | undefined;
          if (staged?.missingAdType && selected.includes("ad_type")) {
            return {
              data: null,
              error: { code: "42703", message: "column deals.ad_type does not exist" },
            };
          }
        }
        if (table === "payments_insert") {
          if (inserted !== null) {
            const staged = tables["payments_insert"];
            if (staged?.error) return { data: null, error: staged.error };
            return { data: staged?.row ?? { id: "pay_row_1" }, error: null };
          }
          // No insert on this builder → it's the 23505 replay lookup.
          return {
            data: tables["payments:lookup"]?.row ?? null,
            error: tables["payments:lookup"]?.error ?? null,
          };
        }
        return {
          data: tables[table]?.row ?? null,
          error: tables[table]?.error ?? null,
        };
      }),
      _inserted: () => inserted,
    };
    return builder;
  }
  const builders: Record<string, MockQueryBuilder> = {};
  return {
    stripe: {
      customers: { retrieve: vi.fn() },
      paymentIntents: { create: vi.fn() },
    },
    supabaseAdmin: {
      from: vi.fn((table: string) => {
        // For payments writes we want a separate builder so insert/select/single
        // returns the payment row, not the deal row.
        const key = table === "payments" ? "payments_insert" : table;
        builders[key] = makeBuilder(key);
        return builders[key];
      }),
      _builders: builders,
    },
    logEvent: vi.fn().mockResolvedValue(null),
    supabaseTables: tables,
  };
});

vi.mock("./server", () => ({ stripe }));
vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin }));
vi.mock("@/lib/data/events", () => ({ logEvent }));

import {
  computeApplicationFeeCents,
  chargeForEpisode,
  ChargeAdTypeNotEnabledError,
  ChargeNotDeliveredError,
  ChargeOwnershipError,
} from "./payment-intent";

describe("computeApplicationFeeCents", () => {
  it("computes 7% of $250 (Free card default) correctly", () => {
    expect(computeApplicationFeeCents(25000, 0.07)).toBe(1750);
  });

  it("computes 4% of $250 (Scale) correctly", () => {
    expect(computeApplicationFeeCents(25000, 0.04)).toBe(1000);
  });

  it("computes 4% of $250 (Agency) correctly", () => {
    expect(computeApplicationFeeCents(25000, 0.04)).toBe(1000);
  });

  it("rounds half up at the cent boundary so Taylslate is not silently underpaid", () => {
    // $1.005 at 10% = 0.1005 cents → rounds to 1
    expect(computeApplicationFeeCents(101, 0.10)).toBe(10);
    // $99.99 at 6% = 599.94 cents → rounds to 600
    expect(computeApplicationFeeCents(9999, 0.06)).toBe(600);
  });

  it("handles 0% (theoretical agency cap-edge) without exploding", () => {
    expect(computeApplicationFeeCents(50000, 0)).toBe(0);
  });

  it("handles 100% (theoretical) without exploding", () => {
    expect(computeApplicationFeeCents(50000, 1)).toBe(50000);
  });

  it("rejects negative amounts", () => {
    expect(() => computeApplicationFeeCents(-1, 0.10)).toThrow();
  });

  it("rejects fee percentages outside [0, 1]", () => {
    expect(() => computeApplicationFeeCents(100, -0.01)).toThrow();
    expect(() => computeApplicationFeeCents(100, 1.01)).toThrow();
  });

  it("rejects non-finite inputs", () => {
    expect(() => computeApplicationFeeCents(Number.NaN, 0.10)).toThrow();
    expect(() => computeApplicationFeeCents(100, Number.POSITIVE_INFINITY)).toThrow();
  });
});

describe("chargeForEpisode", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Reset hoisted builder map
    for (const k of Object.keys(supabaseAdmin._builders)) delete supabaseAdmin._builders[k];
    // Reset row staging
    for (const k of Object.keys(supabaseTables)) delete supabaseTables[k];

    supabaseTables.deals = {
      row: {
        id: "deal_1",
        brand_id: "user_brand_1",
        brand_profile_id: null,
        payment_method_id: "pm_deal_card",
        ad_type: "host_read",
      },
      error: null,
    };
    supabaseTables.insertion_orders = {
      row: { id: "io_1", deal_id: "deal_1" },
      error: null,
    };
    supabaseTables.io_line_items = {
      row: { id: "li_1", gross_rate: "250.00", io_id: "io_1", verified: true },
      error: null,
    };
    supabaseTables.profiles = {
      row: {
        id: "user_brand_1",
        email: "brand@example.com",
        stripe_customer_id: "cus_brand_1",
        platform_fee_percentage: "0.07",
      },
      error: null,
    };

    stripe.customers.retrieve.mockResolvedValue({
      id: "cus_brand_1",
      invoice_settings: { default_payment_method: "pm_card_visa" },
    });
    stripe.paymentIntents.create.mockResolvedValue({
      id: "pi_test_1",
      status: "succeeded",
      amount: 26750,
    });
  });

  it("charges as host_read when the ad_type column is not on deals yet", async () => {
    supabaseTables.deals = {
      row: {
        id: "deal_1",
        brand_id: "user_brand_1",
        brand_profile_id: null,
        payment_method_id: "pm_deal_card",
      },
      missingAdType: true,
    } as typeof supabaseTables.deals;
    const result = await chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" });
    expect(result.status).toBe("succeeded");
    expect(stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
  });

  it("fails closed when the deal read fails for a reason other than a missing column", async () => {
    supabaseTables.deals = {
      row: null,
      error: { code: "42501", message: "permission denied for table deals" },
    };
    await expect(chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" })).rejects.toThrow(/not found/);
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    expect(supabaseAdmin._builders.payments_insert?._inserted?.() ?? null).toBeNull();
  });

  it("throws before Stripe or a payments write when the ad type is not enabled", async () => {
    supabaseTables.deals.row = {
      id: "deal_1",
      brand_id: "user_brand_1",
      brand_profile_id: null,
      payment_method_id: "pm_deal_card",
      ad_type: "impression",
    };
    await expect(chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" })).rejects.toBeInstanceOf(
      ChargeAdTypeNotEnabledError
    );
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    expect(supabaseAdmin._builders.payments_insert).toBeUndefined();
  });

  it("charges a $250 line at 7% as $267.50, snapshots a $17.50 fee, and keeps the $250 gross", async () => {
    const result = await chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" });

    // Stripe was called with the right shape — the load-bearing assertion.
    expect(stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
    const [createArg, createOpts] = stripe.paymentIntents.create.mock.calls[0];
    expect(createArg).toMatchObject({
      amount: 26750,
      currency: "usd",
      customer: "cus_brand_1",
      payment_method: "pm_deal_card",
      off_session: true,
      confirm: true,
    });
    // SEPARATE CHARGES & TRANSFERS: application_fee_amount is only legal
    // on direct/destination charges — Stripe rejects it on a
    // platform-account PI. The fee must NOT be in the create params,
    // and neither is transfer_data.
    expect(createArg.application_fee_amount).toBeUndefined();
    expect(createArg.transfer_data).toBeUndefined();
    expect(createArg.automatic_tax).toBeUndefined();
    expect(createArg.metadata).toMatchObject({
      deal_id: "deal_1",
      io_line_item_id: "li_1",
      platform_fee_percentage_at_charge: "0.07",
      application_fee_amount_cents: "1750",
    });
    // Idempotency key collapses retries on (deal_id, io_line_item_id).
    // v3: the amount is gross + fee. v2 charged the gross alone.
    expect(createOpts).toMatchObject({ idempotencyKey: "pi:v3:deal_1:li_1" });
    expect(stripe.paymentIntents.create).toHaveBeenCalledWith(
      {
        amount: 26750,
        currency: "usd",
        customer: "cus_brand_1",
        payment_method: "pm_deal_card",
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

    // payments row carries the snapshot. amount is the legacy dollar gross.
    const paymentsBuilder = supabaseAdmin._builders.payments_insert;
    expect(paymentsBuilder._inserted()).toMatchObject({
      deal_id: "deal_1",
      io_line_item_id: "li_1",
      stripe_payment_intent_id: "pi_test_1",
      amount_charged_cents: 26750,
      application_fee_amount_cents: 1750,
      platform_fee_percentage_at_charge: 0.07,
      gross_amount_cents: 25000,
      amount: 250,
      status: "succeeded",
    });

    expect(result).toMatchObject({
      paymentId: "pay_row_1",
      stripePaymentIntentId: "pi_test_1",
      amountChargedCents: 26750,
      applicationFeeAmountCents: 1750,
      platformFeePercentageAtCharge: 0.07,
      status: "succeeded",
    });

    // Domain event fired.
    expect(logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "payment.charged", entityType: "payment" })
    );
  });

  it("charges a $250 line at 5% as $262.50 and snapshots a $12.50 fee", async () => {
    supabaseTables.profiles.row = {
      id: "user_brand_1",
      email: "brand@example.com",
      stripe_customer_id: "cus_brand_1",
      platform_fee_percentage: "0.05",
    };

    await chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" });

    const [createArg] = stripe.paymentIntents.create.mock.calls[0];
    expect(createArg.amount).toBe(26250);
    expect(createArg.application_fee_amount).toBeUndefined();
    expect(createArg.transfer_data).toBeUndefined();
    expect(createArg.automatic_tax).toBeUndefined();
    expect(createArg.metadata.application_fee_amount_cents).toBe("1250");
    const paymentsBuilder = supabaseAdmin._builders.payments_insert;
    expect(paymentsBuilder._inserted()).toMatchObject({
      amount_charged_cents: 26250,
      application_fee_amount_cents: 1250,
      platform_fee_percentage_at_charge: 0.05,
      gross_amount_cents: 25000,
    });
  });

  it("charges a $250 line at 4% as $260 and snapshots a $10 fee", async () => {
    supabaseTables.profiles.row = {
      id: "user_brand_1",
      email: "brand@example.com",
      stripe_customer_id: "cus_brand_1",
      platform_fee_percentage: "0.04",
    };

    await chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" });

    const [createArg] = stripe.paymentIntents.create.mock.calls[0];
    expect(createArg.amount).toBe(26000);
    expect(createArg.application_fee_amount).toBeUndefined();
    expect(createArg.transfer_data).toBeUndefined();
    expect(createArg.automatic_tax).toBeUndefined();
    expect(createArg.metadata.application_fee_amount_cents).toBe("1000");
    const paymentsBuilder = supabaseAdmin._builders.payments_insert;
    expect(paymentsBuilder._inserted()).toMatchObject({
      amount_charged_cents: 26000,
      application_fee_amount_cents: 1000,
      platform_fee_percentage_at_charge: 0.04,
      gross_amount_cents: 25000,
    });
  });

  it("falls back to the customer default payment method for legacy/manual card flows", async () => {
    supabaseTables.deals.row = {
      id: "deal_1",
      brand_id: "user_brand_1",
      brand_profile_id: null,
      payment_method_id: null,
      ad_type: "host_read",
    };

    await chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" });

    expect(stripe.customers.retrieve).toHaveBeenCalledWith("cus_brand_1");
    const [createArg] = stripe.paymentIntents.create.mock.calls[0];
    expect(createArg.payment_method).toBe("pm_card_visa");
  });

  it("refuses to charge when the deal and customer have no saved payment method", async () => {
    supabaseTables.deals.row = {
      id: "deal_1",
      brand_id: "user_brand_1",
      brand_profile_id: null,
      payment_method_id: null,
      ad_type: "host_read",
    };
    stripe.customers.retrieve.mockResolvedValueOnce({
      id: "cus_brand_1",
      invoice_settings: { default_payment_method: null },
    });

    await expect(
      chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" })
    ).rejects.toThrow(/no saved payment_method_id/);
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
  });

  it("refuses to charge when the brand profile has no stripe_customer_id", async () => {
    supabaseTables.profiles.row = {
      id: "user_brand_1",
      email: "brand@example.com",
      stripe_customer_id: null,
      platform_fee_percentage: "0.07",
    };

    await expect(
      chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" })
    ).rejects.toThrow(/no stripe_customer_id/);
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
  });

  it("short-circuits on an existing non-failed payment without touching Stripe", async () => {
    supabaseTables["payments:precheck"] = {
      row: {
        id: "pay_prior",
        stripe_payment_intent_id: "pi_prior",
        amount_charged_cents: 25000,
        application_fee_amount_cents: 2500,
        platform_fee_percentage_at_charge: "0.10",
        status: "succeeded",
      },
    };

    const result = await chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" });

    expect(result).toEqual({
      paymentId: "pay_prior",
      stripePaymentIntentId: "pi_prior",
      amountChargedCents: 25000,
      applicationFeeAmountCents: 2500,
      platformFeePercentageAtCharge: 0.10,
      status: "succeeded",
    });
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    // Replay does not reload the brand fee.
    expect(supabaseAdmin.from.mock.calls.map((call) => call[0])).not.toContain("profiles");
    // No state changed — no duplicate payment.charged event.
    expect(logEvent).not.toHaveBeenCalled();
  });

  it("fails closed (no Stripe call) when the existing-payment pre-check errors", async () => {
    supabaseTables["payments:precheck"] = { error: { message: "db down" } };

    await expect(
      chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" })
    ).rejects.toThrow(/Failed to check for an existing payment/);
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
  });

  it("treats a stripe_payment_intent_id unique-index collision (23505) as an idempotent replay", async () => {
    supabaseTables.payments_insert = {
      error: { code: "23505", message: "duplicate key value violates unique constraint" },
    };
    supabaseTables["payments:lookup"] = {
      row: {
        id: "pay_existing",
        stripe_payment_intent_id: "pi_test_1",
        amount_charged_cents: 25000,
        application_fee_amount_cents: 2500,
        platform_fee_percentage_at_charge: 0.10,
        status: "succeeded",
      },
    };

    const result = await chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" });

    expect(result).toMatchObject({
      paymentId: "pay_existing",
      stripePaymentIntentId: "pi_test_1",
      status: "succeeded",
    });
    // Replay path: the original call already logged payment.charged.
    expect(logEvent).not.toHaveBeenCalled();
  });

  it("still throws on a non-23505 persistence error", async () => {
    supabaseTables.payments_insert = {
      error: { code: "XX000", message: "boom" },
    };

    await expect(
      chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" })
    ).rejects.toThrow(/Failed to persist payments row/);
  });

  it("refuses an undelivered line before the platform fee is read or Stripe is called", async () => {
    supabaseTables.io_line_items.row = {
      id: "li_1",
      gross_rate: "250.00",
      io_id: "io_1",
      verified: false,
    };

    await expect(
      chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" })
    ).rejects.toBeInstanceOf(ChargeNotDeliveredError);
    expect(supabaseAdmin.from.mock.calls.map((call) => call[0])).not.toContain("profiles");
    expect(supabaseAdmin.from.mock.calls.map((call) => call[0])).not.toContain("payments");
    expect(stripe.customers.retrieve).not.toHaveBeenCalled();
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    expect(supabaseAdmin._builders.payments_insert).toBeUndefined();
  });

  it("refuses a line with no verified flag the same way", async () => {
    supabaseTables.io_line_items.row = {
      id: "li_1",
      gross_rate: "250.00",
      io_id: "io_1",
      verified: null,
    };

    await expect(
      chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" })
    ).rejects.toBeInstanceOf(ChargeNotDeliveredError);
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    expect(supabaseAdmin.from.mock.calls.map((call) => call[0])).not.toContain("profiles");
  });

  it("refuses an undelivered line even when a payments row already exists", async () => {
    supabaseTables.io_line_items.row = {
      id: "li_1",
      gross_rate: "250.00",
      io_id: "io_1",
      verified: false,
    };
    supabaseTables["payments:precheck"] = {
      row: {
        id: "pay_prior",
        stripe_payment_intent_id: "pi_prior",
        amount_charged_cents: 27500,
        application_fee_amount_cents: 2500,
        platform_fee_percentage_at_charge: "0.10",
        status: "succeeded",
      },
    };

    await expect(
      chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" })
    ).rejects.toBeInstanceOf(ChargeNotDeliveredError);
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    expect(supabaseAdmin.from.mock.calls.map((call) => call[0])).not.toContain("payments");
    expect(supabaseAdmin.from.mock.calls.map((call) => call[0])).not.toContain("profiles");
  });

  it("rejects a line whose insertion order belongs to another deal before any Stripe call or payments insert", async () => {
    supabaseTables.insertion_orders.row = { id: "io_1", deal_id: "deal_2" };

    await expect(
      chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" })
    ).rejects.toBeInstanceOf(ChargeOwnershipError);
    expect(stripe.customers.retrieve).not.toHaveBeenCalled();
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    expect(supabaseAdmin._builders.payments_insert?._inserted() ?? null).toBeNull();
  });

  it("rejects a line with a null io_id the same way", async () => {
    supabaseTables.io_line_items.row = {
      id: "li_1",
      gross_rate: "250.00",
      io_id: null,
    };

    await expect(
      chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" })
    ).rejects.toBeInstanceOf(ChargeOwnershipError);
    expect(stripe.customers.retrieve).not.toHaveBeenCalled();
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    expect(supabaseAdmin._builders.payments_insert?._inserted() ?? null).toBeNull();
  });

  it("rejects a missing insertion order the same way", async () => {
    supabaseTables.insertion_orders = {
      row: null,
      error: {
        code: "PGRST116",
        message: "JSON object requested, multiple (or no) rows returned",
      },
    };

    await expect(
      chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_1" })
    ).rejects.toBeInstanceOf(ChargeOwnershipError);
    expect(stripe.customers.retrieve).not.toHaveBeenCalled();
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    expect(supabaseAdmin._builders.payments_insert?._inserted() ?? null).toBeNull();
  });

  it("fails closed with a plain Error when the insertion order read errors, and does not call Stripe", async () => {
    supabaseTables.insertion_orders = {
      row: null,
      error: { code: "XX000", message: "db-secret-text" },
    };
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const err = await chargeForEpisode({
      dealId: "deal_1",
      ioLineItemId: "li_1",
    }).catch((caught: unknown) => caught);

    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(ChargeOwnershipError);
    expect((err as Error).message).toBe("Charge lookup failed.");
    expect((err as Error).message).not.toContain("db-secret-text");
    expect((err as Error).message).not.toContain("io_1");
    expect(warnSpy).toHaveBeenCalledWith(
      "[chargeForEpisode] insertion order lookup failed:",
      "XX000"
    );
    expect(warnSpy.mock.calls.flat().join(" ")).not.toContain("db-secret-text");
    expect(warnSpy.mock.calls.flat().join(" ")).not.toContain("io_1");
    warnSpy.mockRestore();
    expect(stripe.customers.retrieve).not.toHaveBeenCalled();
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    expect(supabaseAdmin._builders.payments_insert?._inserted() ?? null).toBeNull();
  });

  it("rejects a missing line with ChargeOwnershipError and does not call Stripe or insert a payment", async () => {
    supabaseTables.io_line_items = {
      row: null,
      error: { code: "PGRST116", message: "no rows" },
    };

    await expect(
      chargeForEpisode({ dealId: "deal_1", ioLineItemId: "li_missing" })
    ).rejects.toBeInstanceOf(ChargeOwnershipError);
    expect(stripe.customers.retrieve).not.toHaveBeenCalled();
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    expect(supabaseAdmin._builders.payments_insert?._inserted() ?? null).toBeNull();
  });

  it("fails closed with a fixed message when the line read errors", async () => {
    supabaseTables.io_line_items = {
      row: null,
      error: { code: "XX000", message: "db-secret-text" },
    };
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    const err = await chargeForEpisode({
      dealId: "deal_1",
      ioLineItemId: "li_foreign",
    }).catch((caught: unknown) => caught);

    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(ChargeOwnershipError);
    expect((err as Error).message).toBe("Charge lookup failed.");
    expect((err as Error).message).not.toContain("db-secret-text");
    expect((err as Error).message).not.toContain("li_foreign");
    expect(warnSpy).toHaveBeenCalledWith(
      "[chargeForEpisode] line item lookup failed:",
      "XX000"
    );
    expect(warnSpy.mock.calls.flat().join(" ")).not.toContain("db-secret-text");
    expect(warnSpy.mock.calls.flat().join(" ")).not.toContain("li_foreign");
    warnSpy.mockRestore();
    expect(stripe.customers.retrieve).not.toHaveBeenCalled();
    expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
    expect(supabaseAdmin._builders.payments_insert?._inserted() ?? null).toBeNull();
  });
});
