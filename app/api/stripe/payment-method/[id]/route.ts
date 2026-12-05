import { NextRequest, NextResponse } from "next/server";
import { getAuthenticatedUser } from "@/lib/data/queries";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { stripe } from "@/lib/stripe/server";
import { rejectSwitchedViewMoneyAction } from "@/lib/admin/view-guard";

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const blocked = await rejectSwitchedViewMoneyAction(request);
  if (blocked) return blocked;

  try {
    const { id } = await params;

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

    if (!profile.stripe_customer_id) {
      return NextResponse.json(
        { error: "No Stripe customer found" },
        { status: 400 }
      );
    }

    // Verify the payment method belongs to this user's customer
    const paymentMethod = await stripe.paymentMethods.retrieve(id);
    if (paymentMethod.customer !== profile.stripe_customer_id) {
      return NextResponse.json(
        { error: "Payment method does not belong to this user" },
        { status: 403 }
      );
    }

    await stripe.paymentMethods.detach(id);

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error("[stripe/payment-method/detach]", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Could not remove the payment method." }, { status: 500 });
  }
}
