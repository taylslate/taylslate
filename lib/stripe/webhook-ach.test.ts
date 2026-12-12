import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;
type Filter =
  | { kind: "eq"; col: string; val: unknown }
  | { kind: "is"; col: string; val: unknown }
  | { kind: "in"; col: string; val: unknown[] }
  | { kind: "not"; col: string; op: string; val: unknown };

const { stripe, tables, logEvent, ledgerMissing, paymentReadError } = vi.hoisted(() => ({
  stripe: {
    webhooks: { constructEvent: vi.fn() },
    paymentIntents: { retrieve: vi.fn() },
    transfers: { create: vi.fn(), list: vi.fn(), createReversal: vi.fn() },
    refunds: { create: vi.fn() },
  },
  tables: {} as Record<string, Row[]>,
  logEvent: vi.fn(async () => null),
  ledgerMissing: { current: false },
  paymentReadError: { current: null as { code: string; message: string } | null },
}));

function matches(row: Row, filters: Filter[]): boolean {
  return filters.every((filter) => {
    const value = row[filter.col];
    if (filter.kind === "eq") return value === filter.val;
    if (filter.kind === "is") return filter.val == null ? value == null : value === filter.val;
    if (filter.kind === "in") return filter.val.includes(value);
    if (filter.op === "is") return filter.val == null ? value != null : value !== filter.val;
    return value !== filter.val;
  });
}

vi.mock("./server", () => ({ stripe }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    from(table: string) {
      const filters: Filter[] = [];
      let op: "select" | "insert" | "update" = "select";
      let pending: Row = {};
      const run = (one: boolean) => {
        if (table === "stripe_webhook_events" && ledgerMissing.current) {
          return {
            data: null,
            error: { code: "42P01", message: 'relation "public.stripe_webhook_events" does not exist' },
          };
        }
        const rows = (tables[table] ??= []);
        if (table === "payments" && op === "select" && paymentReadError.current) {
          return { data: null, error: paymentReadError.current };
        }
        if (op === "insert") {
          if (
            table === "stripe_webhook_events" &&
            rows.some((row) => row.event_id === pending.event_id)
          ) {
            return { data: null, error: { code: "23505", message: "duplicate key" } };
          }
          const row = { ...pending };
          if (table === "stripe_webhook_events" && row.outcome == null) row.outcome = "received";
          if (table === "payouts" && row.id == null) row.id = `po_${rows.length + 1}`;
          rows.push(row);
          return { data: one ? row : [row], error: null };
        }
        const hits = rows.filter((row) => matches(row, filters));
        if (op === "update") {
          for (const hit of hits) Object.assign(hit, pending);
        }
        if (one) return { data: hits[0] ?? null, error: null };
        return { data: hits, error: null };
      };
      const builder = {
        select() {
          return builder;
        },
        insert(row: Row) {
          op = "insert";
          pending = row;
          return builder;
        },
        update(row: Row) {
          op = "update";
          pending = row;
          return builder;
        },
        eq(col: string, val: unknown) {
          filters.push({ kind: "eq", col, val });
          return builder;
        },
        is(col: string, val: unknown) {
          filters.push({ kind: "is", col, val });
          return builder;
        },
        in(col: string, val: unknown[]) {
          filters.push({ kind: "in", col, val });
          return builder;
        },
        not(col: string, cmp: string, val: unknown) {
          filters.push({ kind: "not", col, op: cmp, val });
          return builder;
        },
        order() {
          return builder;
        },
        limit() {
          return builder;
        },
        maybeSingle: async () => run(true),
        single: async () => run(true),
        then(resolve: (value: unknown) => unknown, reject?: (err: unknown) => unknown) {
          return Promise.resolve(run(false)).then(resolve, reject);
        },
      };
      return builder;
    },
  },
}));
vi.mock("@/lib/data/events", () => ({ logEvent }));
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/auth/auth-email", () => ({ getAuthEmail: vi.fn(async () => null) }));

import { verifyAndHandleStripeEvent } from "./webhook";

function resetTables() {
  for (const key of Object.keys(tables)) delete tables[key];
  tables.deals = [{ id: "deal_1", show_id: "show_1", show_profile_id: "sp_1" }];
  tables.show_ownership_proofs = [
    { id: "proof_1", show_id: "show_1", show_profile_id: "sp_1", status: "verified" },
  ];
  tables.show_profiles = [{ id: "sp_1", user_id: "user_1" }];
  tables.profiles = [{ id: "user_1", stripe_connect_account_id: "acct_1" }];
  tables.payouts = [];
  tables.payments = [];
  tables.stripe_webhook_events = [];
}

function payment(overrides: Row = {}): Row {
  const row = {
    id: "pay_1",
    deal_id: "deal_1",
    io_line_item_id: "li_1",
    stripe_payment_intent_id: "pi_1",
    status: "pending",
    payment_method_type: "us_bank_account",
    settled_at: null,
    returned_at: null,
    failure_code: null,
    stripe_charge_id: null,
    gross_amount_cents: 25000,
    amount_charged_cents: 26750,
    application_fee_amount_cents: 1750,
    ...overrides,
  };
  tables.payments = [row];
  return row;
}

