// @vitest-environment jsdom

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { inkGoldHex } from "@/lib/brand/tokens";
import { hasAuthSessionCookie } from "@/components/status/session-cookie";

const cookieNames = vi.hoisted(() => ({ current: [] as string[] }));
const captureException = vi.hoisted(() => vi.fn());

vi.mock("next/headers", () => ({
  cookies: async () => ({
    getAll: () => cookieNames.current.map((name) => ({ name, value: "present" })),
  }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

vi.mock("next/image", () => ({
  default: () => null,
}));

vi.mock("@/lib/brand/app-fonts", () => ({
  appDisplayFont: { variable: "font-display-var" },
  appBodyFont: { variable: "font-body-var" },
}));

vi.mock("@sentry/nextjs", () => ({
  captureException,
}));

import NotFound from "./not-found";
import RouteError from "./error";
import DashboardError from "./(dashboard)/error";
import GlobalError from "./global-error";
import DealNotFound from "./(dashboard)/deals/not-found";
import CampaignNotFound from "./(dashboard)/campaigns/not-found";

const RETIRED = ["#f2ebe1", "#1c1915", "#c17a45", "—"];
const SECRET = "postgres password from the stack";

function read(rel: string): string {
  return readFileSync(join(process.cwd(), rel), "utf8");
}

function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const channel = (c: number) => {
      const s = c / 255;
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
    };
    return (
      0.2126 * channel((n >> 16) & 255) +
      0.7152 * channel((n >> 8) & 255) +
      0.0722 * channel(n & 255)
    );
  };
  const hi = Math.max(lum(a), lum(b));
  const lo = Math.min(lum(a), lum(b));
  return (hi + 0.05) / (lo + 0.05);
}

const OWNED = [
  "app/not-found.tsx",
  "app/error.tsx",
  "app/(dashboard)/error.tsx",
  "app/global-error.tsx",
  "app/(dashboard)/deals/not-found.tsx",
  "app/(dashboard)/campaigns/not-found.tsx",
  "components/status/status-screen.tsx",
  "components/status/error-recovery.tsx",
  "components/status/session-cookie.ts",
];

afterEach(() => {
  cleanup();
  cookieNames.current = [];
  captureException.mockClear();
  vi.unstubAllEnvs();
});

describe("session cookie names", () => {
  it("treats a Supabase auth cookie as signed in and ignores other cookies", () => {
    expect(hasAuthSessionCookie([])).toBe(false);
    expect(hasAuthSessionCookie(["sb-abc-auth-token"])).toBe(true);
    expect(hasAuthSessionCookie(["sb-abc-auth-token.0"])).toBe(true);
    expect(hasAuthSessionCookie(["sb-abc-auth-token-code-verifier"])).toBe(false);
    expect(hasAuthSessionCookie(["other"])).toBe(false);
  });
});

describe("ink and gold error pages", () => {
  it("keeps the retired palette and em dashes out of the owned files", () => {
    for (const rel of OWNED) {
      const source = read(rel);
      for (const banned of RETIRED) {
        expect(source, rel).not.toContain(banned);
      }
    }
  });

  it("keeps the crash page on the token channels and the existing Sentry call", () => {
    const crash = read("app/global-error.tsx");
    const tokens = read("lib/brand/tokens.css");
    expect(crash).not.toContain("next/error");
    expect(crash).not.toMatch(/["'`]brand-app/);
    expect(crash).toContain("Sentry.captureException(error)");
    expect(crash).toContain("NEXT_PUBLIC_SENTRY_DSN");
    expect(crash).toContain("inkGoldHex.canvas");
    expect(crash).toContain("inkGoldHex.ink");
    expect(crash).toContain("inkGoldHex.navy");
    expect(crash).toContain("inkGoldHex.cream");
    expect(crash).toContain("inkGoldHex.gold");
    expect(inkGoldHex.canvas).toBe("#f6f5f2");
    expect(inkGoldHex.navy).toBe("#1b2a4a");
    expect(inkGoldHex.cream).toBe("#fbf7ee");
    expect(tokens).toContain("--ts-ink-muted-on-paper: #46526a");
    expect(crash).toContain("#46526a");
    expect(tokens).toContain("--ts-radius: 8px");
    expect(crash).toContain("borderRadius: 8");
    expect(contrast(inkGoldHex.cream, inkGoldHex.navy)).toBeGreaterThan(4.5);
    expect(contrast("#46526a", inkGoldHex.canvas)).toBeGreaterThan(4.5);
    expect(contrast(inkGoldHex.ink, inkGoldHex.canvas)).toBeGreaterThan(4.5);
  });

  it("does not render error.message from the recovery or crash pages", () => {
    for (const rel of ["components/status/error-recovery.tsx", "app/global-error.tsx", "app/error.tsx", "app/(dashboard)/error.tsx"]) {
      const source = read(rel);
      expect(source, rel).not.toContain("error.message");
      expect(source, rel).not.toContain("error.stack");
      expect(source, rel).not.toContain("error.digest");
    }
    expect(read("components/status/error-recovery.tsx")).toContain("console.error(error)");
  });

  it("points a signed-out miss home and a signed-in miss to the dashboard", async () => {
    cookieNames.current = [];
    render(await NotFound());
    expect(screen.getByRole("heading", { name: "Page not found" })).toBeInTheDocument();
    expect(screen.getByText("The page you asked for is not here.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back home" })).toHaveAttribute("href", "/");
    expect(screen.getByText("taylslate")).toBeInTheDocument();
    cleanup();

    cookieNames.current = ["sb-project-auth-token"];
    render(await NotFound());
    expect(screen.getByRole("link", { name: "Back to dashboard" })).toHaveAttribute("href", "/dashboard");
  });

  it("renders deal and campaign misses with a link back to the list", () => {
    render(<DealNotFound />);
    expect(screen.getByRole("heading", { name: "Page not found" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to deals" })).toHaveAttribute("href", "/deals");
    cleanup();

    render(<CampaignNotFound />);
    expect(screen.getByRole("link", { name: "Back to campaigns" })).toHaveAttribute("href", "/campaigns");
  });

  it("offers try again and a dashboard link without the thrown message", () => {
    const error = new Error(SECRET);
    const reset = vi.fn();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});

    render(<RouteError error={error} reset={reset} />);
    expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeInTheDocument();
    expect(screen.getByText("This page did not load.")).toBeInTheDocument();
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
    expect(screen.getByText("taylslate")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledOnce();
    expect(screen.getByRole("link", { name: "Back to dashboard" })).toHaveAttribute("href", "/dashboard");
    expect(consoleError).toHaveBeenCalledWith(error);
    cleanup();

    render(<DashboardError error={error} reset={reset} />);
    expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeInTheDocument();
    expect(screen.queryByText("taylslate")).not.toBeInTheDocument();
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  it("renders the root crash page without the thrown message and reports it when a DSN is set", () => {
    const error = new Error(SECRET);
    const reset = vi.fn();
    vi.stubEnv("NEXT_PUBLIC_SENTRY_DSN", "https://example.ingest.sentry.io/1");

    render(<GlobalError error={error} reset={reset} />);
    expect(screen.getByRole("heading", { name: "Something went wrong" })).toBeInTheDocument();
    expect(screen.getByText("This page did not load.")).toBeInTheDocument();
    expect(screen.queryByText(SECRET)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "taylslate" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Back to dashboard" })).toHaveAttribute("href", "/dashboard");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(reset).toHaveBeenCalledOnce();
    expect(captureException).toHaveBeenCalledWith(error);
  });

  it("replaces the bare deal heading and leaves the campaign notFound call in place", () => {
    const legacy = read("app/(dashboard)/deals/[id]/legacy-client.tsx");
    expect(legacy).toContain('error !== "Failed to load deal"');
    expect(legacy).toContain('label="Back to deals"');
    expect(legacy).not.toContain('{error || "Deal not found"}');
    expect(read("app/(dashboard)/campaigns/[id]/page.tsx")).toContain("notFound()");
    expect(read("app/(dashboard)/deals/[id]/page.tsx")).toContain("notFound()");
  });
});
