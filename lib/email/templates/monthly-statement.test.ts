import { describe, expect, it } from "vitest";
import { renderMonthlyStatementEmail } from "./monthly-statement";
import { STATEMENT_FOOTER } from "@/lib/statements/monthly";

describe("monthly statement email", () => {
  it("includes counts, totals, and the statement link, and no audience fields", () => {
    const email = renderMonthlyStatementEmail({
      month: "2026-03",
      monthLabel: "March 2026",
      reads: [],
      deals: [
        {
          dealId: "deal-a",
          dealLabel: "Show A",
          ioNumber: "IO-A",
          adTypeLabel: "Package",
          reads: 2,
          totalChargedCents: 22000,
        },
      ],
      readCount: 2,
      totalChargedCents: 22000,
      footer: STATEMENT_FOOTER,
      emailsStopped: false,
    });
    expect(email.subject).toBe("Your Taylslate statement for March 2026");
    expect(email.text).toContain("2 verified reads");
    expect(email.text).toContain("IO-A");
    expect(email.text).toContain("/statements?month=2026-03");
    expect(email.text).toContain(STATEMENT_FOOTER);
    expect(email.html).not.toMatch(/guaranteed_downloads|actual_downloads|audience size|views/i);
    expect(`${email.subject} ${email.text}`).not.toContain("\u2014");
  });
});
