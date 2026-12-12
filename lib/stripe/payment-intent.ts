// Per-episode PaymentIntent for the pay-as-delivers flow.
//
// CRITICAL FINANCIAL INVARIANT:
//   The platform fee is computed at charge time from
//   `profiles.platform_fee_percentage` for the brand making the charge.
//   The brand is charged the IO gross plus that fee. The percentage AND
//   the computed fee are snapshotted onto the resulting `payments` row
//   (`platform_fee_percentage_at_charge`, `application_fee_amount_cents`)
//   so a later plan change cannot retroactively rewrite the historical
//   fee. The IO gross — the show's money — is stored separately as
//   `gross_amount_cents`. Never hardcode any rate.
//
// SEPARATE CHARGES AND TRANSFERS — the fee is NEVER sent to Stripe:
//   The PaymentIntent is created on the PLATFORM account (no
//   Stripe-Account header, no transfer_data), so Stripe rejects
//   `application_fee_amount` on it. The PaymentIntent amount is the
//   gross plus the fee. lib/payouts/transfer.ts sends the show
//   `gross_amount_cents` (the full IO rate). The fee stays on the
//   platform balance because it was charged on top and is not
//   transferred. The computed fee rides the PI metadata for
//   Stripe-dashboard reconciliation only — no code reads it back
//   from Stripe.
//
// The flow:
//   1. Caller passes `{ dealId, ioLineItemId }`.
//   2. We load the deal and the io_line_item. The line's insertion order
//      must belong to the deal. The line must already be verified
//      (`io_line_items.verified`). An unverified line throws
//      ChargeNotDeliveredError here — before the brand profile is
//      loaded, before the platform fee is computed, and before any
//      Stripe call or payments write. deliverAndChargeLine sets
//      verified true and awaits that write before it calls this.
//   3. An existing non-failed payments row for that pair short-circuits
//      (idempotent re-entry — retries converge instead of erroring).
//      The short-circuit does not recompute the fee.
//   4. We load the brand profile → platform_fee_percentage, and only
//      then compute the fee from the IO gross. The PaymentIntent amount
//      is gross + fee, created against the brand's saved payment method
//      (off-session, confirmed automatically).
//   5. We persist a `payments` row keyed by `stripe_payment_intent_id`
//      with the snapshotted percentage, the fee, and the gross.
//
// Settlement and payout: the `succeeded` status flips to `settled_at` on
// the `charge.succeeded` webhook. Show payouts (Teammate 3) MUST gate on
// the settled flag — payments.succeeded is not sufficient by itself.

import type Stripe from "stripe";
import { stripe } from "./server";
import { getPlan, type PlanId } from "@/lib/billing/plans";
import { isAdTypeEnabled, isMissingAdTypeColumn } from "@/lib/deals/ad-type";
import { isMissingAchColumn } from "@/lib/payments/ach-schema";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { logEvent } from "@/lib/data/events";

export interface ChargeForEpisodeInput {
  dealId: string;
  ioLineItemId: string;
  /**
   * Optional Stripe idempotency key. Defaults to
   * `pi:v3:{dealId}:{ioLineItemId}` so retries collapse. Pass a fresh key
   * only to deliberately re-attempt a genuinely failed/declined charge.
   * v3: the amount param is gross + fee. v2 charged the gross alone, and
   * Stripe binds a key to its exact params for ~24h.
   */
  idempotencyKey?: string;
}

export interface ChargeForEpisodeResult {
  paymentId: string;
  stripePaymentIntentId: string;
  amountChargedCents: number;
  applicationFeeAmountCents: number;
  platformFeePercentageAtCharge: number;
  status: string;
}

/**
 * The IO line item is not on the deal being charged. Thrown before any
 * Stripe call and before any write. The message carries no amount.
 */
export class ChargeOwnershipError extends Error {
  constructor() {
    super("IO line item does not belong to this deal.");
    this.name = "ChargeOwnershipError";
  }
}

/**
 * The IO line is not verified as delivered. Thrown before the brand
 * profile is loaded, before the platform fee is computed, and before
 * any Stripe call or payments write. The message carries no amount.
 */
export class ChargeNotDeliveredError extends Error {
  constructor() {
    super("IO line item has not been delivered.");
    this.name = "ChargeNotDeliveredError";
  }
}

