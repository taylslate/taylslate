// Sandbox-only ACH smoke. Refuses any key that is not sk_test_.
// Prints PaymentIntent statuses only. Does not touch Supabase.
// Do not run this in CI.

import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY ?? "";
if (!key.startsWith("sk_test_")) {
  console.error("ach_smoke_refused");
  process.exit(1);
}

const TEST_METHODS = [
  "pm_usBankAccount_success",
  "pm_usBankAccount_insufficientFunds",
  "pm_usBankAccount_dispute",
  "pm_usBankAccount_processing",
] as const;

async function main(): Promise<void> {
  const stripe = new Stripe(key);
  const customer = await stripe.customers.create({
    name: "ACH smoke",
    email: "ach-smoke@example.com",
  });

  const setup = await stripe.setupIntents.create({
    customer: customer.id,
    payment_method_types: ["us_bank_account"],
    usage: "off_session",
    payment_method_options: {
      us_bank_account: {
        verification_method: "automatic",
        financial_connections: { permissions: ["payment_method"] },
      },
    },
    metadata: { payment_method_kind: "us_bank_account" },
  });
  console.log(`setup_intent ${setup.status}`);

  for (const paymentMethod of TEST_METHODS) {
    try {
      const intent = await stripe.paymentIntents.create({
        amount: 5000,
        currency: "usd",
        customer: customer.id,
        payment_method: paymentMethod,
        payment_method_types: ["us_bank_account"],
        off_session: true,
        confirm: true,
        metadata: { payment_method_kind: "us_bank_account" },
      });
      console.log(`${paymentMethod} ${intent.status}`);
    } catch (err) {
      const code =
        err && typeof err === "object" && "code" in err && typeof err.code === "string"
          ? err.code
          : "error";
      console.log(`${paymentMethod} ${code}`);
    }
  }
}

main().catch(() => {
  console.error("ach_smoke_failed");
  process.exit(1);
});
