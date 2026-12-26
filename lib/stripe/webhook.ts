// Stripe webhook handler — verification + event dispatch.
//
// Stripe → POST /api/webhooks/stripe (route handler imports this lib).
// We verify the signature with stripe.webhooks.constructEvent (HMAC SHA-256
// keyed by STRIPE_WEBHOOK_SECRET), then route the typed event to a handler.
//
// CRITICAL FINANCIAL INVARIANT — the pay-as-delivers payout (Teammate 3)
// gates on `payments.settled_at`, NOT on `payments.status === 'succeeded'`.
// We set `settled_at` only on `charge.succeeded` (after Stripe has actually
// moved funds), even though `payment_intent.succeeded` fires earlier and
// flips status. This prevents a race where the brand charge succeeds in
// flight but the funds haven't arrived, and we transfer money out before
// it lands.
//
// Subscription events (`customer.subscription.updated|deleted`) update
// `profiles.subscription_status` and — when a downgrade reaches its
// period end — flip `platform_fee_percentage` back to PAYG (0.07).

import type Stripe from "stripe";
import { stripe } from "./server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logEvent } from "@/lib/data/events";
import { finalizeDowngrade } from "@/lib/billing/subscription";
import { isMissingAchColumn } from "@/lib/payments/ach-schema";
import { transferPayoutForPayment } from "@/lib/payouts/transfer";

export const HANDLED_STRIPE_EVENTS = [
  "setup_intent.succeeded",
  "setup_intent.setup_failed",
  "setup_intent.requires_action",
  "payment_method.attached",
  "payment_intent.succeeded",
  "payment_intent.processing",
  "payment_intent.payment_failed",
  "charge.succeeded",
  "charge.failed",
  "charge.dispute.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
] as const;

export type HandledStripeEvent = (typeof HANDLED_STRIPE_EVENTS)[number];

export interface VerifyAndHandleStripeEventInput {
  /** Raw request body — must be the unparsed bytes Stripe sent. */
  rawBody: string | Buffer;
  /** Value of the `stripe-signature` header on the inbound request. */
  signatureHeader: string | null | undefined;
}

export interface HandleResult {
  eventId: string;
  eventType: string;
  handled: boolean;
}

/**
 * Verifies the Stripe signature on the request and dispatches the event
 * to the matching handler. Throws on signature failure (caller should
 * return 400). Handler errors are caught and logged — we always 200 on
 * a verified event so Stripe doesn't retry against the same idempotent
 * state forever.
 */
export async function verifyAndHandleStripeEvent(
  input: VerifyAndHandleStripeEventInput
): Promise<HandleResult> {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    throw new Error("STRIPE_WEBHOOK_SECRET is not set");
  }
  if (!input.signatureHeader) {
    throw new Error("Missing stripe-signature header");
  }

  // constructEvent throws on signature mismatch — that's the caller's
  // 400 path. We don't catch it here.
  const event = stripe.webhooks.constructEvent(
    input.rawBody,
    input.signatureHeader,
    secret
  ) as Stripe.Event;

  const claim = await claimStripeEvent(event);
  if (claim === "skip") {
    return { eventId: event.id, eventType: event.type, handled: false };
  }

  let handled = false;
  let outcome: WebhookOutcome = "ignored";
  try {
    switch (event.type) {
      case "setup_intent.succeeded":
        await handleSetupIntentSucceeded(event);
        handled = true;
        break;
      case "setup_intent.setup_failed":
        await handleSetupIntentFailed(event);
        handled = true;
        break;
      case "setup_intent.requires_action":
        await handleSetupIntentRequiresAction(event);
        handled = true;
        break;
      case "payment_method.attached":
        await handlePaymentMethodAttached(event);
        handled = true;
        break;
      case "payment_intent.succeeded":
        await handlePaymentIntentSucceeded(event);
        handled = true;
        break;
      case "payment_intent.processing":
        await handlePaymentIntentProcessing(event);
        handled = true;
        break;
      case "payment_intent.payment_failed":
        await handlePaymentIntentFailed(event);
        handled = true;
        break;
      case "charge.succeeded":
        await handleChargeSucceeded(event);
        handled = true;
        break;
      case "charge.failed":
        await handleChargeFailed(event);
        handled = true;
        break;
      case "charge.dispute.created":
        await handleChargeDispute(event);
        handled = true;
        break;
      case "customer.subscription.updated":
      case "customer.subscription.deleted":
        await handleSubscriptionEvent(event);
        handled = true;
        break;
      default:
        // Unhandled but verified — return success so Stripe stops retrying.
        handled = false;
    }
    outcome = handled ? "handled" : "ignored";
  } catch (err) {
    outcome = "error";
    console.error(
      "[stripe.webhook] handler error:",
      err instanceof Error ? err.message : err,
      "type=",
      event.type,
      "id=",
      event.id
    );
  }

  await finishStripeEvent(event.id, outcome);
  return { eventId: event.id, eventType: event.type, handled };
}