/**
 * The deal's ad type is not one the charge loop bills. Thrown after the
 * line is confirmed to belong to the deal, and before the verified check,
 * any Stripe call, or any payments write.
 */
export class ChargeAdTypeNotEnabledError extends Error {
  constructor() {
    super("This ad type is not available.");
    this.name = "ChargeAdTypeNotEnabledError";
  }
}

/**
 * Computes the platform fee for a gross amount in cents. Pure function —
 * exported so the test suite can hammer it without a Stripe mock.
 *
 * Round-half-up at the cent boundary so the fee is never silently
 * rounded down (which would underpay Taylslate by up to 1 cent per
 * charge in aggregate).
 */
export function computeApplicationFeeCents(
  amountCents: number,
  feePercentage: number
): number {
  if (!Number.isFinite(amountCents) || amountCents < 0) {
    throw new Error(`amountCents must be a non-negative finite number, got ${amountCents}`);
  }
  if (!Number.isFinite(feePercentage) || feePercentage < 0 || feePercentage > 1) {
    throw new Error(
      `feePercentage must be between 0 and 1 inclusive, got ${feePercentage}`
    );
  }
  return Math.round(amountCents * feePercentage);
}

interface DealRow {
  id: string;
  brand_id: string | null;
  brand_profile_id: string | null;
  payment_method_id: string | null;
  ad_type: string | null;
}

interface BrandProfileRow {
  id: string;
  user_id: string;
}

interface ProfileRow {
  id: string;
  email: string;
  stripe_customer_id: string | null;
  platform_fee_percentage: number | string;
}

interface IoLineItemRow {
  id: string;
  gross_rate: number | string;
  io_id: string | null;
  verified: boolean | null;
}

interface ExistingPaymentRow {
  id: string;
  stripe_payment_intent_id: string | null;
  amount_charged_cents: number | string | null;
  application_fee_amount_cents: number | string | null;
  platform_fee_percentage_at_charge: number | string | null;
  status: string | null;
}

const EXISTING_PAYMENT_COLUMNS =
  "id,stripe_payment_intent_id,amount_charged_cents,application_fee_amount_cents,platform_fee_percentage_at_charge,status";

function resultFromPaymentRow(row: ExistingPaymentRow): ChargeForEpisodeResult {
  return {
    paymentId: row.id,
    stripePaymentIntentId: row.stripe_payment_intent_id ?? "",
    amountChargedCents: Number(row.amount_charged_cents ?? 0),
    applicationFeeAmountCents: Number(row.application_fee_amount_cents ?? 0),
    platformFeePercentageAtCharge: Number(row.platform_fee_percentage_at_charge ?? 0),
    status: row.status ?? "pending",
  };
}

/**
 * Returns the existing Stripe-backed payment for (dealId, ioLineItemId),
 * if one is on file and not failed. Disputed/pending rows count — never
 * re-charge those. Throws on a read error: this guards a financial
 * write, so we fail closed rather than risk a duplicate charge.
 */
async function findExistingPayment(
  dealId: string,
  ioLineItemId: string
): Promise<ChargeForEpisodeResult | null> {
  const { data, error } = await supabaseAdmin
    .from("payments")
    .select(EXISTING_PAYMENT_COLUMNS)
    .eq("deal_id", dealId)
    .eq("io_line_item_id", ioLineItemId)
    .neq("status", "failed")
    .not("stripe_payment_intent_id", "is", null)
    .order("charged_at", { ascending: false })
    .limit(1)
    .maybeSingle<ExistingPaymentRow>();
  if (error) {
    throw new Error(
      `Failed to check for an existing payment on deal ${dealId} line ${ioLineItemId}: ${error.message}`
    );
  }
  return data ? resultFromPaymentRow(data) : null;
}

