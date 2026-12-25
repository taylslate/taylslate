import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/data/queries";
import { upgradeByProfileId } from "@/lib/billing/subscription";
import { listPublicPlans, type PlanId } from "@/lib/billing/plans";
import {
  TAX_LOCATION_ERROR,
  isTaxLocationError,
  parseBillingAddress,
  saveCustomerBillingAddress,
} from "@/lib/billing/tax-address";
import { getOrCreateStripeCustomer } from "@/lib/stripe/customer";
import { supabaseAdmin } from "@/lib/supabase/admin";

const ALLOWED_TARGETS: Array<Exclude<PlanId, "pay_as_you_go">> = listPublicPlans()
  .map((plan) => plan.id)
  .filter((id): id is Exclude<PlanId, "pay_as_you_go"> => id !== "pay_as_you_go");

export async function POST(request: NextRequest) {
  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json()) as {
      targetPlan?: string;
      billingAddress?: unknown;
    };
    const targetPlan = body.targetPlan as Exclude<PlanId, "pay_as_you_go">;

    if (!ALLOWED_TARGETS.includes(targetPlan)) {
      return NextResponse.json(
        {
          error: `Invalid targetPlan: must be one of ${ALLOWED_TARGETS.join(", ")}`,
        },
        { status: 400 }
      );
    }

    if (body.billingAddress !== undefined) {
      const address = parseBillingAddress(body.billingAddress);
      if (!address) {
        return NextResponse.json({ error: TAX_LOCATION_ERROR }, { status: 400 });
      }
      const { data: profile, error: profileError } = await supabaseAdmin
        .from("profiles")
        .select("id, email, full_name, company_name, stripe_customer_id")
        .eq("id", user.id)
        .single();
      if (profileError || !profile) {
        return NextResponse.json({ error: "Upgrade failed." }, { status: 400 });
      }
      const customerId = await getOrCreateStripeCustomer(profile);
      await saveCustomerBillingAddress(customerId, address);
    }

    const result = await upgradeByProfileId(user.id, targetPlan, user.id);
    return NextResponse.json({
      subscriptionId: result.subscriptionId,
      profile: {
        plan: result.profile.plan,
        platform_fee_percentage: result.profile.platform_fee_percentage,
        seat_count: result.profile.seat_count,
        subscription_status: result.profile.subscription_status,
      },
    });
  } catch (err) {
    if (isTaxLocationError(err)) {
      return NextResponse.json({ error: TAX_LOCATION_ERROR }, { status: 400 });
    }
    console.error("[billing/upgrade]", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Upgrade failed." }, { status: 400 });
  }
}