type WebhookOutcome = "handled" | "ignored" | "error";

async function claimStripeEvent(event: Stripe.Event): Promise<"run" | "skip"> {
  try {
    const query = supabaseAdmin.from("stripe_webhook_events") as unknown as {
      insert?: (row: unknown) => Promise<{ error: { code?: string } | null }>;
    };
    if (typeof query.insert !== "function") return "run";
    const { error } = await query.insert({
      event_id: event.id,
      event_type: event.type,
    });
    if (!error) return "run";
    if (error.code === "23505") {
      const existing = await supabaseAdmin
        .from("stripe_webhook_events")
        .select("outcome")
        .eq("event_id", event.id)
        .maybeSingle<{ outcome: string }>();
      if (existing.error || !existing.data) return "run";
      if (existing.data.outcome === "handled" || existing.data.outcome === "ignored") {
        return "skip";
      }
      return "run";
    }
    if (isMissingAchColumn(error)) return "run";
    return "run";
  } catch {
    return "run";
  }
}

async function finishStripeEvent(eventId: string, outcome: WebhookOutcome): Promise<void> {
  try {
    const query = supabaseAdmin.from("stripe_webhook_events") as unknown as {
      update?: (row: unknown) => { eq: (column: string, value: string) => Promise<unknown> };
    };
    if (typeof query.update !== "function") return;
    await query.update({ outcome }).eq("event_id", eventId);
  } catch {
    // The handler already ran. A ledger write must not change the ack.
  }
}

// ---- Handlers ----

async function handleSetupIntentSucceeded(event: Stripe.Event): Promise<void> {
  const setupIntent = event.data.object as Stripe.SetupIntent;
  if (setupIntent.metadata?.payment_method_kind === "us_bank_account") {
    await handleBankSetupIntentSucceeded(setupIntent);
    return;
  }
  // The deal is wired in via metadata stamped at SetupIntent creation by
  // createSetupIntentForBrand. Without it we can't resolve a deal record.
  const dealId = setupIntent.metadata?.deal_id ?? null;
  if (!dealId) {
    console.warn(
      `[stripe.webhook] setup_intent.succeeded ${setupIntent.id} has no metadata.deal_id — ignoring`
    );
    return;
  }
  const paymentMethodId =
    typeof setupIntent.payment_method === "string"
      ? setupIntent.payment_method
      : setupIntent.payment_method?.id ?? null;
  if (!paymentMethodId) {
    console.warn(
      `[stripe.webhook] setup_intent.succeeded ${setupIntent.id} has no payment_method — ignoring`
    );
    return;
  }

  const current = await readDealForCardAttach(dealId);
  if (
    current?.payment_method_type === "us_bank_account" ||
    (current?.payment_method_id != null && current.payment_method_id !== paymentMethodId)
  ) {
    await logEvent({
      eventType: "deal.payment_method_conflict",
      entityType: "deal",
      entityId: dealId,
      payload: { deal_id: dealId },
    });
    return;
  }

  const patch = {
    payment_method_id: paymentMethodId,
    card_on_file_at: new Date().toISOString(),
  };
  const update = supabaseAdmin.from("deals").update(patch).eq("id", dealId);
  const guarded =
    current?.payment_method_id === paymentMethodId
      ? update.eq("payment_method_id", paymentMethodId)
      : update.is("payment_method_id", null);
  const { error } = await guarded;
  if (error) {
    console.warn(
      `[stripe.webhook] failed to persist payment_method_id on deal ${dealId}: ${error.message}`
    );
    return;
  }

  await logEvent({
    eventType: "deal.payment_method_attached",
    entityType: "deal",
    entityId: dealId,
    payload: {
      setup_intent_id: setupIntent.id,
      payment_method_id: paymentMethodId,
      deal_id: dealId,
    },
  });
}

