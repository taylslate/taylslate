import { describe, expect, it } from "vitest";
import { dealPaymentClause, packagePaymentClause, storedPaymentClause } from "./io-terms";

const SHARED =
  "Each read is billed to the brand's card when it is verified as aired. Reads that do not air are not billed. The platform fee is added to each billed read.";

describe("packagePaymentClause", () => {
  it("prints the exact even split", () => {
    expect(packagePaymentClause(300000, 3)).toBe(
      `Package: 3 reads for $3,000.00, $1,000.00 per read. ${SHARED}`
    );
  });

  it("names the last read when leftover cents exist", () => {
    expect(packagePaymentClause(10000, 3)).toBe(
      `Package: 3 reads for $100.00, $33.33 per read, $33.34 for the last read. ${SHARED}`
    );
  });

  it("leaves the default payment clauses unchanged", () => {
    expect(storedPaymentClause({})).toBe("Net 30 EOM");
    expect(dealPaymentClause({})).toMatch(/Pay-as-delivers via Taylslate/);
    expect(storedPaymentClause({ payment_off_platform: true, payment_terms: "Net 15" }, "ignored")).toBe(
      "Net 15"
    );
  });
});
