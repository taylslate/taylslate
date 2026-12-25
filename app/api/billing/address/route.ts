import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/data/queries";
import { rejectSwitchedViewMoneyAction } from "@/lib/admin/view-guard";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getOrCreateStripeCustomer } from "@/lib/stripe/customer";
import {
  TAX_LOCATION_ERROR,
  parseBillingAddress,
  saveCustomerBillingAddress,
} from "@/lib/billing/tax-address";

export async function POST(request: NextRequest) {
  const blocked = await rejectSwitchedViewMoneyAction(request);
  if (blocked) return blocked;

  try {
    const user = await getAuthenticatedUser();
    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = (await request.json()) as { billingAddress?: unknown };
    const address = parseBillingAddress(body.billingAddress);
    if (!address) {
      return NextResponse.json({ error: TAX_LOCATION_ERROR }, { status: 400 });
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from("profiles")
      .select("id, email, full_name, company_name, stripe_customer_id, role")
      .eq("id", user.id)
      .single();
    if (profileError || !profile) {
      return NextResponse.json({ error: "Profile not found" }, { status: 404 });
    }
    if (profile.role !== "brand" && profile.role !== "agency") {
      return NextResponse.json(
        { error: "Only brand accounts can save a billing address" },
        { status: 403 }
      );
    }

    const customerId = await getOrCreateStripeCustomer(profile);
    await saveCustomerBillingAddress(customerId, address);
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error(
      "[billing/address]",
      err instanceof Error ? err.message : "Unknown error"
    );
    return NextResponse.json(
      { error: "Could not save the billing address." },
      { status: 500 }
    );
  }
}