/**
 * `setup_intent.setup_failed` — the brand's card-on-file attempt failed
 * (declined, authentication abandoned, etc.). We do NOT flip the deal out of
 * `brand_signed`; the deal is still legitimately signed and the brand can
 * retry via the deal page. We persist the failure against the deal as a
 * domain event (keyed to deal_id from the SetupIntent metadata) so the signal
 * isn't lost and support/ops can see why a card never landed.
 */
async function handleSetupIntentFailed(event: Stripe.Event): Promise<void> {
  const setupIntent = event.data.object as Stripe.SetupIntent;
  const dealId = setupIntent.metadata?.deal_id ?? null;
  if (!dealId) {
    console.warn(
      `[stripe.webhook] setup_intent.setup_failed ${setupIntent.id} has no metadata.deal_id — ignoring`
    );
    return;
  }
  await logEvent({
    eventType: "deal.setup_intent_failed",
    entityType: "deal",
    entityId: dealId,
    payload: {
      setup_intent_id: setupIntent.id,
      deal_id: dealId,
      error_code: setupIntent.last_setup_error?.code ?? null,
      error_message: setupIntent.last_setup_error?.message ?? null,
    },
  });
}

/**
 * `payment_method.attached` — a PaymentMethod was attached to a Customer.
 * The authoritative deal-level attach is handled by `setup_intent.succeeded`
 * (which carries `metadata.deal_id`); this event has no deal context, so we
 * record it as a customer-level audit signal against the owning profile and
 * never lose the fact that a card landed. No-op when the customer is unknown.
 */
async function handlePaymentMethodAttached(event: Stripe.Event): Promise<void> {
  const pm = event.data.object as Stripe.PaymentMethod;
  const customerId =
    typeof pm.customer === "string" ? pm.customer : pm.customer?.id ?? null;
  if (!customerId) {
    console.warn(`[stripe.webhook] payment_method.attached ${pm.id} has no customer`);
    return;
  }
  const { data: profile, error } = await supabaseAdmin
    .from("profiles")
    .select("id")
    .eq("stripe_customer_id", customerId)
    .single<{ id: string }>();
  if (error || !profile) {
    // Unknown customer (test PM, or a customer created outside our profiles) —
    // acknowledge without writing. setup_intent.succeeded remains the
    // authoritative path for deal card-on-file.
    console.warn(
      `[stripe.webhook] payment_method.attached for unknown customer ${customerId}: ${error?.message ?? "no profile"}`
    );
    return;
  }
  await logEvent({
    eventType: "payment_method.attached",
    entityType: "profile",
    entityId: profile.id,
    payload: {
      stripe_customer_id: customerId,
      payment_method_id: pm.id,
    },
  });
}

async function handlePaymentIntentSucceeded(event: Stripe.Event): Promise<void> {
  const pi = event.data.object as Stripe.PaymentIntent;
  const row = await readPaymentForWebhook(pi.id);
  if (row?.payment_method_type === "us_bank_account") {
    await markBankIntentSucceeded(row);
    return;
  }
  // Flip the payments row to `succeeded`. Settlement (and therefore
  // payout eligibility) waits for charge.succeeded.
  const { data, error } = await supabaseAdmin
    .from("payments")
    .update({ status: "succeeded" })
    .eq("stripe_payment_intent_id", pi.id)
    .select("id,deal_id,io_line_item_id")
    .single<{ id: string; deal_id: string | null; io_line_item_id: string | null }>();
  if (error || !data) {
    console.warn(
      `[stripe.webhook] payment_intent.succeeded for unknown PI ${pi.id}: ${error?.message ?? "no row"}`
    );
    return;
  }
  await logEvent({
    eventType: "payment.charged",
    entityType: "payment",
    entityId: data.id,
    payload: {
      stripe_payment_intent_id: pi.id,
      deal_id: data.deal_id,
      io_line_item_id: data.io_line_item_id,
      status: "succeeded",
    },
  });
}

