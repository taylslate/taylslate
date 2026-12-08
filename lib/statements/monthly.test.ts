import { describe, expect, it } from "vitest";
import { assembleStatement, monthWindow, STATEMENT_FOOTER } from "./monthly";

const WINDOW = monthWindow("2026-03")!;

function payment(over: Record<string, unknown> = {}) {
  return {
    id: "pay-1",
    deal_id: "deal-a",
    io_line_item_id: "line-1",
    amount_charged_cents: 11000,
    application_fee_amount_cents: 1000,
    charged_at: "2026-03-15T12:00:00.000Z",
    status: "succeeded",
    ...over,
  };
}

describe("monthly statement assembly", () => {
  it("keeps brand A off brand B and drops audience fields", () => {
    const statement = assembleStatement({
      month: "2026-03",
      monthLabel: WINDOW.label,
      emailsStopped: false,
      userId: "brand-a",
      brandProfileIds: ["bp-a"],
      windowStart: WINDOW.start,
      windowEnd: WINDOW.end,
      deals: [
        { id: "deal-a", ad_type: "package", num_episodes: 3, brand_id: "brand-a", agency_id: null, brand_profile_id: "bp-a" },
        { id: "deal-b", ad_type: "host_read", num_episodes: 1, brand_id: "brand-b", agency_id: null, brand_profile_id: "bp-b" },
      ],
      orders: [
        { id: "io-a", deal_id: "deal-a", io_number: "IO-A" },
        { id: "io-b", deal_id: "deal-b", io_number: "IO-B" },
      ],
      lines: [
        { id: "line-1", io_id: "io-a", show_name: "Show A", gross_rate: 100, verified: true, post_date: "2026-03-01" },
        { id: "line-2", io_id: "io-a", show_name: "Show A", gross_rate: 100, verified: false, post_date: "2026-03-08" },
        { id: "line-b", io_id: "io-b", show_name: "Show B", gross_rate: 50, verified: true, post_date: "2026-03-02" },
      ],
      payments: [
        payment(),
        payment({ id: "pay-b", deal_id: "deal-b", io_line_item_id: "line-b", charged_at: "2026-03-02T00:00:00.000Z" }),
        payment({ id: "pay-old", charged_at: "2026-02-28T23:00:00.000Z" }),
        payment({ id: "pay-next", charged_at: "2026-04-01T00:00:00.000Z" }),
        payment({ id: "pay-pending", status: "pending", io_line_item_id: "line-2" }),
        payment({ id: "pay-failed", status: "failed" }),
      ],
    });
    expect(statement.reads).toHaveLength(1);
    expect(statement.reads[0].showName).toBe("Show A");
    expect(statement.reads[0].readLabel).toBe("Read 1 of 3");
    expect(statement.reads[0].verifiedSoFar).toBe(1);
    expect(statement.footer).toBe(STATEMENT_FOOTER);
    expect(JSON.stringify(statement)).not.toMatch(/guaranteed_downloads|actual_downloads|audience|views/i);
    expect(WINDOW.start).toBe("2026-03-01T00:00:00.000Z");
    expect(WINDOW.end).toBe("2026-04-01T00:00:00.000Z");
  });

  it("includes an agency deal and skips a pending charge", () => {
    const shared = {
      month: "2026-03",
      monthLabel: WINDOW.label,
      emailsStopped: false,
      userId: "agency-1",
      brandProfileIds: [] as string[],
      windowStart: WINDOW.start,
      windowEnd: WINDOW.end,
      deals: [
        { id: "deal-a", ad_type: "host_read", num_episodes: 1, brand_id: "brand-a", agency_id: "agency-1", brand_profile_id: null },
      ],
      orders: [{ id: "io-a", deal_id: "deal-a", io_number: "IO-A" }],
      lines: [{ id: "line-1", io_id: "io-a", show_name: "Show A", gross_rate: 100, verified: true, post_date: "2026-03-01" }],
    };
    const pending = assembleStatement({ ...shared, payments: [payment({ status: "pending" })] });
    expect(pending.readCount).toBe(0);
    const charged = assembleStatement({ ...shared, payments: [payment({ status: "succeeded" })] });
    expect(charged.readCount).toBe(1);
    expect(charged.deals[0].totalChargedCents).toBe(11000);
  });
});
