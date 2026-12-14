import type { ReactNode } from "react";
import Link from "next/link";

export const primaryButtonClass =
  "inline-flex items-center justify-center rounded-[var(--ts-radius)] bg-[var(--ts-accent)] px-5 py-2.5 text-sm font-medium text-[var(--ts-accent-foreground)] hover:opacity-90";

export const quietLinkClass =
  "text-sm font-medium text-[var(--ts-ink-on-paper)] underline decoration-[var(--ts-hairline-on-paper)] underline-offset-4 hover:decoration-[var(--ts-ink-on-paper)]";

const headingStyle = {
  fontFamily: 'var(--font-app-display), Georgia, "Iowan Old Style", serif',
  fontWeight: 640,
  letterSpacing: "-0.045em",
} as const;

export function StatusScreen({
  heading,
  detail,
  wordmark,
  fill = false,
  children,
}: {
  heading: string;
  detail: string;
  wordmark?: ReactNode;
  fill?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={
        fill
          ? "flex min-h-screen flex-col bg-[var(--ts-canvas)] px-6 py-10 text-[var(--ts-ink-on-paper)]"
          : "px-6 py-16 text-[var(--ts-ink-on-paper)] sm:px-10"
      }
    >
      <div className="mx-auto w-full max-w-lg">
        {wordmark ?? null}
        <h1
          className={`text-3xl text-[var(--ts-ink-on-paper)] ${wordmark ? "mt-16" : ""}`}
          style={headingStyle}
        >
          {heading}
        </h1>
        <p className="mt-3 text-sm leading-6 text-[var(--ts-ink-muted-on-paper)]">{detail}</p>
        <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">{children}</div>
      </div>
    </div>
  );
}

export function RecordNotFound({ href, label }: { href: string; label: string }) {
  return (
    <StatusScreen heading="Page not found" detail="The page you asked for is not here.">
      <Link href={href} className={primaryButtonClass}>
        {label}
      </Link>
    </StatusScreen>
  );
}