async function handlePaymentIntentFailed(event: Stripe.Event): Promise<void> {
  const pi = event.data.object as Stripe.PaymentIntent;
  const row = await readPaymentForWebhook(pi.id);
  if (row?.payment_method_type === "us_bank_account") {
    await failBankPayment(row, failureCode(pi.last_payment_error?.code));
    return;
  }
  const { data, error } = await supabaseAdmin
    .from("payments")
    .update({ status: "failed" })
    .eq("stripe_payment_intent_id", pi.id)
    .select("id,deal_id,io_line_item_id")
    .single<{ id: string; deal_id: string | null; io_line_item_id: string | null }>();
  if (error || !data) {
    console.warn(
      `[stripe.webhook] payment_intent.payment_failed for unknown PI ${pi.id}: ${error?.message ?? "no row"}`
    );
    return;
  }
  await logEvent({
    eventType: "payment.failed",
    entityType: "payment",
    entityId: data.id,
    payload: {
      stripe_payment_intent_id: pi.id,
      deal_id: data.deal_id,
      io_line_item_id: data.io_line_item_id,
      stripe_error_code: pi.last_payment_error?.code ?? null,
      stripe_error_message: pi.last_payment_error?.message ?? null,
    },
  });
}

async function handleChargeSucceeded(event: Stripe.Event): Promise<void> {
  const charge = event.data.object as Stripe.Charge;
  const piId = typeof charge.payment_intent === "string"
    ? charge.payment_intent
    : charge.payment_intent?.id ?? null;
  if (!piId) {
    console.warn(`[stripe.webhook] charge.succeeded ${charge.id} has no payment_intent`);
    return;
  }
  const row = await readPaymentForWebhook(piId);
  if (row?.payment_method_type === "us_bank_account") {
    await settleBankCharge(row, charge.id);
    return;
  }
  // Settlement marker — the load-bearing row for the payout-after-settle invariant.
  const { data, error } = await supabaseAdmin
    .from("payments")
    .update({ settled_at: new Date().toISOString() })
    .eq("stripe_payment_intent_id", piId)
    .select("id,deal_id,io_line_item_id")
    .single<{ id: string; deal_id: string | null; io_line_item_id: string | null }>();
  if (error || !data) {
    console.warn(
      `[stripe.webhook] charge.succeeded for unknown PI ${piId}: ${error?.message ?? "no row"}`
    );
    return;
  }
  await logEvent({
    eventType: "payment.settled",
    entityType: "payment",
    entityId: data.id,
    payload: {
      stripe_payment_intent_id: piId,
      stripe_charge_id: charge.id,
      deal_id: data.deal_id,
      io_line_item_id: data.io_line_item_id,
    },
  });

  // Settlement reached — fire the show payout. The helper is gated on
  // payments.settled_at (returns null when the gate is closed) and idempotent
  // on payment id, so retries are safe. Fail-soft try/catch: a transfer
  // failure must NEVER break the webhook ack, otherwise Stripe re-delivers
  // charge.succeeded and we re-flip settled_at on every retry.
  try {
    await transferPayoutForPayment(data.id);
  } catch (err) {
    console.error(
      "[stripe.webhook] payout transfer after settle failed:",
      err instanceof Error ? err.message : err,
      "payment=",
      data.id
    );
  }
}

async function handleChargeDispute(event: Stripe.Event): Promise<void> {
  const dispute = event.data.object as Stripe.Dispute;
  const piId = typeof dispute.payment_intent === "string"
    ? dispute.payment_intent
    : dispute.payment_intent?.id ?? null;
  if (!piId) {
    console.warn(`[stripe.webhook] dispute ${dispute.id} has no payment_intent`);
    return;
  }
  const prior = await readPaymentForWebhook(piId);
  const { data, error } = await supabaseAdmin
    .from("payments")
    .update({ status: "disputed" })
    .eq("stripe_payment_intent_id", piId)
    .select("id,deal_id")
    .single<{ id: string; deal_id: string | null }>();
  if (error || !data) {
    console.warn(
      `[stripe.webhook] charge.dispute.created for unknown PI ${piId}: ${error?.message ?? "no row"}`
    );
    return;
  }
  await logEvent({
    eventType: "payment.disputed",
    entityType: "payment",
    entityId: data.id,
    payload: {
      stripe_payment_intent_id: piId,
      stripe_dispute_id: dispute.id,
      reason: dispute.reason,
      amount: dispute.amount,
      deal_id: data.deal_id,
    },
  });
  if (prior?.payment_method_type === "us_bank_account") {
    await flagTransferredBankRisk(prior, "dispute");
  }
}

