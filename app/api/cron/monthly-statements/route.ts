// GET /api/cron/monthly-statements
// 13:00 UTC on days 1 to 3. Sends the previous UTC month's statement
// email once per buyer. The ledger makes the extra days safe.

import { NextRequest, NextResponse } from "next/server";
import { getAuthEmail } from "@/lib/auth/auth-email";
import { sendEmail } from "@/lib/email/send";
import { renderMonthlyStatementEmail } from "@/lib/email/templates/monthly-statement";
import { isCronAuthorized } from "@/lib/security/cron-auth";
import {
  buildMonthlyStatement,
  previousUtcMonth,
  statementRecipientIds,
} from "@/lib/statements/monthly";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const runtime = "nodejs";

async function claim(profileId: string, period: string): Promise<"go" | "skip"> {
  const retry = await supabaseAdmin
    .from("brand_statement_sends")
    .update({ result: "claimed", sent_at: null })
    .eq("profile_id", profileId)
    .eq("period", period)
    .eq("result", "failed")
    .select("id");
  if (retry.error) {
    console.error("[monthly-statements] claim retry failed", retry.error.code ?? "unknown");
    return "skip";
  }
  if ((retry.data ?? []).length > 0) return "go";

  const inserted = await supabaseAdmin
    .from("brand_statement_sends")
    .insert({ profile_id: profileId, period, result: "claimed" })
    .select("id");
  if (inserted.error?.code === "23505") return "skip";
  if (inserted.error) {
    console.error("[monthly-statements] claim insert failed", inserted.error.code ?? "unknown");
    return "skip";
  }
  return "go";
}

async function mark(profileId: string, period: string, result: "sent" | "failed"): Promise<void> {
  const { error } = await supabaseAdmin
    .from("brand_statement_sends")
    .update({
      result,
      sent_at: result === "sent" ? new Date().toISOString() : null,
    })
    .eq("profile_id", profileId)
    .eq("period", period)
    .eq("result", "claimed");
  if (error) {
    console.error("[monthly-statements] ledger update failed", error.code ?? "unknown");
  }
}

export async function GET(request: NextRequest) {
  if (!isCronAuthorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const month = previousUtcMonth();
  let sent = 0;
  let skipped = 0;
  let failed = 0;
  try {
    const recipients = await statementRecipientIds(month);
    for (const profileId of recipients) {
      let statement;
      try {
        statement = await buildMonthlyStatement({ userId: profileId, month });
      } catch {
        failed += 1;
        continue;
      }
      if (statement.emailsStopped || statement.readCount === 0) {
        skipped += 1;
        continue;
      }
      const claimed = await claim(profileId, month);
      if (claimed === "skip") {
        skipped += 1;
        continue;
      }
      const to = await getAuthEmail(profileId);
      if (!to) {
        await mark(profileId, month, "failed");
        failed += 1;
        continue;
      }
      const email = renderMonthlyStatementEmail(statement);
      const delivery = await sendEmail({
        to,
        subject: email.subject,
        html: email.html,
        text: email.text,
        recipientProfileId: profileId,
      });
      if (!delivery.ok) {
        await mark(profileId, month, "failed");
        failed += 1;
        continue;
      }
      await mark(profileId, month, "sent");
      sent += 1;
    }
  } catch {
    return NextResponse.json({ error: "Statement email run failed." }, { status: 500 });
  }

  return NextResponse.json({ month, sent, skipped, failed });
}
