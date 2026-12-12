import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const { stripe, tables } = vi.hoisted(() => ({
  stripe: {
    transfers: { create: vi.fn(), list: vi.fn() },
    paymentIntents: { retrieve: vi.fn() },
  },
  tables: {} as Record<string, Row[]>,
}));

function builder(table: string) {
  const filters: Array<{ col: string; val: unknown; kind: string }> = [];
  let op: "select" | "insert" | "update" = "select";
  let pending: Row = {};
  const run = (one: boolean) => {
    const rows = (tables[table] ??= []);
    if (op === "insert") {
      const row = { ...pending, id: pending.id ?? `po_${rows.length + 1}` };
      rows.push(row);
      return { data: one ? row : [row], error: null };
    }
    const hits = rows.filter((row) =>
      filters.every((filter) => {
        const value = row[filter.col];
        if (filter.kind === "is") return filter.val == null ? value == null : value === filter.val;
        if (filter.kind === "in") return (filter.val as unknown[]).includes(value);
        if (filter.kind === "not-null") return value != null;
        return value === filter.val;
      })
    );
    if (op === "update") {
      for (const hit of hits) Object.assign(hit, pending);
    }
    return { data: one ? hits[0] ?? null : hits, error: null };
  };
  const chain = {
    select() {
      return chain;
    },
    insert(row: Row) {
      op = "insert";
      pending = row;
      return chain;
    },
    update(row: Row) {
      op = "update";
      pending = row;
      return chain;
    },
    eq(col: string, val: unknown) {
      filters.push({ col, val, kind: "eq" });
      return chain;
    },
    is(col: string, val: unknown) {
      filters.push({ col, val, kind: "is" });
      return chain;
    },
    in(col: string, val: unknown[]) {
      filters.push({ col, val, kind: "in" });
      return chain;
    },
    not(col: string) {
      filters.push({ col, val: null, kind: "not-null" });
      return chain;
    },
    order() {
      return chain;
    },
    limit() {
      return chain;
    },
    maybeSingle: async () => run(true),
    single: async () => run(true),
    then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
      return Promise.resolve(run(false)).then(resolve, reject);
    },
  };
  return chain;
}

vi.mock("@/lib/stripe/server", () => ({ stripe }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: { from: (table: string) => builder(table) },
}));
vi.mock("@/lib/data/events", () => ({ logEvent: vi.fn(async () => null) }));
vi.mock("@/lib/email/send", () => ({ sendEmail: vi.fn(async () => ({ ok: true })) }));
vi.mock("@/lib/auth/auth-email", () => ({ getAuthEmail: vi.fn(async () => null) }));

import { transferEarlyPayoutForPayment, transferPayoutForPayment, PayoutNotClearedError } from "./transfer";
import { releaseHeldPayoutsForShow } from "./release";

function base() {
  tables.deals = [{ id: "deal_1", show_id: "show_1", show_profile_id: "sp_1" }];
  tables.show_profiles = [{ id: "sp_1", user_id: "user_1" }];
  tables.profiles = [{ id: "user_1", stripe_connect_account_id: "acct_1" }];
  tables.shows = [{ id: "show_1", name: "Night Desk" }];
  tables.payouts = [];
  tables.show_ownership_proofs = [];
  tables.payments = [
    {
      id: "pay_1",
      deal_id: "deal_1",
      io_line_item_id: "li_1",
      stripe_payment_intent_id: "pi_1",
      amount_charged_cents: 26750,
      application_fee_amount_cents: 1750,
      gross_amount_cents: 25000,
      settled_at: null,
      status: "processing",
      payment_method_type: "us_bank_account",
      returned_at: null,
    },
  ];
}

beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Object.keys(tables)) delete tables[key];
  base();
  stripe.transfers.create.mockResolvedValue({ id: "tr_1" });
  stripe.transfers.list.mockResolvedValue({ data: [] });
  stripe.paymentIntents.retrieve.mockResolvedValue({ latest_charge: "ch_1" });
});

describe("bank payout gate", () => {
  it("does not transfer or hold a processing bank payment", async () => {
    const result = await transferPayoutForPayment("pay_1");
    expect(result).toBeNull();
    expect(stripe.transfers.create).not.toHaveBeenCalled();
    expect(stripe.paymentIntents.retrieve).not.toHaveBeenCalled();
    expect(tables.payouts).toHaveLength(0);
  });

  it("throws before Stripe for an early payout on a processing bank payment", async () => {
    await expect(transferEarlyPayoutForPayment("pay_1", 0.025)).rejects.toBeInstanceOf(
      PayoutNotClearedError
    );
    expect(stripe.transfers.create).not.toHaveBeenCalled();
  });

  it("refuses a later release after a return that landed before the transfer", async () => {
    tables.payments[0].settled_at = "2026-12-01T00:00:00Z";
    tables.payments[0].status = "succeeded";
    const held = await transferPayoutForPayment("pay_1");
    expect(held).toBeNull();
    expect(tables.payouts).toHaveLength(1);
    expect(tables.payouts[0].stripe_transfer_id).toBeNull();
    expect(stripe.transfers.create).not.toHaveBeenCalled();

    tables.payments[0].status = "failed";
    tables.payments[0].returned_at = "2026-12-08T00:00:00Z";
    tables.show_ownership_proofs = [
      { id: "proof_1", show_id: "show_1", show_profile_id: "sp_1", status: "verified" },
    ];
    const released = await releaseHeldPayoutsForShow("show_1");
    expect(released.released).toBe(0);
    expect(stripe.transfers.create).not.toHaveBeenCalled();
    expect(tables.payouts[0].stripe_transfer_id).toBeNull();
  });

  it("transfers a cleared card payment with the v2 key and source_transaction", async () => {
    tables.payments[0] = {
      ...tables.payments[0],
      payment_method_type: "card",
      status: "succeeded",
      settled_at: "2026-12-01T00:00:00Z",
      returned_at: null,
    };
    tables.show_ownership_proofs = [
      { id: "proof_1", show_id: "show_1", show_profile_id: "sp_1", status: "verified" },
    ];
    const result = await transferPayoutForPayment("pay_1");
    expect(result?.stripeTransferId).toBe("tr_1");
    expect(stripe.transfers.create).toHaveBeenCalledWith(
      expect.objectContaining({ source_transaction: "ch_1", amount: 25000 }),
      { idempotencyKey: "transfer:v2:pay_1" }
    );
  });
});