async function handleSubscriptionEvent(event: Stripe.Event): Promise<void> {
  const sub = event.data.object as Stripe.Subscription;
  const customerId =
    typeof sub.customer === "string" ? sub.customer : sub.customer.id;

  // Find the profile that owns this Stripe customer.
  const { data: profile, error: profileErr } = await supabaseAdmin
    .from("profiles")
    .select("id,plan,platform_fee_percentage")
    .eq("stripe_customer_id", customerId)
    .single<{ id: string; plan: string; platform_fee_percentage: number | string }>();
  if (profileErr || !profile) {
    console.warn(
      `[stripe.webhook] subscription event for unknown customer ${customerId}: ${profileErr?.message ?? "no profile"}`
    );
    return;
  }

  // Subscription deletion = downgrade to PAYG. Delegated to the canonical
  // billing helper so plan/fee/seat/subscription_status revert is single-
  // sourced (Teammate 2 owns finalizeDowngrade — it's idempotent and emits
  // its own customer.plan_changed domain event).
  if (event.type === "customer.subscription.deleted") {
    try {
      await finalizeDowngrade(profile.id);
    } catch (err) {
      console.error(
        `[stripe.webhook] finalizeDowngrade failed for profile ${profile.id}: ${
          err instanceof Error ? err.message : err
        }`
      );
    }
    return;
  }

  // customer.subscription.updated — mirror the live status onto the profile
  // but DO NOT touch plan / platform_fee_percentage. Those move through the
  // billing lib's upgrade/downgrade entrypoints (Teammate 2). A partial
  // helper for this path doesn't exist yet — keeping it inline until one is
  // published, per the team-lead's coordination note.
  const next = mapStripeSubStatus(sub.status, event.type);
  const { error: updErr } = await supabaseAdmin
    .from("profiles")
    .update({ subscription_status: next })
    .eq("id", profile.id);
  if (updErr) {
    console.error(
      `[stripe.webhook] failed to update subscription_status on profile ${profile.id}: ${updErr.message}`
    );
    return;
  }

  await logEvent({
    eventType: "subscription.updated",
    entityType: "profile",
    entityId: profile.id,
    payload: {
      stripe_customer_id: customerId,
      stripe_subscription_id: sub.id,
      stripe_subscription_status: sub.status,
      next_subscription_status: next,
    },
  });
}

function mapStripeSubStatus(
  stripeStatus: Stripe.Subscription.Status,
  eventType: string
): "none" | "active" | "past_due" | "canceled" | "trialing" {
  void eventType;
  switch (stripeStatus) {
    case "active":
      return "active";
    case "past_due":
      return "past_due";
    case "trialing":
      return "trialing";
    case "canceled":
    case "incomplete_expired":
      return "canceled";
    default:
      // incomplete / unpaid / paused — treat as past_due so dunning paths fire.
      return "past_due";
  }
}

interface WebhookPaymentRow {
  id: string;
  deal_id: string | null;
  io_line_item_id: string | null;
  status: string | null;
  settled_at: string | null;
  returned_at: string | null;
  payment_method_type: "card" | "us_bank_account";
  gross_amount_cents: number | null;
  amount_charged_cents: number | null;
  failure_code: string | null;
}

const WEBHOOK_PAYMENT_COLUMNS =
  "id,deal_id,io_line_item_id,status,settled_at,returned_at,payment_method_type,gross_amount_cents,amount_charged_cents,failure_code";

function failureCode(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 && value.length < 120 ? value : null;
}

