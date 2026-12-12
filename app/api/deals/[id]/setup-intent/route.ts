// POST /api/deals/[id]/setup-intent
// Brand-only recovery/confirm path for the deal card-on-file SetupIntent.
//
// The AUTHORITATIVE creation path is the DocuSign Connect webhook, which
// provisions a SetupIntent server-side the moment the brand signs
// (lib/docusign webhook → provisionBrandSetupIntent). That is best-effort: if
// Stripe was unreachable at signature time, the stored client secret
// stays null and the brand UI would otherwise dead-end. This route lets the
// brand UI (re)obtain a client secret without a second signature:
//
//   - reuse the existing SetupIntent when it's still open
//     (requires_payment_method / requires_confirmation / requires_action /
//     processing), keeping the service-only secret in sync;
//   - backfill payment_method_id if the SetupIntent already succeeded but the
//     webhook lagged;
//   - otherwise create a fresh SetupIntent (metadata { profile_id, deal_id },
//     usage=off_session) via the shared createSetupIntentForBrand helper.
//
// A card capture NEVER charges and NEVER creates a subscription. Gate: the
// brand must have signed the IO (unsigned IO cannot create a SetupIntent).

import { NextRequest, NextResponse } from "next/server";
import {
  getAuthenticatedUser,
  getBrandProfileByUserId,
  getWave12DealById,
} from "@/lib/data/queries";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe/server";
import { createBankSetupIntentForBrand, createSetupIntentForBrand } from "@/lib/stripe/setup-intent";
import { logEvent } from "@/lib/data/events";
import { getDealSetupSecret, saveDealSetupSecret } from "@/lib/deals/payment-secrets";
import { rejectSwitchedViewMoneyAction } from "@/lib/admin/view-guard";
import { isMissingAchColumn, stripeHostedVerificationUrl } from "@/lib/payments/ach-schema";
import { enforceDealBankSetup } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

