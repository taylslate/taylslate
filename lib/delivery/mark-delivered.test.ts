import { beforeEach, describe, expect, it, vi } from "vitest";

const recordDeliveryOutcome = vi.fn();
const chargeForEpisode = vi.fn();
const logEvent = vi.fn();
const from = vi.fn();

vi.mock("@/lib/deal-records", () => ({
  recordDeliveryOutcome: (...args: unknown[]) => recordDeliveryOutcome(...args),
}));
vi.mock("@/lib/stripe/payment-intent", () => ({
  chargeForEpisode: (...args: unknown[]) => chargeForEpisode(...args),
}));
vi.mock("@/lib/data/events", () => ({
  logEvent: (...args: unknown[]) => logEvent(...args),
}));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: { from: (...args: unknown[]) => from(...args) },
}));

import { deliverAndChargeLine } from "@/lib/delivery/mark-delivered";

function chain(row: unknown) {
  const builder: {
    select: ReturnType<typeof vi.fn>;
    eq: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    single: ReturnType<typeof vi.fn>;
    then: (resolve: (value: { error: null }) => unknown) => Promise<unknown>;
  } = {
    select: vi.fn(),
    eq: vi.fn(),
    update: vi.fn(),
    single: vi.fn().mockResolvedValue({ data: row, error: null }),
    then: (resolve) => Promise.resolve({ error: null }).then(resolve),
  };
  builder.select.mockReturnValue(builder);
  builder.eq.mockReturnValue(builder);
  builder.update.mockReturnValue(builder);
  return builder;
}

beforeEach(() => {
  vi.clearAllMocks();
  from.mockImplementation((table: string) => {
    if (table === "io_line_items") {
      return chain({
        id: "line-1",
        io_id: "io-1",
        verified: false,
        actual_post_date: null,
        actual_downloads: null,
      });
    }
    if (table === "deals") return chain({ id: "deal-1", ad_type: "host_read" });
    return chain({ id: "io-1", deal_id: "deal-1" });
  });
  chargeForEpisode.mockResolvedValue({ status: "succeeded" });
  logEvent.mockResolvedValue(null);
  recordDeliveryOutcome.mockResolvedValue(undefined);
});

describe("deliverAndChargeLine price record hook", () => {
  it("records delivery only after the charge succeeds", async () => {
    const result = await deliverAndChargeLine({
      ioLineItemId: "line-1",
      actualDownloads: 9000,
    });
    expect(result.ok).toBe(true);
    expect(chargeForEpisode).toHaveBeenCalledWith({
      dealId: "deal-1",
      ioLineItemId: "line-1",
    });
    expect(recordDeliveryOutcome).toHaveBeenCalledWith("deal-1");
  });

  it("does not record delivery when the charge fails", async () => {
    chargeForEpisode.mockRejectedValue(new Error("card declined"));
    const result = await deliverAndChargeLine({ ioLineItemId: "line-1" });
    expect(result.ok).toBe(false);
    expect(recordDeliveryOutcome).not.toHaveBeenCalled();
  });

  it("rolls the delivery write back when the charge fails", async () => {
    const updates: unknown[] = [];
    from.mockImplementation((table: string) => {
      if (table === "io_line_items") {
        const builder = chain({
          id: "line-1",
          io_id: "io-1",
          verified: false,
          actual_post_date: "2026-01-02",
          actual_downloads: 100,
        });
        builder.update.mockImplementation((payload: unknown) => {
          updates.push(payload);
          return builder;
        });
        return builder;
      }
      if (table === "deals") return chain({ id: "deal-1", ad_type: "host_read" });
      return chain({ id: "io-1", deal_id: "deal-1" });
    });
    chargeForEpisode.mockRejectedValue(new Error("card declined"));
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
      expect(updates[0]).toMatchObject({ verified: true, actual_downloads: 9000 });
      expect(updates[1]).toEqual({
        verified: false,
        actual_post_date: "2026-01-02",
        actual_downloads: 100,
      });
      expect(recordDeliveryOutcome).not.toHaveBeenCalled();
      expect(logEvent).toHaveBeenCalledWith(
        expect.objectContaining({ eventType: "io_line_item.delivery_rolled_back" })
      );
    } finally {
      logged.mockRestore();
    }
  });

  it("delivers when the ad_type column is missing and the retry finds the deal", async () => {
    let dealReads = 0;
    from.mockImplementation((table: string) => {
      if (table === "io_line_items") {
        return chain({
          id: "line-1",
          io_id: "io-1",
          verified: false,
          actual_post_date: null,
          actual_downloads: null,
        });
      }
      if (table === "deals") {
        const builder = chain({ id: "deal-1", ad_type: "host_read" });
        builder.single = vi.fn(async () => {
          dealReads += 1;
          if (dealReads === 1) {
            return {
              data: null,
              error: { code: "42703", message: "column deals.ad_type does not exist" },
            };
          }
          return { data: { id: "deal-1" }, error: null };
        });
        return builder;
      }
      return chain({ id: "io-1", deal_id: "deal-1" });
    });
    const result = await deliverAndChargeLine({ ioLineItemId: "line-1" });
    expect(result.ok).toBe(true);
    expect(dealReads).toBe(2);
    expect(chargeForEpisode).toHaveBeenCalledTimes(1);
  });

  it("does not deliver when the deal read fails for a reason other than a missing column", async () => {
    from.mockImplementation((table: string) => {
      if (table === "io_line_items") {
        return chain({
          id: "line-1",
          io_id: "io-1",
          verified: false,
          actual_post_date: null,
          actual_downloads: null,
        });
      }
      if (table === "insertion_orders") return chain({ id: "io-1", deal_id: "deal-1" });
      if (table === "deals") {
        const builder = chain(null);
        builder.single = vi.fn(async () => ({
          data: null,
          error: { code: "42501", message: "permission denied for table deals" },
        }));
        return builder;
      }
      return chain({ id: "io-1", deal_id: "deal-1" });
    });
    const result = await deliverAndChargeLine({ ioLineItemId: "line-1" });
    expect(result).toMatchObject({ ok: false, status: 404 });
    expect(chargeForEpisode).not.toHaveBeenCalled();
    expect(logEvent).not.toHaveBeenCalled();
  });

  it("does not verify or log when the ad type is not enabled", async () => {
    from.mockImplementation((table: string) => {
      if (table === "io_line_items") {
        return chain({
          id: "line-1",
          io_id: "io-1",
          verified: false,
          actual_post_date: null,
          actual_downloads: null,
        });
      }
      if (table === "deals") return chain({ id: "deal-1", ad_type: "impression" });
      return chain({ id: "io-1", deal_id: "deal-1" });
    });
    const result = await deliverAndChargeLine({ ioLineItemId: "line-1" });
    expect(result).toEqual({
      ok: false,
      status: 409,
      error: "This ad type is not available.",
    });
    expect(chargeForEpisode).not.toHaveBeenCalled();
    expect(logEvent).not.toHaveBeenCalled();
    const lineBuilder = from.mock.results.find((call) => call.value)?.value;
    expect(lineBuilder).toBeTruthy();
  });

  it("still returns the charge when the outcome write throws", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    recordDeliveryOutcome.mockRejectedValue(new Error("secret@example.com relation missing"));
    const result = await deliverAndChargeLine({ ioLineItemId: "line-1" });
    expect(result.ok).toBe(true);
    const text = logged.mock.calls.map((call) => call.map(String).join(" ")).join("\n");
    expect(text).not.toMatch(/secret@example.com|relation missing/);
    logged.mockRestore();
  });
});
