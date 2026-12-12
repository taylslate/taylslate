// ACH columns and stripe_webhook_events land in migration 110.
// Production runs this code before that migration is applied. A missing
// column or a missing ledger table must fall back to today's card path.

const ACH_OBJECT =
  /payment_method_type|bank_setup_intent_id|mandate_id|stripe_charge_id|returned_at|failure_code|stripe_webhook_events/i;

export function isMissingAchColumn(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const message = error.message ?? "";
  if (error.code === "42703" || error.code === "42P01") {
    return ACH_OBJECT.test(message) || message.length === 0;
  }
  // PostgREST: missing column (PGRST204) or missing table (PGRST205).
  if (error.code === "PGRST204" || error.code === "PGRST205") {
    return ACH_OBJECT.test(message) || message.length === 0;
  }
  return ACH_OBJECT.test(message) && /does not exist|schema cache/i.test(message);
}

/** https://stripe.com or https://*.stripe.com. Anything else is dropped. */
export function stripeHostedVerificationUrl(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase();
  if (host !== "stripe.com" && !host.endsWith(".stripe.com")) return null;
  return url.toString();
}
