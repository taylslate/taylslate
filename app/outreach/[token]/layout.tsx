// Public pitch. No sidebar and no auth gate. Readable without an account.
// Ink & Gold, same font variables and wordmark header as the marketing nav.

import { appBodyFont, appDisplayFont } from "@/lib/brand/app-fonts";
import { MarketingWordmark } from "@/components/marketing/marketing-chrome";

export default function OutreachLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={`pitch-page brand-app flex min-h-screen flex-col bg-[var(--ts-canvas)] text-[var(--ts-ink-on-paper)] ${appDisplayFont.variable} ${appBodyFont.variable}`}
    >
      <header className="sticky top-0 z-10 border-b border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)]">
        <nav className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-6 py-3">
          <MarketingWordmark />
        </nav>
      </header>
      <div className="flex-1">{children}</div>
    </div>
  );
}
