// POST /api/deals/[id]/charge-episode
//
// Fires a per-episode charge against the brand's saved card. Auth: the
// brand user owning the deal, OR an internal admin email on the
// INTERNAL_ADMIN_EMAILS allowlist (cron / ops).
//
// The charge itself refuses a line that is not verified. This route does
// not mark delivery. Admin mark-delivered and aircheck confirm are the
// paths that set verified and then charge. Nothing in the UI calls this
// route; it stays for callers that already hold a delivered line id.
//
// Body: `{ ioLineItemId: string }`. Idempotency is handled by the lib
// helper via Stripe idempotency key + the unique index on
// payments.stripe_payment_intent_id, so safe to retry a delivered line.

import { NextRequest, NextResponse } from "next/server";
import {
  getAuthenticatedUser,
  getBrandProfileByUserId,
  getWave12DealById,
} from "@/lib/data/queries";
import { isInternalAdmin } from "@/lib/auth/admin";
import { rejectSwitchedViewMoneyAction } from "@/lib/admin/view-guard";
import {
  ChargeAdTypeNotEnabledError,
  ChargeNotDeliveredError,
  ChargeOwnershipError,
  chargeForEpisode,
} from "@/lib/stripe/payment-intent";

export const runtime = "nodejs";

interface ChargeEpisodeBody {
  ioLineItemId?: string;
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const blocked = await rejectSwitchedViewMoneyAction(request);
  if (blocked) return blocked;

  const user = await getAuthenticatedUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id: dealId } = await params;

  let body: ChargeEpisodeBody;
  try {
    body = (await request.json()) as ChargeEpisodeBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body.ioLineItemId || typeof body.ioLineItemId !== "string") {
    return NextResponse.json(
      { error: "ioLineItemId is required" },
      { status: 400 }
    );
  }

  const deal = await getWave12DealById(dealId);
  if (!deal) {
    return NextResponse.json({ error: "Deal not found" }, { status: 404 });
  }

  // Authorise: brand owning the deal, OR internal admin.
  const admin = isInternalAdmin(user.email);
  if (!admin) {
    const brandProfile = await getBrandProfileByUserId(user.id);
    if (!brandProfile || brandProfile.id !== deal.brand_profile_id) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }
  }

  try {
    const result = await chargeForEpisode({
      dealId,
      ioLineItemId: body.ioLineItemId,
    });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ChargeOwnershipError) {
      console.error(
        `[charge-episode] deal ${dealId} line ${body.ioLineItemId}: IO line item not found`
      );
      return NextResponse.json(
        { error: "IO line item not found" },
        { status: 404 }
      );
    }
    if (err instanceof ChargeNotDeliveredError) {
      console.error(
        `[charge-episode] deal ${dealId} line ${body.ioLineItemId}: line has not been delivered`
      );
      return NextResponse.json(
        { error: "This line has not been delivered." },
        { status: 409 }
      );
    }
    if (err instanceof ChargeAdTypeNotEnabledError) {
      console.error(
        `[charge-episode] deal ${dealId} line ${body.ioLineItemId}: ad type is not available`
      );
      return NextResponse.json(
        { error: "This ad type is not available." },
        { status: 409 }
      );
    }
    console.error(`[charge-episode] deal ${dealId} line ${body.ioLineItemId}:`, err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Charge failed." }, { status: 502 });
  }
}
