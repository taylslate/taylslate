// GET /api/deals/[id]/preview
// Returns the IO PDF inline so the deal detail page can embed it in an
// <iframe>. Generates fresh on each call — cheap and deterministic.
// Auth: caller must own the brand_profile or show_profile on the deal.

import { NextRequest, NextResponse } from "next/server";
import {
  getAuthenticatedUser,
  getBrandProfileByUserId,
  getIOByDealId,
  getOutreachById,
  getShowProfileByUserId,
  getWave12DealById,
} from "@/lib/data/queries";
import { isAdTypeEnabled } from "@/lib/deals/ad-type";
import { packageIoInput } from "@/lib/deals/package-lines";
import { generateIoPdfFromDeal } from "@/lib/pdf/io-generator";
import { ioToSaved } from "@/lib/pdf/io-terms";
import { revealAdvertiserContact, revealPublisherContact, withProfileParties } from "@/lib/relay/io-contact";
import { isShowsAdmin } from "@/lib/shows/can-edit-show";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { BrandProfile, ShowProfile } from "@/lib/data/types";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const deal = await getWave12DealById(id);
  if (!deal) return NextResponse.json({ error: "Deal not found" }, { status: 404 });
  const dealAdType = (deal as { ad_type?: string | null }).ad_type ?? "host_read";
  if (!isAdTypeEnabled(dealAdType)) {
    return NextResponse.json({ error: "This ad type is not available." }, { status: 409 });
  }
  const packageDeal = packageIoInput(
    deal as {
      ad_type?: string | null;
      num_episodes?: number | null;
      total_gross?: number | null;
      total_net?: number | null;
      agreed_episode_count?: number | null;
    }
  );
  if (dealAdType === "package" && !packageDeal) {
    return NextResponse.json({ error: "This package cannot be previewed." }, { status: 409 });
  }

  // Ownership check — match either side.
  const [brandProfile, showProfile] = await Promise.all([
    getBrandProfileByUserId(user.id),
    getShowProfileByUserId(user.id),
  ]);
  const ownsAsBrand = brandProfile?.id === deal.brand_profile_id;
  const ownsAsShow = !!deal.show_profile_id && showProfile?.id === deal.show_profile_id;
  if (!ownsAsBrand && !ownsAsShow) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // The show accepted but hasn't onboarded yet — no show_profile to render the
  // IO from. Expected state (deals are created at accept time), so return a
  // clear signal the client can show instead of a generic 500.
  if (!deal.show_profile_id) {
    return NextResponse.json(
      {
        error:
          "IO preview will be available once the show completes onboarding.",
        code: "show_not_onboarded",
      },
      { status: 409 }
    );
  }

  // Pull related entities. Use admin client so RLS doesn't block legitimate
  // cross-party reads (the brand needs to see the show's profile to render
  // the IO and vice versa).
  const [bpRes, spRes, outreach] = await Promise.all([
    supabaseAdmin.from("brand_profiles").select("*").eq("id", deal.brand_profile_id).single(),
    supabaseAdmin.from("show_profiles").select("*").eq("id", deal.show_profile_id).single(),
    getOutreachById(deal.outreach_id),
  ]);
  const bp = bpRes.data;
  const sp = spRes.data;
  if (!bp || !sp || !outreach) {
    return NextResponse.json({ error: "Deal context missing" }, { status: 500 });
  }

  const [brandUserRes, showUserRes, savedIo] = await Promise.all([
    supabaseAdmin
      .from("profiles")
      .select("email")
      .eq("id", (bp as BrandProfile).user_id)
      .single(),
    supabaseAdmin
      .from("profiles")
      .select("email")
      .eq("id", (sp as ShowProfile).user_id)
      .single(),
    getIOByDealId(deal.id),
  ]);
  const brandUser = brandUserRes.data;
  const showUser = showUserRes.data;
  let admin = false;
  try {
    admin = await isShowsAdmin(user.id);
  } catch {
    admin = false;
  }
  const viewDeal = withProfileParties(deal, user.id, {
    brand: ownsAsBrand,
    show: ownsAsShow,
  });
  const rendered = await generateIoPdfFromDeal({
    deal,
    brandProfile: bp as BrandProfile,
    showProfile: sp as ShowProfile,
    outreach,
    brandSigningEmail: (brandUser?.email as string) ?? "",
    showSigningEmail: (showUser?.email as string) ?? "",
    saved: savedIo ? ioToSaved(savedIo) : undefined,
    showContactVisible: revealPublisherContact(viewDeal, user.id, admin),
    brandContactVisible: revealAdvertiserContact(viewDeal, user.id, admin),
    ...(packageDeal ? { packageDeal } : {}),
  });

  return new NextResponse(new Uint8Array(rendered.pdfBuffer), {
    status: 200,
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${rendered.ioNumber}.pdf"`,
      "Cache-Control": "private, max-age=60",
    },
  });
}
