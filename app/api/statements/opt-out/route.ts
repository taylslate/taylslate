// POST /api/statements/opt-out
// The signed-in user sets or clears their own statement email opt-out.
// Idempotent. There is no public token.

import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/data/queries";
import { enforceStatementOptOut } from "@/lib/security/rate-limit";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const limited = await enforceStatementOptOut(user.id);
  if (limited) return limited;

  let stop = true;
  try {
    const body = await request.json();
    if (body && typeof body === "object" && "stop" in body) {
      stop = (body as { stop?: unknown }).stop !== false;
    }
  } catch {
    stop = true;
  }

  const { error } = await supabaseAdmin
    .from("profiles")
    .update({ brand_statement_opt_out_at: stop ? new Date().toISOString() : null })
    .eq("id", user.id);
  if (error) {
    console.error("[statements/opt-out] update failed", error.code ?? "unknown");
    return NextResponse.json({ error: "Could not update email settings." }, { status: 500 });
  }
  return NextResponse.json({ emailsStopped: stop });
}