function mandateIdOf(setupIntent: Stripe.SetupIntent): string | null {
  const mandate = setupIntent.mandate;
  if (!mandate) return null;
  if (typeof mandate === "string") return mandate;
  return mandate.id ?? null;
}

function paymentMethodIdOf(setupIntent: Stripe.SetupIntent): string | null {
  const pm = setupIntent.payment_method;
  if (!pm) return null;
  return typeof pm === "string" ? pm : pm.id ?? null;
}

type PaymentRead = {
  data: WebhookPaymentRow | null;
  error: { code?: string; message?: string } | null;
};

async function readPaymentForWebhook(piId: string): Promise<WebhookPaymentRow | null> {
  const query = supabaseAdmin
    .from("payments")
    .select(WEBHOOK_PAYMENT_COLUMNS)
    .eq("stripe_payment_intent_id", piId) as unknown as {
    maybeSingle?: () => Promise<PaymentRead>;
    single?: () => Promise<PaymentRead>;
  };
  const runner = query.maybeSingle ?? query.single;
  if (typeof runner !== "function") {
    throw new Error("payment_read_failed");
  }
  const first = await runner.call(query);
  if (isMissingAchColumn(first.error)) return null;
  if (first.error) throw new Error("payment_read_failed");
  if (!first.data?.id) return null;
  return normalizeWebhookPayment(first.data);
}

function normalizeWebhookPayment(row: WebhookPaymentRow): WebhookPaymentRow {
  return {
    ...row,
    payment_method_type: row.payment_method_type === "us_bank_account" ? "us_bank_account" : "card",
    returned_at: row.returned_at ?? null,
    settled_at: row.settled_at ?? null,
    status: row.status ?? null,
    gross_amount_cents: row.gross_amount_cents ?? null,
    amount_charged_cents: row.amount_charged_cents ?? null,
    failure_code: row.failure_code ?? null,
  };
}

interface DealAttachRow {
  payment_method_id: string | null;
  payment_method_type: string | null;
}

async function readDealForCardAttach(dealId: string): Promise<DealAttachRow | null> {
  const first = await readDealColumns(dealId, "payment_method_id,payment_method_type");
  if (first.missingColumn) {
    const retry = await readDealColumns(dealId, "payment_method_id");
    if (retry.missingColumn || retry.error) throw new Error("deal_read_failed");
    if (!retry.data) return null;
    return { payment_method_id: retry.data.payment_method_id ?? null, payment_method_type: null };
  }
  if (first.error) throw new Error("deal_read_failed");
  if (!first.data) return null;
  return {
    payment_method_id: first.data.payment_method_id ?? null,
    payment_method_type: first.data.payment_method_type ?? null,
  };
}

async function readDealColumns(
  dealId: string,
  columns: string
): Promise<{
  data: DealAttachRow | null;
  error: { code?: string; message?: string } | null;
  missingColumn: boolean;
}> {
  const query = supabaseAdmin.from("deals").select(columns).eq("id", dealId) as unknown as {
    maybeSingle?: () => Promise<{
      data: DealAttachRow | null;
      error: { code?: string; message?: string } | null;
    }>;
    single?: () => Promise<{
      data: DealAttachRow | null;
      error: { code?: string; message?: string } | null;
    }>;
  };
  const runner = query.maybeSingle ?? query.single;
  if (typeof runner !== "function") throw new Error("deal_read_failed");
  const result = await runner.call(query);
  return {
    data: result.data,
    error: result.error,
    missingColumn: isMissingAchColumn(result.error),
  };
}

async function handleSetupIntentRequiresAction(event: Stripe.Event): Promise<void> {
  const setupIntent = event.data.object as Stripe.SetupIntent;
  if (setupIntent.metadata?.payment_method_kind !== "us_bank_account") return;
  const dealId = setupIntent.metadata?.deal_id ?? null;
  if (!dealId) return;
  await logEvent({
    eventType: "deal.bank_verification_pending",
    entityType: "deal",
    entityId: dealId,
    payload: { deal_id: dealId, setup_intent_id: setupIntent.id },
  });
}

