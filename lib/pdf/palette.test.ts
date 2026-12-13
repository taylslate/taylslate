import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { InsertionOrder, Invoice, IOLineItem } from "@/lib/data/types";
import { generateInvoicePdf } from "./invoice-pdf";
import { generateIOPdf } from "./io-pdf";
import { ATTENTION_WASH_AMOUNT, pdfPalette, type PdfRgb } from "./palette";

function channels(hex: string): PdfRgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** jsPDF text operators use 3 decimals. Fills use 2. Trailing zeros are dropped. */
function operator(rgb: PdfRgb, digits: number): string {
  const channels = rgb.map((channel) => (channel / 255).toFixed(digits).replace(/0+$/, ""));
  return `${channels.join(" ")} rg`;
}

describe("Ink & Gold PDF palette", () => {
  it("maps the .brand-app tokens to jsPDF channels", () => {
    expect(pdfPalette.navy).toEqual(channels("#1b2a4a"));
    expect(pdfPalette.cream).toEqual(channels("#fbf7ee"));
    expect(pdfPalette.onNavyMuted).toEqual(channels("#c9c2b4"));
    expect(pdfPalette.ink).toEqual(channels("#141c2b"));
    expect(pdfPalette.accentText).toEqual(channels("#7a5f17"));
    expect(pdfPalette.muted).toEqual(channels("#46526a"));
    expect(pdfPalette.hairline).toEqual(channels("#ddd8ce"));
    expect(pdfPalette.canvas).toEqual(channels("#f6f5f2"));
    expect(pdfPalette.paper).toEqual(channels("#ffffff"));
  });

  it("keeps invoice status colors distinct from gold and from each other", () => {
    expect(pdfPalette.delivered).toEqual(channels("#245c42"));
    expect(pdfPalette.attention).toEqual(channels("#8a4e2a"));
    expect(pdfPalette.delivered).not.toEqual(pdfPalette.attention);
    expect(pdfPalette.attention).not.toEqual(pdfPalette.accentText);
    expect(pdfPalette.attentionWash).toEqual([
      Math.round(pdfPalette.attention[0] * ATTENTION_WASH_AMOUNT + pdfPalette.paper[0] * (1 - ATTENTION_WASH_AMOUNT)),
      Math.round(pdfPalette.attention[1] * ATTENTION_WASH_AMOUNT + pdfPalette.paper[1] * (1 - ATTENTION_WASH_AMOUNT)),
      Math.round(pdfPalette.attention[2] * ATTENTION_WASH_AMOUNT + pdfPalette.paper[2] * (1 - ATTENTION_WASH_AMOUNT)),
    ]);
  });

  it("does not leave the retired PDF channels in the generators", () => {
    const files = ["io-pdf.ts", "invoice-pdf.ts", "io-generator.ts", "palette.ts"];
    const retired = [
      ["15", "27", "45"],
      ["46", "125", "232"],
      ["90", "99", "112"],
      ["226", "229", "234"],
      ["26", "31", "39"],
      ["180", "190", "210"],
      ["247", "248", "250"],
      ["22", "163", "74"],
      ["245", "158", "11"],
    ].map((parts) => parts.join(", "));
    for (const file of files) {
      const source = readFileSync(new URL(`./${file}`, import.meta.url), "utf8");
      for (const needle of retired) {
        expect(source, `${file} still has ${needle}`).not.toContain(needle);
      }
    }
  });
});

function line(): IOLineItem {
  return {
    id: "line-1",
    format: "podcast",
    post_date: "2026-05-01",
    guaranteed_downloads: 12_000,
    show_name: "Harbor Light",
    placement: "mid-roll",
    is_scripted: false,
    is_personal_experience: false,
    reader_type: "host_read",
    content_type: "evergreen",
    pixel_required: false,
    gross_rate: 300,
    gross_cpm: 25,
    price_type: "cpm",
    net_due: 300,
    verified: false,
    make_good_triggered: false,
  };
}

