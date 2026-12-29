/**
 * Ink & Gold class strings for the signed-in app.
 *
 * Colors, borders, and the radius come from the `.brand-app` variables in
 * tokens.css. Do not paste a second copy of these strings into a screen.
 *
 * New screens:
 * - primaryButton — navy fill, cream label, hover fade, pressed fade. Add
 *   padding, gap, width, and disabled rules beside it.
 * - secondaryButton — white fill, hairline, ink label, band hover and press.
 *   Add padding beside it.
 * - inkFilledButton — ink fill, white label. The make-good Approve button.
 *   Use the string as-is.
 * - panel — white card, hairline. Add padding beside it.
 * - field — standard text input (full width, 8px-token radius via style).
 * - mutedText / inkText — the two text colors.
 * - radiusStyle — `{ borderRadius: var(--ts-radius) }` for the style prop.
 * - modalScrim — the full-screen modal backdrop (ink at 40%).
 *
 * Existing screens that already differ in padding, type size, hover, or
 * focus keep that difference beside the matching chrome string
 * (primaryFill, secondarySurface, fieldSurface). Do not add a class that
 * fights one already in the string (two `px-*` utilities on one element).
 */
import { tokens } from "./tokens";

/**
 * Navy fill and cream label, without weight or hover.
 * The interpretation confirm control is the screen that omits font-medium.
 */
export const primaryTone =
  "inline-flex items-center bg-[var(--ts-accent)] text-[var(--ts-accent-foreground)]";

/** Navy fill and cream label, without the opacity hover. */
export const primaryFill = `${primaryTone} font-medium`;

/** Navy fill, cream label, hover fade, pressed fade. The filled button. */
export const primaryButton = `${primaryFill} hover:opacity-90 active:opacity-80`;

/**
 * Ink fill, white label. Make-good Approve. The only ink-filled button.
 */
export const inkFilledButton =
  "inline-flex items-center justify-center bg-[var(--ts-ink-on-paper)] px-3 py-2 text-sm font-medium text-[var(--ts-paper)] hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50";

/** White fill and hairline, without label color or hover. */
export const secondarySurface =
  "border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] font-medium";

/** White fill, hairline, ink label, band hover and press. The quiet button. */
export const secondaryButton = `${secondarySurface} text-[var(--ts-ink-on-paper)] hover:bg-[var(--ts-band-shows)] active:bg-[var(--ts-band-shows)]`;

/** White card, hairline. */
export const panel =
  "border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)]";

/** Input chrome: hairline, white fill, ink text. Padding stays at the call site when it differs. */
export const fieldSurface = `${panel} text-[var(--ts-ink-on-paper)]`;

/** Standard text input. */
export const field = `w-full ${fieldSurface} px-3 py-2 text-sm placeholder:text-[var(--ts-ink-muted-on-paper)] focus:border-[var(--ts-accent)] focus:outline-none`;

export const mutedText = "text-[var(--ts-ink-muted-on-paper)]";

export const inkText = "text-[var(--ts-ink-on-paper)]";

/** Full-screen modal backdrop. Ink at 40%. */
export const modalScrim = "bg-[var(--ts-ink-on-paper)]/40";

export const radiusStyle = { borderRadius: tokens.radius } as const;
