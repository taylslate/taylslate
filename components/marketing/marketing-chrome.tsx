import { Children, Fragment, isValidElement, type ReactElement, type ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";

export function MarketingWordmark() {
  return (
    <Link href="/" className="flex items-center gap-2.5">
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
  "text-sm text-[var(--ts-ink-muted-on-paper)] hover:text-[var(--ts-ink-on-paper)]";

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

export function MarketingChrome({
  children,
  actions,
  wide = false,
  tone = "paper",
  className = "",
  membershipsCurrent = false,
}: {
  children: ReactNode;
  actions?: ReactNode;
  wide?: boolean;
  tone?: "paper" | "ink-gold";
  className?: string;
  /** True on /memberships so the shared nav marks that link as the current page. */
  membershipsCurrent?: boolean;
}) {
  const width = wide ? "max-w-6xl" : "max-w-5xl";
  const ink = tone === "ink-gold";
  const membershipsClass = membershipsCurrent
    ? "text-sm font-medium text-[var(--ts-ink-on-paper)]"
    : navLink;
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
        <nav className={`mx-auto flex ${width} flex-wrap items-center justify-between gap-x-4 gap-y-3 px-6 py-3`}>
          <MarketingWordmark />
          <div className="flex max-w-full flex-wrap items-center justify-start gap-x-4 gap-y-2 sm:justify-end sm:gap-x-6">
            {headerNavLinks(
              actions,
              <Link
                href="/memberships"
                className={membershipsClass}
                aria-current={membershipsCurrent ? "page" : undefined}
              >
                Memberships
              </Link>,
            )}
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
        <div className={`mx-auto flex ${width} flex-wrap items-center justify-between gap-x-6 gap-y-3 px-6 py-6`}>
          <span className="text-sm text-[var(--ts-ink-muted-on-paper)]">
            &copy; 2026 Taylslate
          </span>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <Link
              href="/memberships"
              className={membershipsClass}
              aria-current={membershipsCurrent ? "page" : undefined}
            >
              Memberships
            </Link>
            <Link
              href="/terms"
              className="text-sm text-[var(--ts-ink-muted-on-paper)] hover:text-[var(--ts-ink-on-paper)]"
            >
              Terms
            </Link>
            <Link
              href="/privacy"
              className="text-sm text-[var(--ts-ink-muted-on-paper)] hover:text-[var(--ts-ink-on-paper)]"
            >
              Privacy
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