async function loadBrandProfile(deal: DealRow): Promise<ProfileRow> {
  // Wave 12 deals carry brand_profile_id; pre-Wave-12 deals carry brand_id
  // directly. Either path resolves to a profiles row that owns the
  // platform_fee_percentage we need to charge against.
  let userId: string | null = deal.brand_id ?? null;

  if (!userId && deal.brand_profile_id) {
    const { data: bp, error: bpErr } = await supabaseAdmin
      .from("brand_profiles")
      .select("id,user_id")
      .eq("id", deal.brand_profile_id)
      .single<BrandProfileRow>();
    if (bpErr || !bp) {
      throw new Error(
        `Deal ${deal.id} has brand_profile_id ${deal.brand_profile_id} but the brand_profiles row was not found: ${bpErr?.message ?? "missing"}`
      );
    }
    userId = bp.user_id;
  }

  if (!userId) {
    throw new Error(`Deal ${deal.id} has no brand_id or resolvable brand_profile_id`);
  }

  const { data: profile, error: profileErr } = await supabaseAdmin
    .from("profiles")
    .select("id,email,stripe_customer_id,platform_fee_percentage")
    .eq("id", userId)
    .single<ProfileRow>();
  if (profileErr || !profile) {
    throw new Error(
      `Failed to load brand profile ${userId} for deal ${deal.id}: ${profileErr?.message ?? "missing"}`
    );
  }
  return profile;
}

/**
 * Charges the brand for one delivered episode. Refuses a line whose
 * `verified` flag is not true, before the fee is read and before Stripe.
 * Idempotent on `(deal_id, io_line_item_id)` three ways once the line is
 * delivered: the payments pre-check (existing non-failed row returns
 * without touching Stripe or recomputing the fee), Stripe's idempotency
 * key (a ~24h replay returns the same PaymentIntent), and the
 * `payments.stripe_payment_intent_id` unique index (a 23505 on insert
 * resolves to the existing row instead of throwing).
 *
 * Throws on an undelivered line, missing data, Stripe error, or
 * persistence error. Callers should wrap in try/catch and surface the
 * error to operations — we do not silently swallow charge failures.
 */
