// Public one-click unsubscribe is not available.
// A token would need its own signing secret, and this job cannot add a
// Vercel env var. Forged, expired, and otherwise presented tokens are rejected.
// The signed-in statement page is the opt-out.

import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";

const REJECTED = "This unsubscribe link cannot be used. Sign in and stop these emails on your statement page.";

export function unsubscribeDecision(token: string | null, now = Date.now()): "missing" | "forged" | "expired" | "rejected" {
  if (!token) return "missing";
  const parts = token.split(".");
  if (parts.length !== 3) return "forged";
  const [payload, , signature] = parts;
  if (!payload || !signature || signature.length < 8) return "forged";
  let body: { exp?: unknown };
  try {
    body = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { exp?: unknown };
  } catch {
    return "forged";
  }
  if (typeof body.exp !== "number" || body.exp * 1000 <= now) return "expired";
  return "rejected";
}

export async function GET(request: NextRequest) {
  const token = new URL(request.url).searchParams.get("token");
  unsubscribeDecision(token);
  return NextResponse.json({ error: REJECTED }, { status: 400 });
}

export async function POST(request: NextRequest) {
  let token: string | null = null;
  try {
    const body = await request.json();
    token = body && typeof body === "object" && typeof (body as { token?: unknown }).token === "string"
      ? (body as { token: string }).token
      : null;
  } catch {
    token = null;
  }
  unsubscribeDecision(token);
  return NextResponse.json({ error: REJECTED }, { status: 400 });
}
