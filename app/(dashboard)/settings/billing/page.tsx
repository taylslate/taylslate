import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { PlanId } from "@/lib/billing/plans";
import BillingSettingsView from "./billing-view";
import type { BillingProfileSnapshot } from "./billing-client";

export default async function BillingSettingsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const { data: profileRow } = await supabaseAdmin
    .from("profiles")
    .select(
      "plan, platform_fee_percentage, seat_count, subscription_status, stripe_subscription_id"
    )
    .eq("id", user.id)
    .single();

  const plan: PlanId = (profileRow?.plan as PlanId) ?? "pay_as_you_go";
  const snapshot: BillingProfileSnapshot = {
    plan,
    platformFeePercentage: Number(profileRow?.platform_fee_percentage ?? 0.10),
    seatCount: Number(profileRow?.seat_count ?? 1),
    subscriptionStatus:
      (profileRow?.subscription_status as BillingProfileSnapshot["subscriptionStatus"]) ??
      "none",
    hasStripeSubscription: Boolean(profileRow?.stripe_subscription_id),
  };

  return <BillingSettingsView snapshot={snapshot} />;
}
