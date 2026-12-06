// GET /api/cron/youtube-library-refresh
// Vercel Cron, daily. While the bulk pull is off, this route still
// re-verifies OAuth grants, clears Authorized stats 7 days after
// revocation, and runs the 30-day public-library sweep. Live discovery
// can store channel rows while YOUTUBE_BULK_DISCOVERY is off.
//
// Auth: Vercel Cron sends `Authorization: Bearer <CRON_SECRET>`.
// A missing secret, or a request without that bearer token, is 401.
// A missing youtube_channels table is a no-op until migration 074
// is applied. The API key is never logged.

import { NextRequest, NextResponse } from "next/server";
import { isCronAuthorized } from "@/lib/security/cron-auth";
import { redactSecretParams } from "@/lib/discovery/redact-secrets";
import { runYoutubeLibraryRefresh } from "@/lib/youtube-library/refresh";

// Hobby plan with Fluid Compute stops the function at 300 seconds. Do not raise it.
export const maxDuration = 300;

function authorized(req: NextRequest): boolean {
  return isCronAuthorized(req);
}

function safeError(err: unknown): string {
  const message = err instanceof Error ? err.message : "refresh failed";
  return redactSecretParams(message)
    .replace(/Key \(([^)]+)\)=\((?:[^)\\]|\\.)*\)/g, "Key ($1)=([redacted])")
    .replace(/\bUC[A-Za-z0-9_-]{22}\b/g, "[redacted]")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "[redacted]")
    .slice(0, 300);
}

export async function GET(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  try {
    const result = await runYoutubeLibraryRefresh();
    return NextResponse.json(result);
  } catch (err) {
    const message = safeError(err);
    console.error("[youtube-library] refresh failed", message);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