export async function chargeForEpisode(
  input: ChargeForEpisodeInput
): Promise<ChargeForEpisodeResult> {
  // ---- Load the deal ----
  let { data: deal, error: dealErr } = await supabaseAdmin
    .from("deals")
    .select("id,brand_id,brand_profile_id,payment_method_id,ad_type")
    .eq("id", input.dealId)
    .single<DealRow>();
  if (isMissingAdTypeColumn(dealErr)) {
    const retry = await supabaseAdmin
      .from("deals")
      .select("id,brand_id,brand_profile_id,payment_method_id")
      .eq("id", input.dealId)
      .single<Omit<DealRow, "ad_type">>();
    if (!retry.error && retry.data) {
      deal = { ...retry.data, ad_type: "host_read" };
      dealErr = null;
    }
  }
  if (dealErr || !deal) {
    throw new Error(`Deal ${input.dealId} not found: ${dealErr?.message ?? "missing"}`);
  }

  // ---- Load the IO line item to get the gross dollar amount ----
  const { data: lineItem, error: liErr } = await supabaseAdmin
    .from("io_line_items")
    .select("id,gross_rate,io_id,verified")
    .eq("id", input.ioLineItemId)
    .single<IoLineItemRow>();
  if (liErr && liErr.code !== "PGRST116") {
    console.warn("[chargeForEpisode] line item lookup failed:", liErr.code ?? "unknown");
    throw new Error("Charge lookup failed.");
  }
  if (!lineItem) {
    throw new ChargeOwnershipError();
  }

  // The line's insertion order must belong to this deal. A missing IO,
  // a null io_id, or a different deal_id is refused here, before the
  // delivery check, the brand profile load, and any Stripe call or
  // payments write.
  if (lineItem.io_id == null) {
    throw new ChargeOwnershipError();
  }
  const { data: io, error: ioErr } = await supabaseAdmin
    .from("insertion_orders")
    .select("id,deal_id")
    .eq("id", lineItem.io_id)
    .single<{ id: string; deal_id: string | null }>();
  if (ioErr && ioErr.code !== "PGRST116") {
    console.warn("[chargeForEpisode] insertion order lookup failed:", ioErr.code ?? "unknown");
    throw new Error("Charge lookup failed.");
  }
  if (!io || io.deal_id !== deal.id) {
    throw new ChargeOwnershipError();
  }

  // Null is the column default, host_read. Only a stored type that is
  // switched off (impression) stops the charge.
  if (deal.ad_type != null && deal.ad_type !== "" && !isAdTypeEnabled(deal.ad_type)) {
    throw new ChargeAdTypeNotEnabledError();
  }

  // Delivery is `verified`. False, null, and a missing flag all refuse.
  // This runs before the payments short-circuit so an old payments row
  // cannot turn an undelivered line into a successful charge, and before
  // loadBrandProfile so the platform fee is never read for it.
  if (lineItem.verified !== true) {
    throw new ChargeNotDeliveredError();
  }

  // ---- Idempotent re-entry: already charged? ----
  // A prior charge for this delivered (deal, line item) short-circuits
  // here so route-level retries converge to a success response instead
  // of replaying Stripe and tripping the stripe_payment_intent_id unique
  // index on the payments insert. The fee is not recomputed.
  const existing = await findExistingPayment(input.dealId, input.ioLineItemId);
  if (existing) {
    return existing;
  }

  const ach = await readAchChargeMethod(input.dealId);
  if (ach.kind === "us_bank_account") {
    return chargeUsBankAccount({
      deal,
      lineItem,
      input,
      mandateId: ach.mandateId,
    });
  }

  // ---- Resolve the brand profile and read fee percentage AT CHARGE TIME ----
  const profile = await loadBrandProfile(deal);
  if (!profile.stripe_customer_id) {
    throw new Error(
      `Brand profile ${profile.id} has no stripe_customer_id — SetupIntent must complete before any charge`
    );
  }
  const feePercentage = Number(profile.platform_fee_percentage);
  if (!Number.isFinite(feePercentage)) {
    throw new Error(
      `Brand profile ${profile.id} has invalid platform_fee_percentage ${profile.platform_fee_percentage}`
    );
  }

  // ---- Compute amounts (Stripe wants cents) ----
  const grossDollars = Number(lineItem.gross_rate);
  if (!Number.isFinite(grossDollars) || grossDollars <= 0) {
    throw new Error(
      `IO line item ${lineItem.id} has invalid gross_rate ${lineItem.gross_rate}`
    );
  }
  const grossCents = Math.round(grossDollars * 100);
  const applicationFeeCents = computeApplicationFeeCents(grossCents, feePercentage);
  const amountChargedCents = grossCents + applicationFeeCents;

  // ---- Resolve the payment method saved for this signed deal ----
  let paymentMethodId = deal.payment_method_id ?? null;
  if (!paymentMethodId) {
    // Legacy/manual cards created from settings may only exist as the Stripe
    // Customer default. Deal-specific SetupIntents write deals.payment_method_id;
    // keep this fallback so old test/admin flows still charge cleanly.
    const customer = (await stripe.customers.retrieve(
      profile.stripe_customer_id
    )) as Stripe.Customer;
    paymentMethodId =
      typeof customer.invoice_settings?.default_payment_method === "string"
        ? customer.invoice_settings.default_payment_method
        : customer.invoice_settings?.default_payment_method?.id ?? null;
  }
  if (!paymentMethodId) {
    throw new Error(
      `Deal ${deal.id} has no saved payment_method_id and brand customer ${profile.stripe_customer_id} has no default payment method — SetupIntent confirmation required`
    );
  }

  // ---- Create the PaymentIntent (off-session, confirmed automatically) ----
  //
  // NO `application_fee_amount` and NO `transfer_data` here: this PI
  // lives on the platform account (separate charges & transfers) and
  // Stripe rejects `application_fee_amount` outside direct/destination
  // charges. The fee is snapshotted on the payments row and kept by
  // transferring only the IO gross; metadata carries the fee for
  // dashboard reconciliation only.
  //
  // Key versioning: Stripe binds an idempotency key to its exact params
  // for ~24h — a retry with the same key and different params returns
  // idempotency_error. ANY change to the create-params shape below MUST
  // bump the version segment (v3 → v4). v3 changed `amount` from the
  // gross alone to gross + fee.
  const idempotencyKey =
    input.idempotencyKey ?? `pi:v3:${input.dealId}:${input.ioLineItemId}`;
  const paymentIntent = (await stripe.paymentIntents.create(
    {
      amount: amountChargedCents,
      currency: "usd",
      customer: profile.stripe_customer_id,
      payment_method: paymentMethodId,
      off_session: true,
      confirm: true,
      metadata: {
        deal_id: input.dealId,
        io_line_item_id: input.ioLineItemId,
        platform_fee_percentage_at_charge: String(feePercentage),
        application_fee_amount_cents: String(applicationFeeCents),
      },
    },
    { idempotencyKey }
  )) as Stripe.PaymentIntent;

  // ---- Persist a `payments` row, snapshotting the fee percentage ----
  const status = paymentIntent.status === "succeeded" ? "succeeded" : "pending";
  const { data: row, error: persistErr } = await supabaseAdmin
    .from("payments")
    .insert({
      deal_id: input.dealId,
      io_line_item_id: input.ioLineItemId,
      stripe_payment_intent_id: paymentIntent.id,
      amount_charged_cents: amountChargedCents,
      application_fee_amount_cents: applicationFeeCents,
      platform_fee_percentage_at_charge: feePercentage,
      gross_amount_cents: grossCents,
      // Legacy dollar column. Holds the IO gross (the show's money),
      // not the brand charge. gross_amount_cents is the cents source
      // the transfer reads.
      amount: grossDollars,
      method: "stripe",
      stripe_payment_id: paymentIntent.id,
      status,
      charged_at: new Date().toISOString(),
    })
    .select("id")
    .single<{ id: string }>();
  if (persistErr || !row) {
    // Unique-index collision on stripe_payment_intent_id: a concurrent
    // or replayed call already persisted this exact PaymentIntent.
    // Treat as an idempotent replay and return the existing row (the
    // original call already logged the payment.charged event).
    if (persistErr?.code === "23505") {
      const { data: dupe, error: dupeErr } = await supabaseAdmin
        .from("payments")
        .select(EXISTING_PAYMENT_COLUMNS)
        .eq("stripe_payment_intent_id", paymentIntent.id)
        .single<ExistingPaymentRow>();
      if (!dupeErr && dupe) {
        return resultFromPaymentRow(dupe);
      }
    }
    throw new Error(
      `Failed to persist payments row for PaymentIntent ${paymentIntent.id}: ${persistErr?.message ?? "missing"}`
    );
  }

  // Audit. Never throws — fire-and-forget.
  await logEvent({
    eventType: "payment.charged",
    entityType: "payment",
    entityId: row.id,
    payload: {
      deal_id: input.dealId,
      io_line_item_id: input.ioLineItemId,
      stripe_payment_intent_id: paymentIntent.id,
      amount_charged_cents: amountChargedCents,
      application_fee_amount_cents: applicationFeeCents,
      platform_fee_percentage_at_charge: feePercentage,
      gross_amount_cents: grossCents,
      status,
    },
  });

  return {
    paymentId: row.id,
    stripePaymentIntentId: paymentIntent.id,
    amountChargedCents,
    applicationFeeAmountCents: applicationFeeCents,
    platformFeePercentageAtCharge: feePercentage,
    status,
  };
}