// SetupIntent statuses where the SAME intent can still be confirmed by the
// brand — reuse it rather than minting a duplicate.
const REUSABLE_STATUSES = new Set([
  "requires_payment_method",
  "requires_confirmation",
  "requires_action",
  "processing",
]);

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const blocked = await rejectSwitchedViewMoneyAction(request);
  if (blocked) return blocked;

  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const deal = await getWave12DealById(id);
  if (!deal) return NextResponse.json({ error: "Deal not found" }, { status: 404 });

  const brandProfile = await getBrandProfileByUserId(user.id);
  if (!brandProfile || brandProfile.id !== deal.brand_profile_id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Eligibility — the IO must be signed by the brand before a card is collected.
  if (!deal.brand_signed_at) {
    return NextResponse.json(
      { error: "The IO must be signed before adding a card on file." },
      { status: 409 }
    );
  }

  // Already have a confirmed card on this deal — nothing to do.
  if (deal.payment_method_id) {
    return NextResponse.json({
      status: "already_saved",
      payment_method_id: deal.payment_method_id,
    });
  }

  const method = await readSetupMethod(request);
  if (method === "invalid") {
    return NextResponse.json({ error: "Invalid payment method." }, { status: 400 });
  }
  if (method === "us_bank_account") {
    return startBankSetup(user.id, deal, brandProfile);
  }

  // ---- Reuse an existing SetupIntent when possible ----
  if (deal.setup_intent_id) {
    try {
      const existing = await stripe.setupIntents.retrieve(deal.setup_intent_id);
      // Strict ownership guard — only reuse/backfill a SetupIntent that Stripe
      // confirms belongs to THIS deal. A drifted deals.setup_intent_id (e.g. a
      // stale same-mode id from another deal on the same profile) must never
      // bind that card here; fall through and mint a fresh, correctly-tagged
      // SetupIntent instead. Money path — trust Stripe metadata, not our column.
      if (existing.metadata?.deal_id !== deal.id) {
        console.warn(
          `[deals/setup-intent] setup_intent ${existing.id} metadata.deal_id=${existing.metadata?.deal_id ?? "null"} != deal ${deal.id} — ignoring stored id, creating fresh`
        );
      } else if (existing.status === "succeeded") {
        const pmId =
          typeof existing.payment_method === "string"
            ? existing.payment_method
            : existing.payment_method?.id ?? null;
        if (pmId) {
          // Webhook lagged — backfill so the deal reflects the saved card.
          await supabaseAdmin
            .from("deals")
            .update({ payment_method_id: pmId })
            .eq("id", deal.id);
        }
        return NextResponse.json({ status: "already_saved", payment_method_id: pmId });
      } else if (existing.client_secret && REUSABLE_STATUSES.has(existing.status)) {
        const stored = await getDealSetupSecret(deal.id);
        if (stored !== existing.client_secret) {
          await saveDealSetupSecret(deal.id, existing.client_secret);
        }
        return NextResponse.json({
          status: "reused",
          client_secret: existing.client_secret,
          setup_intent_id: existing.id,
        });
      }
      // canceled / other terminal state → fall through and create a fresh one.
    } catch (err) {
      // Stale id or test/live mode mismatch — don't fail the brand; create anew.
      console.warn(
        `[deals/setup-intent] retrieve ${deal.setup_intent_id} failed, creating fresh:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  // ---- Create a fresh SetupIntent ----
  const { data: profile, error: profErr } = await supabaseAdmin
    .from("profiles")
    .select("id,email,full_name,company_name,stripe_customer_id")
    .eq("id", user.id)
    .single<{
      id: string;
      email: string;
      full_name: string | null;
      company_name: string | null;
      stripe_customer_id: string | null;
    }>();
  if (profErr || !profile) {
    return NextResponse.json({ error: "Profile not found" }, { status: 500 });
  }

  try {
    const result = await createSetupIntentForBrand({
      profile: {
        id: profile.id,
        email: profile.email,
        full_name: profile.full_name,
        company_name: profile.company_name ?? brandProfile.brand_identity ?? null,
        stripe_customer_id: profile.stripe_customer_id,
      },
      dealId: deal.id,
    });
    const { error: updErr } = await supabaseAdmin
      .from("deals")
      .update({
        setup_intent_id: result.setupIntentId,
      })
      .eq("id", deal.id);
    if (updErr) {
      console.error("[deals/setup-intent]", typeof updErr.message === "string" ? updErr.message : "Unknown error");
      return NextResponse.json({ error: "Could not save card setup." }, { status: 500 });
    }
    // A failed secret save must not fail the response. The body already
    // returns client_secret, and a later reuse reads it from Stripe.
    await saveDealSetupSecret(deal.id, result.clientSecret);
    await logEvent({
      eventType: "deal.setup_intent_created",
      entityType: "deal",
      entityId: deal.id,
      actorId: user.id,
      payload: {
        setup_intent_id: result.setupIntentId,
        stripe_customer_id: result.stripeCustomerId,
        profile_id: profile.id,
        source: "brand_recovery",
      },
    });
    return NextResponse.json({
      status: "created",
      client_secret: result.clientSecret,
      setup_intent_id: result.setupIntentId,
    });
  } catch (err) {
    console.error("[deals/setup-intent] create failed:", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Could not start card setup." }, { status: 502 });
  }
}

async function readSetupMethod(
  request: NextRequest
): Promise<"card" | "us_bank_account" | "invalid"> {
  let raw = "";
  try {
    raw = await request.text();
  } catch {
    return "invalid";
  }
  if (!raw.trim()) return "card";
  try {
    const body = JSON.parse(raw) as { method?: unknown };
    if (body == null || typeof body !== "object" || Array.isArray(body)) return "invalid";
    if (!("method" in body) || body.method === "card") return "card";
    if (body.method === "us_bank_account") return "us_bank_account";
    return "invalid";
  } catch {
    return "invalid";
  }
}

function bankLog(code: string): void {
  console.error("[deals/setup-intent]", code);
}

async function startBankSetup(
  userId: string,
  deal: { id: string; brand_profile_id: string },
  brandProfile: { brand_identity?: string | null }
): Promise<NextResponse> {
  const probe = await supabaseAdmin
    .from("deals")
    .select("bank_setup_intent_id")
    .eq("id", deal.id)
    .maybeSingle<{ bank_setup_intent_id: string | null }>();
  if (probe.error || isMissingAchColumn(probe.error)) {
    if (probe.error && !isMissingAchColumn(probe.error)) bankLog("bank_schema");
    return NextResponse.json({ error: "Bank transfer isn't available yet." }, { status: 409 });
  }

  const limited = await enforceDealBankSetup(userId);
  if (limited) return limited;

  const storedId = probe.data?.bank_setup_intent_id ?? null;
  if (storedId) {
    try {
      const existing = await stripe.setupIntents.retrieve(storedId);
      const owned =
        existing.metadata?.deal_id === deal.id &&
        existing.metadata?.payment_method_kind === "us_bank_account";
      if (!owned) {
        bankLog("bank_setup_deal_mismatch");
      } else if (existing.status === "succeeded") {
        const pmId =
          typeof existing.payment_method === "string"
            ? existing.payment_method
            : existing.payment_method?.id ?? null;
        if (pmId) await backfillBankDeal(deal.id, pmId, existing.mandate);
        return NextResponse.json({ status: "already_saved", payment_method_id: pmId });
      } else if (
        existing.status === "requires_action" &&
        existing.next_action?.type === "verify_with_microdeposits"
      ) {
        const hosted = stripeHostedVerificationUrl(
          existing.next_action.verify_with_microdeposits?.hosted_verification_url
        );
        return NextResponse.json({
          status: "verify_microdeposits",
          ...(hosted ? { hosted_verification_url: hosted } : {}),
        });
      } else if (existing.client_secret && REUSABLE_STATUSES.has(existing.status)) {
        return NextResponse.json({
          status: existing.status,
          client_secret: existing.client_secret,
          setup_intent_id: existing.id,
        });
      }
    } catch {
      bankLog("bank_setup_retrieve_failed");
    }
  }

  const { data: profile, error: profErr } = await supabaseAdmin
    .from("profiles")
    .select("id,email,full_name,company_name,stripe_customer_id")
    .eq("id", userId)
    .single<{
      id: string;
      email: string;
      full_name: string | null;
      company_name: string | null;
      stripe_customer_id: string | null;
    }>();
  if (profErr || !profile) {
    return NextResponse.json({ error: "Profile not found" }, { status: 500 });
  }

  try {
    const result = await createBankSetupIntentForBrand({
      profile: {
        id: profile.id,
        email: profile.email,
        full_name: profile.full_name,
        company_name: profile.company_name ?? brandProfile.brand_identity ?? null,
        stripe_customer_id: profile.stripe_customer_id,
      },
      dealId: deal.id,
    });
    const { error: updErr } = await supabaseAdmin
      .from("deals")
      .update({ bank_setup_intent_id: result.setupIntentId })
      .eq("id", deal.id);
    if (updErr) {
      bankLog("bank_setup_save_failed");
      return NextResponse.json({ error: "Could not save bank setup." }, { status: 500 });
    }
    await logEvent({
      eventType: "deal.setup_intent_created",
      entityType: "deal",
      entityId: deal.id,
      actorId: userId,
      payload: {
        setup_intent_id: result.setupIntentId,
        profile_id: profile.id,
        source: "brand_bank",
        payment_method_type: "us_bank_account",
      },
    });
    return NextResponse.json({
      status: "requires_payment_method",
      client_secret: result.clientSecret,
      setup_intent_id: result.setupIntentId,
    });
  } catch {
    bankLog("bank_setup_failed");
    return NextResponse.json({ error: "Could not start bank setup." }, { status: 502 });
  }
}

async function backfillBankDeal(
  dealId: string,
  paymentMethodId: string,
  mandate: unknown
): Promise<void> {
  const mandateId =
    typeof mandate === "string"
      ? mandate
      : mandate && typeof mandate === "object" && "id" in mandate && typeof mandate.id === "string"
        ? mandate.id
        : null;
  await supabaseAdmin
    .from("deals")
    .update({
      payment_method_id: paymentMethodId,
      payment_method_type: "us_bank_account",
      mandate_id: mandateId,
      card_on_file_at: new Date().toISOString(),
    })
    .eq("id", dealId)
    .is("payment_method_id", null);
}