function event(id: string, type: string, object: Row) {
  stripe.webhooks.constructEvent.mockReturnValueOnce({ id, type, data: { object } });
  return verifyAndHandleStripeEvent({ rawBody: "{}", signatureHeader: "sig" });
}

beforeEach(() => {
  vi.clearAllMocks();
  ledgerMissing.current = false;
  paymentReadError.current = null;
  resetTables();
  process.env.STRIPE_WEBHOOK_SECRET = "whsec_test";
  stripe.paymentIntents.retrieve.mockResolvedValue({ id: "pi_1", latest_charge: "ch_1" });
  stripe.transfers.create.mockResolvedValue({ id: "tr_1" });
  stripe.transfers.list.mockResolvedValue({ data: [] });
});

describe("ACH webhook", () => {
  it("settles once on charge.succeeded and transfers with source_transaction", async () => {
    payment();
    await event("evt_proc", "payment_intent.processing", { id: "pi_1" });
    expect(tables.payments[0].status).toBe("processing");
    expect(stripe.transfers.create).not.toHaveBeenCalled();

    await event("evt_pi", "payment_intent.succeeded", { id: "pi_1", status: "succeeded" });
    expect(tables.payments[0].status).toBe("succeeded");
    expect(tables.payments[0].settled_at).toBeNull();
    expect(stripe.transfers.create).not.toHaveBeenCalled();

    await event("evt_ch", "charge.succeeded", { id: "ch_1", payment_intent: "pi_1" });
    expect(tables.payments[0].status).toBe("succeeded");
    expect(tables.payments[0].settled_at).toEqual(expect.any(String));
    expect(tables.payments[0].stripe_charge_id).toBe("ch_1");
    expect(stripe.transfers.create).toHaveBeenCalledTimes(1);
    expect(stripe.transfers.create).toHaveBeenCalledWith(
      expect.objectContaining({
        amount: 25000,
        currency: "usd",
        destination: "acct_1",
        source_transaction: "ch_1",
        transfer_group: "deal_1",
      }),
      { idempotencyKey: "transfer:v2:pay_1" }
    );
    expect(tables.payouts).toHaveLength(1);

    const settledAt = tables.payments[0].settled_at;
    await event("evt_ch_2", "charge.succeeded", { id: "ch_1", payment_intent: "pi_1" });
    expect(tables.payments[0].settled_at).toBe(settledAt);
    expect(stripe.transfers.create).toHaveBeenCalledTimes(1);
  });

  it("fails a bank charge once and does not create a payout", async () => {
    payment({ status: "processing" });
    await event("evt_fail", "payment_intent.payment_failed", {
      id: "pi_1",
      last_payment_error: { code: "insufficient_funds" },
    });
    await event("evt_ch_fail", "charge.failed", {
      id: "ch_fail",
      payment_intent: "pi_1",
      failure_code: "insufficient_funds",
    });
    expect(tables.payments[0].status).toBe("failed");
    expect(tables.payments[0].failure_code).toBe("insufficient_funds");
    expect(tables.payments[0].returned_at).toBeNull();
    expect(tables.payouts).toHaveLength(0);
    expect(stripe.transfers.create).not.toHaveBeenCalled();
    const failedLogs = (logEvent.mock.calls as unknown as Array<[{ eventType: string }]>).filter(
      (call) => call[0].eventType === "payment.failed"
    );
    expect(failedLogs).toHaveLength(1);
  });

  it("flags a late return after transfer and does not reverse or un-fail", async () => {
    payment({
      status: "succeeded",
      settled_at: "2026-12-01T00:00:00Z",
    });
    tables.payouts = [{ id: "po_1", payment_id: "pay_1", stripe_transfer_id: "tr_old", amount_cents: 25000 }];
    const errors: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    });

    await event("evt_return", "charge.failed", {
      id: "ch_return",
      payment_intent: "pi_1",
      failure_code: "debit_not_authorized",
    });
    expect(tables.payments[0].status).toBe("failed");
    expect(tables.payments[0].returned_at).toEqual(expect.any(String));
    expect(tables.payments[0].settled_at).toBe("2026-12-01T00:00:00Z");
    expect(errors.join("\n")).toContain("ach_return_after_transfer");
    expect(logEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "payout.at_risk_return",
        payload: { payment_id: "pay_1", deal_id: "deal_1", amount_cents: 25000 },
      })
    );
    expect(stripe.transfers.createReversal).not.toHaveBeenCalled();
    expect(stripe.refunds.create).not.toHaveBeenCalled();
    expect(stripe.transfers.create).not.toHaveBeenCalled();

    await event("evt_replay", "charge.succeeded", { id: "ch_1", payment_intent: "pi_1" });
    expect(tables.payments[0].status).toBe("failed");
    expect(tables.payments[0].returned_at).toEqual(expect.any(String));
    expect(stripe.transfers.create).not.toHaveBeenCalled();
  });

  it("logs an at-risk dispute without reversing the transfer", async () => {
    payment({ status: "succeeded", settled_at: "2026-12-01T00:00:00Z" });
    tables.payouts = [{ id: "po_1", payment_id: "pay_1", stripe_transfer_id: "tr_old", amount_cents: 25000 }];
    await event("evt_dp", "charge.dispute.created", {
      id: "dp_1",
      payment_intent: "pi_1",
      reason: "debit_not_authorized",
      amount: 26750,
    });
    expect(tables.payments[0].status).toBe("disputed");
    expect(logEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "payout.at_risk_return",
        payload: expect.objectContaining({ reason: "dispute", payment_id: "pay_1", deal_id: "deal_1" }),
      })
    );
    expect(stripe.transfers.createReversal).not.toHaveBeenCalled();
  });

  it("runs a duplicate event id once and fails open when the ledger is missing", async () => {
    payment({ status: "processing" });
    await event("evt_once", "payment_intent.payment_failed", {
      id: "pi_1",
      last_payment_error: { code: "account_closed" },
    });
    expect(tables.stripe_webhook_events[0].outcome).toBe("handled");
    logEvent.mockClear();
    const second = await event("evt_once", "payment_intent.payment_failed", {
      id: "pi_1",
      last_payment_error: { code: "account_closed" },
    });
    expect(second.handled).toBe(false);
    expect(logEvent).not.toHaveBeenCalled();

    ledgerMissing.current = true;
    payment({ id: "pay_2", stripe_payment_intent_id: "pi_2", status: "pending" });
    await event("evt_open", "payment_intent.processing", { id: "pi_2" });
    expect(tables.payments.find((row) => row.id === "pay_2")?.status).toBe("processing");
  });

  it("keeps a card charge on pi's settled transfer key", async () => {
    payment({
      payment_method_type: "card",
      status: "succeeded",
      gross_amount_cents: 25000,
      application_fee_amount_cents: 2500,
      amount_charged_cents: 27500,
    });
    await event("evt_card", "charge.succeeded", { id: "ch_card", payment_intent: "pi_1" });
    expect(tables.payments[0].settled_at).toEqual(expect.any(String));
    expect(stripe.transfers.create).toHaveBeenCalledWith(
      expect.objectContaining({ source_transaction: "ch_1", amount: 25000 }),
      { idempotencyKey: "transfer:v2:pay_1" }
    );
  });

  it("does not let a later card SetupIntent replace a saved bank", async () => {
    tables.deals = [
      {
        id: "deal_1",
        show_id: "show_1",
        show_profile_id: "sp_1",
        payment_method_id: "pm_bank",
        payment_method_type: "us_bank_account",
        mandate_id: "mandate_1",
      },
    ];
    await event("evt_card_late", "setup_intent.succeeded", {
      id: "seti_card",
      payment_method: "pm_card_late",
      metadata: { deal_id: "deal_1" },
    });
    expect(tables.deals[0].payment_method_id).toBe("pm_bank");
    expect(tables.deals[0].payment_method_type).toBe("us_bank_account");
    expect(tables.deals[0].mandate_id).toBe("mandate_1");
    expect(logEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "deal.payment_method_conflict",
        payload: { deal_id: "deal_1" },
      })
    );
    expect(logEvent).not.toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "deal.payment_method_attached" })
    );
  });

  it("does not mark a bank return handled when the payment read fails", async () => {
    payment({ status: "succeeded", settled_at: "2026-12-01T00:00:00Z" });
    paymentReadError.current = { code: "08000", message: "connection failed" };
    const errors: string[] = [];
    vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
      errors.push(args.map(String).join(" "));
    });
    const result = await event("evt_read_fail", "charge.failed", {
      id: "ch_fail",
      payment_intent: "pi_1",
      failure_code: "debit_not_authorized",
    });
    expect(result.handled).toBe(false);
    expect(tables.stripe_webhook_events[0].outcome).toBe("error");
    expect(tables.payments[0].status).toBe("succeeded");
    expect(tables.payments[0].returned_at).toBeNull();
    expect(errors.join("\n")).toContain("payment_read_failed");
    expect(errors.join("\n")).not.toContain("connection failed");
  });

  it("does not settle a bank payment on the card path when the payment read fails", async () => {
    payment({ status: "processing", settled_at: null });
    paymentReadError.current = { code: "08000", message: "connection failed" };
    const result = await event("evt_read_fail_settle", "charge.succeeded", {
      id: "ch_1",
      payment_intent: "pi_1",
    });
    expect(result.handled).toBe(false);
    expect(tables.stripe_webhook_events[0].outcome).toBe("error");
    expect(tables.payments[0].status).toBe("processing");
    expect(tables.payments[0].settled_at).toBeNull();
    expect(stripe.transfers.create).not.toHaveBeenCalled();
  });

  it("does not write the database when the signature is bad", async () => {
    stripe.webhooks.constructEvent.mockImplementationOnce(() => {
      throw new Error("Invalid signature");
    });
    await expect(
      verifyAndHandleStripeEvent({ rawBody: "{}", signatureHeader: "bad" })
    ).rejects.toThrow(/Invalid signature/);
    expect(tables.stripe_webhook_events).toHaveLength(0);
  });
});
