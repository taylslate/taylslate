// POST /api/webhooks/resend
//
// Resend inbound mail for reply.taylslate.com. Fail-closed until
// RELAY_INBOUND_ENABLED is the string "true". The signature is checked
// against the raw body before any database or send work.

import { NextRequest, NextResponse } from "next/server";
import { handleVerifiedInbound, verifyResendWebhookSignature } from "@/lib/relay/inbound";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  if (process.env.RELAY_INBOUND_ENABLED !== "true") {
    return NextResponse.json({ error: "Relay inbound disabled" }, { status: 503 });
  }

  const rawBody = await request.text();
  const svixId = request.headers.get("svix-id");
  const verified = verifyResendWebhookSignature({
    rawBody,
    svixId,
    svixTimestamp: request.headers.get("svix-timestamp"),
    svixSignature: request.headers.get("svix-signature"),
    secret: process.env.RESEND_WEBHOOK_SECRET,
  });
  if (!verified) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  try {
    const status = await handleVerifiedInbound(rawBody, svixId ?? "");
    if (status === 503) {
      return NextResponse.json({ error: "Relay inbound disabled" }, { status: 503 });
    }
    if (status === 400) {
      return NextResponse.json({ error: "Invalid payload" }, { status: 400 });
    }
    if (status !== 200) {
      return NextResponse.json({ error: "Relay inbound failed" }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ error: "Relay inbound failed" }, { status: 500 });
  }
}
