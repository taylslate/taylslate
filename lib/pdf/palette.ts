/**
 * Ink & Gold colors for the IO and invoice PDFs.
 *
 * jsPDF cannot read CSS variables, so these are the `.brand-app` values
 * from lib/brand/tokens.css as 0–255 channels. Hex lives only here.
 * Helvetica stays; this file does not embed Fraunces or Figtree.
 *
 * Role map:
 * - navy: header bar, table head, totals box, and section headings
 * - cream: primary text on those navy fills (title, column labels, totals)
 * - onNavyMuted: secondary text on navy (document number, dates, total labels).
 *   This is `--ts-ink-muted` on `.brand-app`.
 * - accentText: small section labels (party blocks and signature roles)
 * - ink: body text
 * - muted: secondary text on the page
 * - hairline: rules
 * - canvas: row stripes and the invoice reference band
 * - paper: the page, and the invisible DocuSign anchor ink. Anchors stay
 *   paper white so the signature rule still covers the glyph. They are not cream.
 *
 * Invoice status colors are not CSS tokens. They keep the old meaning
 * and are darker than the retired bright green and amber so 8pt type
 * holds contrast on paper and on the canvas stripe.
 * - delivered: actual downloads recorded, and the line is not a make-good
 * - attention: make-good, under-delivery, or a non-zero adjustment.
 *   Clay, so it is not read as gold accent text or the gold mark.
 * - attentionWash: opaque 10% clay on paper behind the make-good notice.
 *   jsPDF treats a fourth setFillColor channel as CMYK, not alpha.
 */

export type PdfRgb = readonly [number, number, number];

function channels(hex: string): PdfRgb {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mix(fg: PdfRgb, bg: PdfRgb, amount: number): PdfRgb {
  return [
    Math.round(fg[0] * amount + bg[0] * (1 - amount)),
    Math.round(fg[1] * amount + bg[1] * (1 - amount)),
    Math.round(fg[2] * amount + bg[2] * (1 - amount)),
  ];
}

const navy = channels("#1b2a4a"); // --ts-accent, --ts-field
const cream = channels("#fbf7ee"); // --ts-accent-foreground, --ts-ink
const onNavyMuted = channels("#c9c2b4"); // --ts-ink-muted on .brand-app
const ink = channels("#141c2b"); // --ts-ink-on-paper
const accentText = channels("#7a5f17"); // --ts-accent-text
const muted = channels("#46526a"); // --ts-ink-muted-on-paper
const hairline = channels("#ddd8ce"); // --ts-hairline-on-paper
const canvas = channels("#f6f5f2"); // --ts-canvas
const paper = channels("#ffffff"); // --ts-paper
const delivered = channels("#245c42");
const attention = channels("#8a4e2a");

/** Share of attention mixed onto paper for the make-good notice band. */
export const ATTENTION_WASH_AMOUNT = 0.1;

export const pdfPalette = {
  navy,
  cream,
  onNavyMuted,
  ink,
  accentText,
  muted,
  hairline,
  canvas,
  paper,
  delivered,
  attention,
  attentionWash: mix(attention, paper, ATTENTION_WASH_AMOUNT),
} as const;
