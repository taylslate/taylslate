// Billing address helpers for Stripe Tax on SaaS subscriptions.
// Ad-buy PaymentIntents do not use this module.

import type Stripe from "stripe";
import { stripe } from "@/lib/stripe/server";

export const TAX_LOCATION_ERROR =
  "Add a complete billing address so we can calculate tax on your subscription, then try again.";

export interface BillingAddressInput {
  line1: string;
  line2?: string | null;
  city: string;
  state: string;
  postal_code: string;
  country: string;
}

export class TaxLocationError extends Error {
  readonly code = "customer_tax_location_invalid";

  constructor(message = TAX_LOCATION_ERROR) {
    super(message);
    this.name = "TaxLocationError";
  }
}

function trim(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function parseBillingAddress(
  value: unknown
): BillingAddressInput | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  const line1 = trim(raw.line1);
  const city = trim(raw.city);
  const state = trim(raw.state);
  const postal_code = trim(raw.postal_code);
  const country = trim(raw.country).toUpperCase();
  const line2 = trim(raw.line2);
  if (!line1 || !city || !postal_code || !country) return null;
  if (country.length !== 2) return null;
  if (country === "US" && !state) return null;
  return {
    line1,
    ...(line2 ? { line2 } : {}),
    city,
    state,
    postal_code,
    country,
  };
}

export function hasTaxAddress(
  address: Stripe.Address | BillingAddressInput | null | undefined
): boolean {
  if (!address) return false;
  return parseBillingAddress(address) !== null;
}

export function isTaxLocationError(err: unknown): boolean {
  if (err instanceof TaxLocationError) return true;
  if (!err || typeof err !== "object") return false;
  const code = "code" in err ? String((err as { code?: unknown }).code ?? "") : "";
  const message =
    err instanceof Error
      ? err.message
      : "message" in err
        ? String((err as { message?: unknown }).message ?? "")
        : "";
  if (code === "customer_tax_location_invalid") return true;
  return /tax location|customer.?s location|billing address/i.test(message);
}

export async function saveCustomerBillingAddress(
  customerId: string,
  address: BillingAddressInput
): Promise<void> {
  await stripe.customers.update(customerId, {
    address: {
      line1: address.line1,
      line2: address.line2 ?? undefined,
      city: address.city,
      state: address.state || undefined,
      postal_code: address.postal_code,
      country: address.country,
    },
  });
}

export async function requireCustomerTaxAddress(
  customerId: string
): Promise<void> {
  const customer = await stripe.customers.retrieve(customerId);
  if ("deleted" in customer && customer.deleted) {
    throw new TaxLocationError();
  }
  const address = (customer as Stripe.Customer).address;
  if (!hasTaxAddress(address)) {
    throw new TaxLocationError();
  }
}

export async function readCustomerBillingAddress(
  customerId: string
): Promise<BillingAddressInput | null> {
  try {
    const customer = await stripe.customers.retrieve(customerId);
    if ("deleted" in customer && customer.deleted) return null;
    return parseBillingAddress((customer as Stripe.Customer).address);
  } catch {
    return null;
  }
}
