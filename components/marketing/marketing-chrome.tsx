import { Children, Fragment, isValidElement, type ReactElement, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { tokens } from "@/lib/brand/tokens";

export function MarketingWordmark() {
  return (
    <Link href="/" className="flex min-h-11 items-center gap-2.5">
      <Image
        src="/mark.png"
        alt=""
        width={28}
        height={28}
        className="h-7 w-7"
        priority
      />
      <span className="ts-wordmark text-[15px] font-semibold tracking-tight">taylslate</span>
    </Link>
  );
}

const navLink =
  "inline-flex min-h-11 items-center whitespace-nowrap text-sm text-[var(--ts-ink-muted-on-paper)] hover:text-[var(--ts-ink-on-paper)]";

const currentNavLink =
  "inline-flex min-h-11 items-center whitespace-nowrap text-sm font-medium text-[var(--ts-ink-on-paper)]";

const startFreeClass =
  "hidden min-h-11 items-center bg-[var(--ts-accent)] px-3.5 py-1.5 text-sm font-medium text-[var(--ts-accent-foreground)] hover:opacity-90 active:opacity-80 sm:inline-flex";

function isFragmentElement(
  node: ReactNode,
): node is ReactElement<{ children?: ReactNode }> {
  return (
    isValidElement<{ children?: ReactNode }>(node) &&
    (node.type === Fragment || String(node.type) === "Symbol(react.fragment)")
  );
}

function linkLabel(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(linkLabel).join("");
  if (isFragmentElement(node)) return linkLabel(node.props.children);
  if (isValidElement<{ children?: ReactNode }>(node)) return linkLabel(node.props.children);
  return "";
}

function flattenNav(node: ReactNode | undefined): ReactNode[] {
  const out: ReactNode[] = [];
  for (const item of Children.toArray(node)) {
    if (isFragmentElement(item)) out.push(...flattenNav(item.props.children));
    else out.push(item);
  }
  return out;
}

/** Header only. Memberships sits immediately after Pricing when that link is present. */
function headerNavLinks(actions: ReactNode | undefined, membershipsLink: ReactNode): ReactNode {
  const items = flattenNav(actions);
  const pricingAt = items.findIndex((item) => linkLabel(item).trim() === "Pricing");
  if (pricingAt === -1) {
    return (
      <>
        {membershipsLink}
        {actions}
      </>
    );
  }
  return (
    <>
      {items.slice(0, pricingAt + 1)}
      {membershipsLink}
      {items.slice(pricingAt + 1)}
    </>
  );
}

function DefaultMarketingNav({
  membershipsCurrent,
}: {
  membershipsCurrent: boolean;
}) {
  return (
    <>
      <Link href="/for-shows" className={navLink}>
        For shows
      </Link>
      <Link href="/#pricing" className={navLink}>
        Pricing
      </Link>
      <Link
        href="/memberships"
        className={membershipsCurrent ? currentNavLink : navLink}
        aria-current={membershipsCurrent ? "page" : undefined}
      >
        Memberships
      </Link>
      <Link href="/login" className={navLink}>
        Log in
      </Link>
      <Link
        href="/signup"
        className={startFreeClass}
        style={{ borderRadius: tokens.radius }}
      >
        Start free
      </Link>
    </>
  );
}

export function MarketingChrome({
  children,
  actions,
  wide = false,
  tone = "paper",
  className = "",
  membershipsCurrent = false,
  minimal = false,
}: {
  children: ReactNode;
  actions?: ReactNode;
  wide?: boolean;
  tone?: "paper" | "ink-gold";
  className?: string;
  /** True on /memberships so the shared nav marks that link as the current page. */
  membershipsCurrent?: boolean;
  /** Auth pages keep the wordmark and a short path back, without the full marketing nav. */
  minimal?: boolean;
}) {
  const width = wide ? "max-w-6xl" : "max-w-5xl";
  const ink = tone === "ink-gold";
  const membershipsClass = membershipsCurrent ? currentNavLink : navLink;
  const headerActions =
    actions ??
    (minimal ? null : (
      <DefaultMarketingNav membershipsCurrent={membershipsCurrent} />
    ));
  return (
    <div
      className={`marketing-page flex min-h-screen flex-col text-[var(--ts-ink-on-paper)] ${
        ink ? "brand-app bg-[var(--ts-canvas)]" : "bg-[var(--ts-paper)]"
      } ${className}`}
    >
      <header
        className={`sticky top-0 z-10 border-b bg-[var(--ts-paper)] ${
          ink
            ? "border-[var(--ts-hairline-on-paper)]"
            : "border-[var(--ts-ink-on-paper)]/10"
        }`}
      >
        <nav
          className={`mx-auto flex ${width} flex-wrap items-center justify-between gap-x-3 gap-y-0 px-4 py-1 sm:flex-nowrap sm:gap-x-4 sm:px-6`}
        >
          <MarketingWordmark />
          <div className="flex flex-wrap items-center justify-end gap-x-3 sm:flex-nowrap sm:gap-x-5">
            {minimal
              ? headerActions
              : actions
                ? headerNavLinks(
                    actions,
                    <Link
                      href="/memberships"
                      className={membershipsClass}
                      aria-current={membershipsCurrent ? "page" : undefined}
                    >
                      Memberships
                    </Link>,
                  )
                : headerActions}
          </div>
        </nav>
      </header>
      {children}
      <footer
        className={`border-t ${
          ink
            ? "border-[var(--ts-hairline-on-paper)] bg-[var(--ts-paper)]"
            : "border-[var(--ts-ink-on-paper)]/10"
        }`}
      >
        <div className={`mx-auto flex ${width} flex-wrap items-center justify-between gap-x-6 gap-y-1 px-6 py-4`}>
          <span className="inline-flex min-h-11 items-center text-sm text-[var(--ts-ink-muted-on-paper)]">
            &copy; 2026 Taylslate
          </span>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <Link href="/for-shows" className={navLink}>
              For shows
            </Link>
            <Link href="/#pricing" className={navLink}>
              Pricing
            </Link>
            <Link
              href="/memberships"
              className={membershipsClass}
              aria-current={membershipsCurrent ? "page" : undefined}
            >
              Memberships
            </Link>
            <Link href="/terms" className={navLink}>
              Terms
            </Link>
            <Link href="/privacy" className={navLink}>
              Privacy
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