async function handleBankSetupIntentSucceeded(setupIntent: Stripe.SetupIntent): Promise<void> {
  const dealId = setupIntent.metadata?.deal_id ?? null;
  if (!dealId) return;
  const paymentMethodId = paymentMethodIdOf(setupIntent);
  if (!paymentMethodId) return;

  const current = await supabaseAdmin
    .from("deals")
    .select("payment_method_id")
    .eq("id", dealId)
    .maybeSingle<{ payment_method_id: string | null }>();
  if (current.error || !current.data) return;
  const saved = current.data.payment_method_id;
  if (saved && saved !== paymentMethodId) {
    await logEvent({
      eventType: "deal.payment_method_conflict",
      entityType: "deal",
      entityId: dealId,
      payload: { deal_id: dealId },
    });
    return;
  }

  const patch = {
    payment_method_id: paymentMethodId,
    payment_method_type: "us_bank_account",
    mandate_id: mandateIdOf(setupIntent),
    card_on_file_at: new Date().toISOString(),
  };
  const update = supabaseAdmin.from("deals").update(patch).eq("id", dealId);
  const guarded = saved
    ? update.eq("payment_method_id", saved)
    : update.is("payment_method_id", null);
  const { error } = await guarded;
  if (error) return;

  await logEvent({
    eventType: "deal.payment_method_attached",
    entityType: "deal",
    entityId: dealId,
    payload: {
      setup_intent_id: setupIntent.id,
      deal_id: dealId,
      payment_method_type: "us_bank_account",
    },
  });
}

async function handlePaymentIntentProcessing(event: Stripe.Event): Promise<void> {
  const pi = event.data.object as Stripe.PaymentIntent;
  const row = await readPaymentForWebhook(pi.id);
  if (!row || row.payment_method_type !== "us_bank_account") return;
  if (row.status !== "pending") return;
  const { data, error } = await supabaseAdmin
    .from("payments")
    .update({ status: "processing" })
    .eq("id", row.id)
    .eq("status", "pending")
    .select("id")
    .maybeSingle<{ id: string }>();
  if (error || !data) return;
  await logEvent({
    eventType: "payment.processing",
    entityType: "payment",
    entityId: row.id,
    payload: {
      deal_id: row.deal_id,
      payment_method_type: "us_bank_account",
    },
  });
}

async function markBankIntentSucceeded(row: WebhookPaymentRow): Promise<void> {
  if (row.status === "failed" || row.status === "disputed" || row.returned_at) return;
  if (row.status === "succeeded") return;
  const { data, error } = await supabaseAdmin
    .from("payments")
    .update({ status: "succeeded" })
    .eq("id", row.id)
    .is("returned_at", null)
    .in("status", ["pending", "processing"])
    .select("id")
    .maybeSingle<{ id: string }>();
  if (error || !data) return;
  await logEvent({
    eventType: "payment.charged",
    entityType: "payment",
    entityId: row.id,
    payload: {
      deal_id: row.deal_id,
      io_line_item_id: row.io_line_item_id,
      status: "succeeded",
      payment_method_type: "us_bank_account",
    },
  });
}

async function settleBankCharge(row: WebhookPaymentRow, chargeId: string): Promise<void> {
  if (row.status === "failed" || row.status === "disputed" || row.returned_at) return;
  let settledNow = Boolean(row.settled_at);
  if (!row.settled_at) {
    const { data, error } = await supabaseAdmin
      .from("payments")
      .update({
        status: "succeeded",
        stripe_charge_id: chargeId,
        settled_at: new Date().toISOString(),
      })
      .eq("id", row.id)
      .is("returned_at", null)
      .is("settled_at", null)
      .in("status", ["pending", "processing", "succeeded"])
      .select("id")
      .maybeSingle<{ id: string }>();
    if (error) return;
    if (!data) {
      const fresh = await readPaymentById(row.id);
      if (!fresh || fresh.status !== "succeeded" || !fresh.settled_at || fresh.returned_at) return;
      settledNow = true;
    } else {
      settledNow = true;
      await logEvent({
        eventType: "payment.settled",
        entityType: "payment",
        entityId: row.id,
        payload: {
          stripe_charge_id: chargeId,
          deal_id: row.deal_id,
          io_line_item_id: row.io_line_item_id,
          payment_method_type: "us_bank_account",
        },
      });
    }
  }
  if (!settledNow) return;
  try {
    await transferPayoutForPayment(row.id);
  } catch (err) {
    console.error(
      "[stripe.webhook] payout transfer after settle failed:",
      err instanceof Error ? err.name : "Error",
      "payment=",
      row.id
    );
  }
}

