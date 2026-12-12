// Stripe Price IDs per environment.
//
// Populated by running `scripts/setup-stripe-products.ts` against each
// Stripe environment. Keep the blocks in sync whenever a public base
// price is added.
//
// Resolution: an explicit STRIPE_ENV of "production" or "sandbox" selects
// the block when it matches the secret key. A missing or unrecognized
// STRIPE_ENV is inferred from STRIPE_SECRET_KEY: sk_live_ and rk_live_
// are production, and anything else is sandbox. If STRIPE_ENV is set and
// contradicts that prefix, the server logs the mismatch (never the key)
// and uses the prefix, so a live key cannot load test prices.
//
// Pilot is the starter base ($79/mo). Scale is the operator base ($299/mo).
// Production seat and agency prices stay "_unset" until those products
// exist. Nothing reads the map at startup. Seat items are attached only
// when additionalSeatCents is greater than 0, which is 0 on every plan.
// Agency is not on the public checkout path.

export type StripeEnv = "sandbox" | "production";

export interface PriceMap {
  starterBase: string;
  operatorBase: string;
  operatorSeat: string;
  agencyBase: string;
  agencySeat: string;
}

const SANDBOX: PriceMap = {
  starterBase: "price_1Ulx9gFwAaCc9OhA7vVYw7hM",
  operatorBase: "price_1Ulx9iFwAaCc9OhAS4IKS8zl",
  operatorSeat: "price_1Ulx9jFwAaCc9OhAyEkbZ5mI",
  agencyBase: "price_1Ulx9kFwAaCc9OhANRL1bKR4",
  agencySeat: "price_1Ulx9mFwAaCc9OhAgO337nLs",
};

const PRODUCTION: PriceMap = {
  starterBase: "price_1UlxJsFwAaCc9OhAcOhuVPEM",
  operatorBase: "price_1UlxKzFwAaCc9OhAS92cZ9HV",
  operatorSeat: "price_production_operator_seat_unset",
  agencyBase: "price_production_agency_base_unset",
  agencySeat: "price_production_agency_seat_unset",
};

function keySelectsProduction(secretKey: string | undefined): boolean {
  if (!secretKey) return false;
  return secretKey.startsWith("sk_live_") || secretKey.startsWith("rk_live_");
}

export function getStripeEnv(): StripeEnv {
  const fromKey: StripeEnv = keySelectsProduction(process.env.STRIPE_SECRET_KEY)
    ? "production"
    : "sandbox";
  const explicit = process.env.STRIPE_ENV;
  if (explicit === "production" || explicit === "sandbox") {
    if (explicit !== fromKey) {
      console.error(
        `[getStripeEnv] STRIPE_ENV=${explicit} contradicts the secret key (key selects ${fromKey}). Using ${fromKey} for price selection.`
      );
      return fromKey;
    }
    return explicit;
  }
  return fromKey;
}

export function getPriceMap(env: StripeEnv = getStripeEnv()): PriceMap {
  return env === "production" ? PRODUCTION : SANDBOX;
}
