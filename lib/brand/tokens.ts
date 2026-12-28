/**
 * Shared visual tokens for Taylslate marketing and dashboard chrome.
 *
 * Values live in tokens.css as CSS variables. Import this module instead of
 * copying hex. Applied on homepage, /login, /signup, /forgot-password,
 * /reset-password, /auth/magic, the authenticated dashboard shell
 * (layout + sidebar + /dashboard), the /campaigns list,
 * /campaigns/new (returning check-in + brief),
 * /campaigns/[id]/interpretation, the v2 conviction discovery
 * view at /campaigns/[id], the legacy campaign detail and
 * discovery list at /campaigns/[id], /campaigns/generated, the
 * media plan at /campaigns/[id]/plan, brand outreach at
 * /campaigns/[id]/outreach, the deals list at /deals, deal
 * detail at /deals/[id] (Wave 12 sign flow and the legacy edit),
 * the IO page at /deals/[id]/io, new deal at /deals/new, import
 * at /deals/import, the invoices list at
 * /invoices and invoice detail at /invoices/[id], the public
 * pitch page at /outreach/[token], brand settings at /settings,
 * /settings/brand-profile, and /settings/billing, the aircheck
 * review at /admin/airchecks/[ioLineItemId], managed brands at
 * /admin/brands, the onboarding role
 * picker, /onboarding/brand/*, /shows, and /onboarding/show/*.
 * globals.css body defaults are Ink & Gold. Nothing reads --brand-*.
 *
 * :root stays the marketing paper/copper palette. Email reads Ink & Gold
 * hexes from inkGoldHex and paints a white field.
 * Logged-in chrome and the public pitch page set .brand-app, which
 * overrides these variables to Ink & Gold.
 *
 * inkGoldHex is for surfaces that cannot read CSS variables (email,
 * crash pages). stripeFieldHex is the card-field pair for Stripe Elements,
 * which paint in a cross-origin iframe and cannot read --ts-* variables.
 * The channels match the .brand-app block in tokens.css.
 *
 * Button, panel, field, and text class strings live in lib/brand/ui.ts.
 * Import those instead of copying a navy fill or a hairline card.
 */
export const tokens = {
  field: "var(--ts-field)",
  ink: "var(--ts-ink)",
  inkMuted: "var(--ts-ink-muted)",
  canvas: "var(--ts-canvas)",
  paper: "var(--ts-paper)",
  inkOnPaper: "var(--ts-ink-on-paper)",
  inkMutedOnPaper: "var(--ts-ink-muted-on-paper)",
  accent: "var(--ts-accent)",
  accentForeground: "var(--ts-accent-foreground)",
  accentText: "var(--ts-accent-text)",
  gold: "var(--ts-gold)",
  hairline: "var(--ts-hairline)",
  hairlineOnPaper: "var(--ts-hairline-on-paper)",
  radius: "var(--ts-radius)",
  bandBrands: "var(--ts-band-brands)",
  bandShows: "var(--ts-band-shows)",
} as const;

export const inkGoldHex = {
  navy: "#1b2a4a",
  cream: "#fbf7ee",
  canvas: "#f6f5f2",
  ink: "#141c2b",
  /** Secondary text on white. .brand-app --ts-ink-muted-on-paper. */
  muted: "#46526a",
  /** Marks, and the focus ring. 4.41:1 on canvas. 2.96:1 on navy, under 3:1. */
  gold: "#8c6e1f",
  /**
   * Large text on navy. #8c6e1f is 2.96:1 on #1b2a4a.
   * Same hue, lightness 35%. 3.18:1 on navy, 4.10:1 on canvas.
   */
  goldOnNavy: "#927320",
  hairline: "#ddd8ce",
} as const;

/**
 * Stripe CardElement colors. Text is --ts-ink-on-paper. Placeholder is
 * --ts-ink-muted-on-paper. Elements cannot read the CSS variables.
 */
export const stripeFieldHex = {
  text: inkGoldHex.ink,
  placeholder: "#46526a",
} as const;
