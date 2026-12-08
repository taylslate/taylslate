import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const { stripe, tables, reads, from } = vi.hoisted(() => {
  const tables: Record<string, Row[]> = {
    io_line_items: [],
    insertion_orders: [],
    deals: [],
    profiles: [],
    payments: [],
  };
  const reads: string[] = [];
  const stripe = {
    customers: { retrieve: vi.fn() },
    paymentIntents: { create: vi.fn() },
  };

  function from(table: string) {
    reads.push(table);
    const filters: Array<(row: Row) => boolean> = [];
    let op: "select" | "update" | "insert" = "select";
    let payload: Row | null = null;
    const builder = {
      select: () => builder,
      eq: (column: string, value: unknown) => {
        filters.push((row) => row[column] === value);
        return builder;
      },
      neq: (column: string, value: unknown) => {
        filters.push((row) => row[column] !== value);
        return builder;
      },
      not: () => builder,
      order: () => builder,
      limit: () => builder,
      update: (next: Row) => {
        op = "update";
        payload = next;
        return builder;
      },
      insert: (next: Row) => {
        op = "insert";
        payload = next;
        return builder;
      },
      single: () => finish(true),
      maybeSingle: () => finish(false),
      then: (
        resolve: (value: { data: unknown; error: null }) => unknown,
        reject?: (reason: unknown) => unknown
      ) => Promise.resolve(apply()).then(resolve, reject),
    };

    function matched() {
      return (tables[table] ?? []).filter((row) => filters.every((keep) => keep(row)));
    }

    function apply() {
      if (op === "update" && payload) {
        for (const row of matched()) Object.assign(row, payload);
        return { data: null, error: null };
      }
      if (op === "insert" && payload) {
        const row = { id: "pay-1", ...payload };
        tables[table].push(row);
        return { data: row, error: null };
      }
      return { data: matched(), error: null };
    }

    async function finish(required: boolean) {
      if (op === "insert" && payload) {
        const row = { id: "pay-1", ...payload };
        tables[table].push(row);
        return { data: row, error: null };
      }
      const found = matched();
      if (required && found.length !== 1) {
        return { data: null, error: { code: "PGRST116", message: "no rows" } };
      }
      return { data: found[0] ? { ...found[0] } : null, error: null };
    }

    return builder;
  }

  return { stripe, tables, reads, from };
});

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: { from: (table: string) => from(table) },
}));
vi.mock("@/lib/stripe/server", () => ({ stripe }));
vi.mock("@/lib/data/events", () => ({
  logEvent: vi.fn(async () => null),
}));
vi.mock("@/lib/deal-records", () => ({
  recordDeliveryOutcome: vi.fn(async () => undefined),
}));
vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: vi.fn(async () => ({ id: "user-1", email: "brand@example.com" })),
  getBrandProfileByUserId: vi.fn(async () => ({ id: "bp-1" })),
  getWave12DealById: vi.fn(async () => ({ id: "deal-1", brand_profile_id: "bp-1" })),
}));

import { deliverAndChargeLine } from "@/lib/delivery/mark-delivered";
import { POST as chargeEpisode } from "@/app/api/deals/[id]/charge-episode/route";

function resetTables() {
  tables.io_line_items = [
    {
      id: "line-1",
      io_id: "io-1",
      verified: false,
      actual_post_date: null,
      actual_downloads: null,
      gross_rate: "250.00",
    },
  ];
  tables.insertion_orders = [{ id: "io-1", deal_id: "deal-1" }];
  tables.deals = [
    {
      id: "deal-1",
      brand_id: "user-1",
      brand_profile_id: null,
      payment_method_id: "pm_card",
      ad_type: "host_read",
    },
  ];
  tables.profiles = [
    {
      id: "user-1",
      email: "brand@example.com",
      stripe_customer_id: "cus_1",
      platform_fee_percentage: "0.10",
    },
  ];
  tables.payments = [];
  reads.length = 0;
}

beforeEach(() => {
  vi.clearAllMocks();
  resetTables();
  stripe.paymentIntents.create.mockResolvedValue({
    id: "pi_test_1",
    status: "succeeded",
    amount: 27500,
  });
});

describe("deliverAndChargeLine with the real charge", () => {
  it("returns 409 from charge-episode while the line is unverified and does not compute the fee", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await chargeEpisode(
        new Request("http://x/api/deals/deal-1/charge-episode", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ioLineItemId: "line-1" }),
        }) as never,
        { params: Promise.resolve({ id: "deal-1" }) }
      );
      expect(res.status).toBe(409);
      expect(await res.json()).toEqual({ error: "This line has not been delivered." });
      expect(stripe.paymentIntents.create).not.toHaveBeenCalled();
      expect(reads).not.toContain("profiles");
      expect(tables.payments).toHaveLength(0);
      expect(tables.io_line_items[0].verified).toBe(false);
    } finally {
      logged.mockRestore();
    }
  });

  it("charges a line only after deliverAndChargeLine sets verified", async () => {
    const result = await deliverAndChargeLine({ ioLineItemId: "line-1" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(tables.io_line_items[0].verified).toBe(true);
    expect(stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
    const [createArg] = stripe.paymentIntents.create.mock.calls[0];
    expect(createArg.amount).toBe(27500);
    expect(createArg.metadata.application_fee_amount_cents).toBe("2500");
    expect(result.charge.applicationFeeAmountCents).toBe(2500);
    expect(result.charge.amountChargedCents).toBe(27500);
    expect(tables.payments).toHaveLength(1);
    expect(tables.payments[0].gross_amount_cents).toBe(25000);
  });

  it("charges one package read and leaves the other lines and make-good alone", async () => {
    tables.deals[0].ad_type = "package";
    tables.profiles[0].platform_fee_percentage = "0.08";
    tables.io_line_items = [1, 2, 3].map((n) => ({
      id: `line-${n}`,
      io_id: "io-1",
      verified: false,
      actual_post_date: null,
      actual_downloads: null,
      gross_rate: "1000.00",
      guaranteed_downloads: 0,
      make_good_triggered: false,
    }));
    const result = await deliverAndChargeLine({ ioLineItemId: "line-1" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(stripe.paymentIntents.create).toHaveBeenCalledTimes(1);
    const [createArg] = stripe.paymentIntents.create.mock.calls[0];
    expect(createArg.amount).toBe(108000);
    expect(createArg.metadata.application_fee_amount_cents).toBe("8000");
    expect(tables.payments).toHaveLength(1);
    expect(tables.payments[0].platform_fee_percentage_at_charge).toBe(0.08);
    expect(tables.io_line_items[0].verified).toBe(true);
    expect(tables.io_line_items[1].verified).toBe(false);
    expect(tables.io_line_items[2].verified).toBe(false);
    expect(tables.io_line_items.every((line) => line.make_good_triggered !== true)).toBe(true);
    expect(tables.io_line_items.every((line) => line.guaranteed_downloads === 0)).toBe(true);
  });

  it("rolls verified back when the charge fails", async () => {
    stripe.paymentIntents.create.mockRejectedValueOnce(new Error("card declined"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const result = await deliverAndChargeLine({
        ioLineItemId: "line-1",
        actualDownloads: 9000,
      });
      expect(result).toMatchObject({
        ok: false,
        status: 502,
        chargeError: "card declined",
        rolledBack: true,
      });
      expect(tables.io_line_items[0]).toMatchObject({
        verified: false,
        actual_post_date: null,
        actual_downloads: null,
      });
      expect(tables.payments).toHaveLength(0);
    } finally {
      logged.mockRestore();
    }
  });
});
