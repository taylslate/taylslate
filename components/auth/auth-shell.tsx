import type { ReactNode } from "react";
import { appBodyFont, appDisplayFont } from "@/lib/brand/app-fonts";
import { MarketingChrome } from "@/components/marketing/marketing-chrome";
import { panel } from "@/lib/brand/ui";

export const inputClass =
  "w-full rounded-[var(--ts-radius)] border border-[var(--ts-ink-muted-on-paper)] bg-[var(--ts-paper)] px-3 py-2 text-base text-[var(--ts-ink-on-paper)] placeholder:text-[var(--ts-ink-muted-on-paper)] focus:border-[var(--ts-accent)] focus:outline-none sm:text-sm";
export const labelClass =
  "mb-1.5 block text-sm font-medium text-[var(--ts-ink-on-paper)]";
export const primaryBtnClass =
  "w-full rounded-[var(--ts-radius)] bg-[var(--ts-accent)] py-2.5 text-sm font-medium text-[var(--ts-accent-foreground)] hover:opacity-90 active:opacity-80 disabled:cursor-not-allowed disabled:opacity-50";
export const secondaryBtnClass =
  "w-full rounded-[var(--ts-radius)] border border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] py-2.5 text-sm font-medium text-[var(--ts-ink-on-paper)] hover:bg-[var(--ts-canvas)] disabled:cursor-not-allowed disabled:opacity-50";

const cardClass = `${panel} w-full max-w-md rounded-[var(--ts-radius)] p-8 shadow-sm`;

export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <MarketingChrome
      tone="ink-gold"
      minimal
      className={`brand-app ${appDisplayFont.variable} ${appBodyFont.variable}`}
    >
      <main className="flex flex-1 items-center justify-center px-6 py-16">
        <div className={cardClass}>{children}</div>
      </main>
    </MarketingChrome>
  );
}
