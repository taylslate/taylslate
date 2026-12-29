import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

// proxy() builds a Supabase server client and calls getUser() to decide whether
// a request is authenticated. We stub createServerClient so we can drive the
// user state and assert the public-route allowlist independently of real auth.
const { getUser } = vi.hoisted(() => ({ getUser: vi.fn() }));

vi.mock("@supabase/ssr", () => ({
  createServerClient: vi.fn(() => ({ auth: { getUser } })),
}));

import { proxy } from "./proxy";

const run = (path: string) =>
  proxy(new NextRequest(`https://www.taylslate.com${path}`));
const redirectedToLogin = (res: Response) =>
  (res.headers.get("location") ?? "").includes("/login");

beforeEach(() => {
  // Signed out — the state under which the allowlist actually matters.
  getUser.mockResolvedValue({ data: { user: null } });
});

describe("proxy public-route allowlist (signed out)", () => {
  for (const path of [
    "/signup",
    "/login",
    "/login/show",
    "/callback",
    "/forgot-password",
    "/reset-password",
    "/",
    "/for-shows",
    "/memberships",
    "/terms",
    "/privacy",
    "/pricing",
    "/manifest.webmanifest",
    "/sitemap.xml",
    "/robots.txt",
    "/opengraph-image",
    "/opengraph-image.png",
    "/.well-known/oauth-protected-resource",
    "/.well-known/oauth-protected-resource/api/v1/mcp",
    "/.well-known/oauth-authorization-server",
  ]) {
    it(`allows ${path} without bouncing to /login`, async () => {
      const res = await run(path);
      expect(redirectedToLogin(res)).toBe(false);
    });
  }

  it("lets unknown marketing-adjacent paths fall through to the 404", async () => {
    for (const path of [
      "/memberships/extra",
      "/memberships-extra",
      "/terms/extra",
      "/privacy/x",
      "/terms-anything",
      "/.well-known/other",
      "/this-page-does-not-exist",
    ]) {
      const res = await run(path);
      expect(redirectedToLogin(res)).toBe(false);
    }
  });

  it("permanently redirects /pricing to the homepage pricing section", async () => {
    const res = await run("/pricing");
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("https://www.taylslate.com/#pricing");
  });

  it("bounces /oauth/consent to /login", async () => {
    const consent = await run("/oauth/consent/44444444-4444-4444-8444-444444444444");
    expect(redirectedToLogin(consent)).toBe(true);
    expect(consent.headers.get("location")).toContain(
      "next=%2Foauth%2Fconsent%2F44444444-4444-4444-8444-444444444444"
    );
  });

  it("still bounces a protected route to /login when signed out", async () => {
    const res = await run("/dashboard");
    expect(redirectedToLogin(res)).toBe(true);
    expect(res.headers.get("location")).toContain("next=%2Fdashboard");
  });

  it("bounces /admin to /login when signed out", async () => {
    const res = await run("/admin");
    expect(redirectedToLogin(res)).toBe(true);
    expect(res.headers.get("location")).toContain("next=%2Fadmin");
  });

  it("bounces the shows catalog to /login when signed out", async () => {
    const res = await run("/shows");
    expect(redirectedToLogin(res)).toBe(true);
    expect(res.headers.get("location")).toContain("next=%2Fshows");
  });

  it("bounces other signed-in app routes to /login when signed out", async () => {
    for (const path of [
      "/campaigns",
      "/campaigns/new",
      "/deals",
      "/settings",
      "/settings/billing",
      "/onboarding",
      "/crm",
      "/invoices",
      "/statements",
    ]) {
      const res = await run(path);
      expect(redirectedToLogin(res)).toBe(true);
      expect(res.headers.get("location")).toContain(
        `next=${encodeURIComponent(path)}`,
      );
    }
  });

  it("leaves /api routes to their own handlers when signed out", async () => {
    const res = await run("/api/campaigns");
    expect(redirectedToLogin(res)).toBe(false);
  });
});

describe("proxy passes authenticated users through to protected routes", () => {
  it("lets a signed-in user reach /dashboard", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    const res = await run("/dashboard");
    expect(redirectedToLogin(res)).toBe(false);
  });

  it("lets a signed-in user reach /admin so the page can apply the admin gate", async () => {
    getUser.mockResolvedValue({ data: { user: { id: "u1" } } });
    const res = await run("/admin");
    expect(redirectedToLogin(res)).toBe(false);
  });
});
