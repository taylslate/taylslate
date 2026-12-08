import Image from "next/image";
import Link from "next/link";
import { appBodyFont, appDisplayFont } from "@/lib/brand/app-fonts";

export default function OnboardingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div
      className={`onboarding-flow brand-app flex min-h-screen flex-col bg-[var(--ts-canvas)] text-[var(--ts-ink-on-paper)] ${appDisplayFont.variable} ${appBodyFont.variable}`}
    >
      <header className="border-b border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)] px-4 py-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <Image
            src="/mark.png"
            alt=""
            width={28}
            height={28}
            className="h-7 w-7"
            priority
          />
          <span className="ts-wordmark text-[15px]">taylslate</span>
        </Link>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 py-10 sm:px-8 sm:py-12">
        <div className="w-full max-w-2xl">{children}</div>
      </main>
    </div>
  );
}