function order(): InsertionOrder {
  const item = line();
  return {
    id: "io-1",
    io_number: "IO-2026-0004",
    deal_id: "deal-1",
    advertiser_name: "Aurora Sleep",
    advertiser_contact_name: "Brand Lead",
    advertiser_contact_email: "brand@aurora.example",
    publisher_name: "Harbor Light",
    publisher_contact_name: "Host",
    publisher_contact_email: "host@harbor.example",
    total_downloads: item.guaranteed_downloads,
    total_gross: item.gross_rate,
    total_net: item.net_due,
    payment_terms: "Net 30 EOM",
    competitor_exclusion: [],
    exclusivity_days: 90,
    rofr_days: 30,
    cancellation_notice_days: 14,
    download_tracking_days: 45,
    make_good_threshold: 0.1,
    status: "draft",
    created_at: "2026-04-23T00:00:00Z",
    updated_at: "2026-04-23T00:00:00Z",
    line_items: [item, { ...line(), id: "line-2", show_name: "Oddvice" }],
  };
}

function invoice(): Invoice {
  return {
    id: "inv-1",
    invoice_number: "INV-2026-0018",
    io_id: "io-1",
    io_number: "IO-2026-0004",
    bill_to_name: "Aurora Sleep",
    bill_to_email: "ap@aurora.example",
    from_name: "Harbor Light",
    from_email: "billing@harbor.example",
    advertiser_name: "Aurora Sleep",
    campaign_period: "May 2026",
    line_items: [
      {
        id: "li-1",
        io_line_item_id: "line-1",
        show_name: "Harbor Light",
        post_date: "2026-05-01",
        description: "Mid-roll host read",
        guaranteed_downloads: 12_000,
        actual_downloads: 13_000,
        rate: 300,
        make_good: false,
      },
      {
        id: "li-2",
        io_line_item_id: "line-2",
        show_name: "Oddvice",
        post_date: "2026-05-08",
        description: "Mid-roll host read",
        guaranteed_downloads: 20_000,
        actual_downloads: 9_000,
        rate: 500,
        make_good: true,
      },
    ],
    subtotal: 800,
    adjustments: -500,
    total_due: 300,
    status: "sent",
    due_date: "2026-06-30",
    created_at: "2026-05-20T00:00:00Z",
    updated_at: "2026-05-20T00:00:00Z",
  };
}

function fromParts(parts: readonly [string, string, string]): PdfRgb {
  return [Number(parts[0]), Number(parts[1]), Number(parts[2])] as const;
}

describe("rendered PDF colors", () => {
  const retiredNavy = operator(fromParts(["15", "27", "45"]), 2);
  const retiredBlue = operator(fromParts(["46", "125", "232"]), 3);

  it("paints the IO in navy, cream, and gold", () => {
    const text = generateIOPdf(order()).toString("latin1");
    expect(text).toContain(operator(pdfPalette.navy, 2));
    expect(text).toContain(operator(pdfPalette.cream, 3));
    expect(text).toContain(operator(pdfPalette.accentText, 3));
    expect(text).toContain(operator(pdfPalette.canvas, 2));
    expect(text).not.toContain(retiredNavy);
    expect(text).not.toContain(retiredBlue);
    expect(text).toContain("INSERTION ORDER");
    expect(text).toContain("IO-2026-0004");
  });

  it("paints the invoice status colors and the make-good wash", () => {
    const text = generateInvoicePdf(invoice()).toString("latin1");
    expect(text).toContain(operator(pdfPalette.navy, 2));
    expect(text).toContain(operator(pdfPalette.delivered, 3));
    expect(text).toContain(operator(pdfPalette.attention, 3));
    expect(text).toContain(operator(pdfPalette.attentionWash, 2));
    expect(text).not.toContain(retiredNavy);
    expect(text).not.toContain(retiredBlue);
    expect(text).not.toContain("245.00 158.00 11.00 15.00 k");
    expect(text).toContain("MAKE-GOOD NOTICE");
    expect(text).toContain("INV-2026-0018");
  });
});
