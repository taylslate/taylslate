import { field, mutedText, panel, primaryButton, radiusStyle, secondaryButton } from "@/lib/brand/ui";
export { field as fieldClass };

export const crmRadius = radiusStyle;

export const crmCard = `${panel} px-4 py-3`;
export const crmMuted = `${mutedText} text-sm`;
export const crmKicker =
  "text-[11px] font-medium uppercase tracking-[0.18em] text-[var(--ts-accent-text)]";
export const primaryButtonClass = `${primaryButton} justify-center px-4 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ts-accent)] disabled:cursor-not-allowed disabled:opacity-50`;
export const ghostButtonClass = `${secondaryButton} inline-flex items-center justify-center px-4 py-2 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ts-accent)] disabled:cursor-not-allowed disabled:opacity-50`;

export const labelClass = "mb-1.5 block text-sm font-medium text-[var(--ts-ink-on-paper)]";
