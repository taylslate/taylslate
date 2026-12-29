import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

// Signed-in app surfaces. A signed-out request to one of these still goes to
// /login. Unknown paths are not listed here, so Next.js can render the 404.
const PROTECTED_PREFIXES = [
  "/dashboard",
  "/campaigns",
  "/deals",
  "/invoices",
  "/settings",
  "/shows",
  "/statements",
  "/crm",
  "/admin",
  "/assistant",
  "/imports",
  "/onboarding",
  "/oauth",
] as const;

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export async function proxy(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { pathname } = request.nextUrl;

  // Public routes
  // /callback                    — Supabase auth completion (verifyOtp /
  //                                exchangeCodeForSession). Must be reachable
  //                                while signed out — it's how a magic-link /
  //                                OTP user establishes a session in the first
  //                                place. It only sets a session on a valid
  //                                token; otherwise it redirects to /login.
  // /login/show                  — redirects to /login (one code sign-in)
  // /forgot-password             — request a password reset (signed out)
  // /reset-password              — set a new password after a recovery link;
  //                                must be reachable so it can render its own
  //                                "link expired" state instead of bouncing to
  //                                /login when no recovery session exists.
  // /outreach/[token]            — Wave 11 public pitch page (token-gated)
  // /auth/magic                  — magic link landing/error states
  // /for-shows                   — public shows marketing page
  // /memberships                 — public membership services page (exact path)
  // /terms                       public terms of service draft (exact path)
  // /privacy                     public privacy policy draft (exact path)
  // /pricing                     permanent redirect to /#pricing
  // /manifest.webmanifest        web app manifest
  // /sitemap.xml, /robots.txt, /opengraph-image, /opengraph-image.png: public crawler files
  // /api/webhooks/docusign       — Wave 12 DocuSign Connect webhook (HMAC-verified)
  // /api/cron/*                  — Vercel Cron jobs (CRON_SECRET-verified)
  // /api/v1                      public API. Handlers authenticate Bearer keys.
  // All /api/* are listed; per-route handlers enforce their own auth.
  const isPublicRoute =
    pathname === "/" ||
    pathname === "/for-shows" ||
    pathname === "/memberships" ||
    pathname === "/terms" ||
    pathname === "/privacy" ||
    pathname === "/pricing" ||
    pathname === "/login" ||
    pathname === "/login/show" ||
    pathname === "/signup" ||
    pathname === "/signup/show" ||
    // OAuth protected-resource metadata. Signed-out clients must read it.
    pathname === "/.well-known/oauth-protected-resource" ||
    // Suffix form: /.well-known/oauth-protected-resource/api/v1/mcp
    pathname.startsWith("/.well-known/oauth-protected-resource/") ||
    // OAuth authorization-server metadata. Signed-out clients must read it.
    pathname === "/.well-known/oauth-authorization-server" ||
    pathname === "/callback" ||
    pathname === "/forgot-password" ||
    pathname === "/reset-password" ||
    pathname === "/api/v1" || pathname.startsWith("/api/v1/") ||
    pathname.startsWith("/api/") ||
    pathname.startsWith("/outreach/") ||
    pathname.startsWith("/auth/magic") ||
    pathname === "/sitemap.xml" ||
    pathname === "/robots.txt" ||
    pathname === "/opengraph-image" ||
    pathname === "/opengraph-image.png" ||
    pathname === "/manifest.webmanifest";

  if (pathname === "/pricing") {
    return NextResponse.redirect(new URL("/#pricing", request.url), 308);
  }

  if (isPublicRoute) return supabaseResponse;

  // Known app routes stay behind login. Anything else falls through so the
  // branded 404 can render for a signed-out visitor.
  if (!user && isProtectedPath(pathname)) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", pathname);
    return NextResponse.redirect(loginUrl);
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
