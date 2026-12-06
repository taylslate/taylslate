import { describe, expect, it } from "vitest";
import { assessImportedIO } from "./io-validation";

describe("assessImportedIO", () => {
  it("marks fields the PDF did not state and still fills a preview value", () => {
    const { io, provenance } = assessImportedIO({
      advertiser_name: "SaunaBox",
      publisher_name: "Acquired Media",
      publisher_contact_name: "Ben",
      publisher_contact_email: "ben@acquired.fm",
      line_items: [
        {
          show_name: "Acquired",
          post_date: "2026-02-01",
          guaranteed_downloads: 10000,
          gross_rate: 250,
          net_due: 250,
          placement: null,
          price_type: null,
          format: null,
        },
      ],
    });

    expect(io.line_items?.[0].placement).toBe("mid-roll");
    expect(io.payment_terms).toBe("Net 30 EOM");
    expect(provenance.defaulted).toEqual(
      expect.arrayContaining([
        "line_items[0].placement",
        "line_items[0].price_type",
        "line_items[0].format",
        "payment_terms",
        "exclusivity_days",
      ])
    );
    expect(provenance.found).toContain("line_items[0].show_name");
    expect(provenance.defaulted).not.toContain("line_items[0].show_name");
  });
});