async function handleChargeFailed(event: Stripe.Event): Promise<void> {
  const charge = event.data.object as Stripe.Charge;
  const piId = typeof charge.payment_intent === "string"
    ? charge.payment_intent
    : charge.payment_intent?.id ?? null;
  if (!piId) return;
  const row = await readPaymentForWebhook(piId);
  if (!row || row.payment_method_type !== "us_bank_account") return;
  await failBankPayment(row, failureCode(charge.failure_code));
}

function bankFailureAlreadyRecorded(row: WebhookPaymentRow): boolean {
  if (row.status !== "failed") return false;
  if (!row.settled_at) return true;
  return row.returned_at != null;
}

async function failBankPayment(row: WebhookPaymentRow, code: string | null): Promise<void> {
  if (bankFailureAlreadyRecorded(row)) return;
  if (!row.settled_at) {
    const { data, error } = await supabaseAdmin
      .from("payments")
      .update({ status: "failed", failure_code: code })
      .eq("id", row.id)
      .is("settled_at", null)
      .in("status", ["pending", "processing", "succeeded"])
      .select("id")
      .maybeSingle<{ id: string }>();
    if (error || !data) return;
    await logEvent({
      eventType: "payment.failed",
      entityType: "payment",
      entityId: row.id,
      payload: {
        deal_id: row.deal_id,
        io_line_item_id: row.io_line_item_id,
        failure_code: code,
        payment_method_type: "us_bank_account",
      },
    });
    return;
  }

  const { data, error } = await supabaseAdmin
    .from("payments")
    .update({
      status: "failed",
      returned_at: new Date().toISOString(),
      failure_code: code,
    })
    .eq("id", row.id)
    .is("returned_at", null)
    .not("settled_at", "is", null)
    .select("id")
    .maybeSingle<{ id: string }>();
  if (error || !data) return;
  await logEvent({
    eventType: "payment.failed",
    entityType: "payment",
    entityId: row.id,
    payload: {
      deal_id: row.deal_id,
      failure_code: code,
      payment_method_type: "us_bank_account",
    },
  });
  await flagTransferredBankRisk(row, "return");
}

async function flagTransferredBankRisk(
  row: WebhookPaymentRow,
  reason: "return" | "dispute"
): Promise<void> {
  const payout = await supabaseAdmin
    .from("payouts")
    .select("id,stripe_transfer_id,amount_cents")
    .eq("payment_id", row.id)
    .maybeSingle<{ id: string; stripe_transfer_id: string | null; amount_cents: number | null }>();
  if (payout.error || !payout.data?.stripe_transfer_id) return;
  if (reason === "return") {
    console.error("ach_return_after_transfer");
  }
  const amount = row.gross_amount_cents ?? payout.data.amount_cents ?? row.amount_charged_cents ?? 0;
  await logEvent({
    eventType: "payout.at_risk_return",
    entityType: "payout",
    entityId: payout.data.id,
    payload:
      reason === "dispute"
        ? {
            payment_id: row.id,
            deal_id: row.deal_id,
            amount_cents: amount,
            reason: "dispute",
          }
        : {
            payment_id: row.id,
            deal_id: row.deal_id,
            amount_cents: amount,
          },
  });
}

async function readPaymentById(paymentId: string): Promise<WebhookPaymentRow | null> {
  const query = supabaseAdmin
    .from("payments")
    .select(WEBHOOK_PAYMENT_COLUMNS)
    .eq("id", paymentId) as unknown as {
    maybeSingle?: () => Promise<PaymentRead>;
    single?: () => Promise<PaymentRead>;
  };
  const runner = query.maybeSingle ?? query.single;
  if (typeof runner !== "function") throw new Error("payment_read_failed");
  const result = await runner.call(query);
  if (isMissingAchColumn(result.error)) return null;
  if (result.error) throw new Error("payment_read_failed");
  if (!result.data?.id) return null;
  return normalizeWebhookPayment(result.data);
}