interface AchChargeMethod {
  kind: "card" | "us_bank_account";
  mandateId: string | null;
}

async function readAchChargeMethod(dealId: string): Promise<AchChargeMethod> {
  const { data, error } = await supabaseAdmin
    .from("deals")
    .select("payment_method_type,mandate_id")
    .eq("id", dealId)
    .single<{ payment_method_type: string | null; mandate_id: string | null }>();
  if (isMissingAchColumn(error)) return { kind: "card", mandateId: null };
  if (error || !data) {
    throw new Error("Charge lookup failed.");
  }
  if (data.payment_method_type === "us_bank_account") {
    return { kind: "us_bank_account", mandateId: data.mandate_id ?? null };
  }
  return { kind: "card", mandateId: null };
}

function bankChargeStatus(stripeStatus: string): string {
  if (stripeStatus === "succeeded") return "succeeded";
  if (stripeStatus === "processing") return "processing";
  return "pending";
}

/**
 * Off-session ACH debit. The fee is the plan's bankFeePercentage, read
 * at charge time and snapshotted. No customer-default payment method.
 */
async function chargeUsBankAccount(args: {
  deal: DealRow;
  lineItem: IoLineItemRow;
  input: ChargeForEpisodeInput;
  mandateId: string | null;
}): Promise<ChargeForEpisodeResult> {
  const { deal, lineItem, input, mandateId } = args;
  if (!deal.payment_method_id || !mandateId) {
    throw new Error("Bank charge requires a saved bank account on this deal.");
  }

  const profile = await loadBrandProfile(deal);
  if (!profile.stripe_customer_id) {
    throw new Error(
      `Brand profile ${profile.id} has no stripe_customer_id — SetupIntent must complete before any charge`
    );
  }

  const { data: planRow, error: planErr } = await supabaseAdmin
    .from("profiles")
    .select("plan")
    .eq("id", profile.id)
    .single<{ plan: string | null }>();
  if (planErr || !planRow?.plan) {
    throw new Error("Unknown plan");
  }
  const feePercentage = getPlan(planRow.plan as PlanId).bankFeePercentage;

  const grossDollars = Number(lineItem.gross_rate);
  if (!Number.isFinite(grossDollars) || grossDollars <= 0) {
    throw new Error(
      `IO line item ${lineItem.id} has invalid gross_rate ${lineItem.gross_rate}`
    );
  }
  const grossCents = Math.round(grossDollars * 100);
  const applicationFeeCents = computeApplicationFeeCents(grossCents, feePercentage);
  const amountChargedCents = grossCents + applicationFeeCents;

  const idempotencyKey = `pi-bank:v1:${input.dealId}:${input.ioLineItemId}`;
  const paymentIntent = (await stripe.paymentIntents.create(
    {
      amount: amountChargedCents,
      currency: "usd",
      customer: profile.stripe_customer_id,
      payment_method: deal.payment_method_id,
      payment_method_types: ["us_bank_account"],
      mandate: mandateId,
      off_session: true,
      confirm: true,
      metadata: {
        deal_id: input.dealId,
        io_line_item_id: input.ioLineItemId,
        platform_fee_percentage_at_charge: String(feePercentage),
        application_fee_amount_cents: String(applicationFeeCents),
        payment_method_kind: "us_bank_account",
      },
    },
    { idempotencyKey }
  )) as Stripe.PaymentIntent;

  const status = bankChargeStatus(paymentIntent.status);
  const { data: row, error: persistErr } = await supabaseAdmin
    .from("payments")
    .insert({
      deal_id: input.dealId,
      io_line_item_id: input.ioLineItemId,
      stripe_payment_intent_id: paymentIntent.id,
      amount_charged_cents: amountChargedCents,
      application_fee_amount_cents: applicationFeeCents,
      platform_fee_percentage_at_charge: feePercentage,
      gross_amount_cents: grossCents,
      amount: grossDollars,
      method: "stripe",
      stripe_payment_id: paymentIntent.id,
      payment_method_type: "us_bank_account",
      status,
      charged_at: new Date().toISOString(),
    })
    .select("id")
    .single<{ id: string }>();
  if (persistErr || !row) {
    if (persistErr?.code === "23505") {
      const { data: dupe, error: dupeErr } = await supabaseAdmin
        .from("payments")
        .select(EXISTING_PAYMENT_COLUMNS)
        .eq("stripe_payment_intent_id", paymentIntent.id)
        .single<ExistingPaymentRow>();
      if (!dupeErr && dupe) {
        return resultFromPaymentRow(dupe);
      }
    }
    throw new Error(
      `Failed to persist payments row for PaymentIntent ${paymentIntent.id}: ${persistErr?.message ?? "missing"}`
    );
  }

  await logEvent({
    eventType: "payment.charged",
    entityType: "payment",
    entityId: row.id,
    payload: {
      deal_id: input.dealId,
      io_line_item_id: input.ioLineItemId,
      stripe_payment_intent_id: paymentIntent.id,
      amount_charged_cents: amountChargedCents,
      application_fee_amount_cents: applicationFeeCents,
      platform_fee_percentage_at_charge: feePercentage,
      gross_amount_cents: grossCents,
      status,
      payment_method_type: "us_bank_account",
    },
  });

  return {
    paymentId: row.id,
    stripePaymentIntentId: paymentIntent.id,
    amountChargedCents,
    applicationFeeAmountCents: applicationFeeCents,
    platformFeePercentageAtCharge: feePercentage,
    status,
  };
}
