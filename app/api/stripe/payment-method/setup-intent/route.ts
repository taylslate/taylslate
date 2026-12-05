import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/data/queries";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe/server";
import { rejectSwitchedViewMoneyAction } from "@/lib/admin/view-guard";

export async function POST(request: NextRequest) {
  const blocked = await rejectSwitchedViewMoneyAction(request);
  if (blocked) return blocked;

  try {
    // Log key mode to catch test/live mismatch
    const keyPrefix = process.env.STRIPE_SECRET_KEY?.substring(0, 8) || "NOT_SET";
    console.log(`[setup-intent] Stripe key mode: ${keyPrefix}...`);

    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .single();

    if (profileError || !profile) {
      return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    }

    let customerId = profile.stripe_customer_id;

    // Validate existing customer — may be from a different Stripe mode (live vs test)
    if (customerId) {
      try {
        await stripe.customers.retrieve(customerId);
      } catch {
        console.warn(`[setup-intent] Stale stripe_customer_id ${customerId}, recreating`);
        customerId = null;
      }
    }

    // Create Stripe customer if missing or stale
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: profile.email,
        name: profile.full_name,
        metadata: {
          taylslate_profile_id: profile.id,
          company_name: profile.company_name || "",
        },
      });

      await supabaseAdmin
        .from("profiles")
        .update({ stripe_customer_id: customer.id })
        .eq("id", profile.id);

      customerId = customer.id;
    }

    const setupIntent = await stripe.setupIntents.create({
      customer: customerId,
      payment_method_types: ["card"],
    });

    return NextResponse.json({ clientSecret: setupIntent.client_secret });
  } catch (err: unknown) {
    const isStripeError = err && typeof err === "object" && "type" in err;
    const stripeErr = isStripeError
      ? (err as { type: string; code?: string; statusCode?: number })
      : null;
    console.error("[setup-intent]", err instanceof Error ? err.message : "Unknown error", stripeErr?.code, stripeErr?.type);
    if (stripeErr) {
      // Check for key mismatch (test vs live mode). The response stays a fixed sentence.
      if (stripeErr.code === "secret_key_required" || (err instanceof Error && /mode/.test(String(err)))) {
        console.error(
          "[setup-intent] Possible key mismatch: ensure STRIPE_SECRET_KEY and NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY are both test or both live mode. " +
          "Test keys start with sk_test_ / pk_test_, live keys start with sk_live_ / pk_live_."
        );
      }

      return NextResponse.json(
        { error: "Could not start card setup." },
        { status: stripeErr.statusCode || 500 }
      );
    }

    return NextResponse.json({ error: "Could not start card setup." }, { status: 500 });
  }
}
