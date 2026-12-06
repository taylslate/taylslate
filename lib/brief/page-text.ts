// A product URL has to yield real page text before we ask a model to
// describe the product. A title, a login wall, or a JavaScript interstitial
// is not enough.

export const MIN_PAGE_TEXT_CHARS = 280;
const BLOCK_PAGE_MAX_CHARS = 1200;

const BLOCK_PAGE = [
  /enable javascript/i,
  /just a moment/i,
  /checking your browser/i,
  /attention required/i,
  /access denied/i,
  /\bcaptcha\b/i,
  /are you a robot/i,
  /please (log|sign) in to continue/i,
  /sign in to continue/i,
  /log in to continue/i,
];

export type PageTextAssessment =
  | { ok: true; text: string }
  | { ok: false; reason: "thin" | "blocked" };

export function assessPageText(raw: string): PageTextAssessment {
  const text = raw.replace(/\s+/g, " ").trim();
  const letters = (text.match(/[A-Za-z0-9]/g) ?? []).length;
  const blocked = BLOCK_PAGE.some((pattern) => pattern.test(text));
  if (blocked && text.length < BLOCK_PAGE_MAX_CHARS) {
    return { ok: false, reason: "blocked" };
  }
  if (letters < MIN_PAGE_TEXT_CHARS) {
    return { ok: false, reason: "thin" };
  }
  return { ok: true, text };
}

export const PAGE_UNREADABLE_MESSAGE =
  "Couldn't read enough of this page. Enter the product details instead.";
