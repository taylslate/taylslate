// POST /api/deals/[id]/send-to-docusign
// Brand (planning): generates the IO PDF, creates a DocuSign envelope with the
// brand as routingOrder=1 and the show as routingOrder=2, then returns a
// recipient-view URL the client redirects to. Idempotent on the envelope side
// — if the deal already has an envelope, we reuse it and just refresh the URL.
//
// Show (brand_signed): envelope already exists. Returns a recipient-view URL
// for the publisher (routingOrder=2). No PDF, no new envelope, no deal writes.

import { NextRequest, NextResponse, after } from "next/server";
import { isBrandProfileManaged } from "@/lib/accounts/managed";
import { getAuthEmail } from "@/lib/auth/auth-email";
import {
  getAuthenticatedUser,
  getBrandProfileByUserId,
  getIOByDealId,
  getOutreachById,
  getShowProfileByUserId,
  getWave12DealById,
  updateWave12Deal,
} from "@/lib/data/queries";
import { isAdTypeEnabled } from "@/lib/deals/ad-type";
import { packageIoInput } from "@/lib/deals/package-lines";
import { generateIoPdfFromDeal } from "@/lib/pdf/io-generator";
import { ioToSaved } from "@/lib/pdf/io-terms";
import { persistIoForDeal } from "@/lib/io/persist-io";
import {
  createEnvelope,
  getBrandSigningUrl,
  getShowSigningUrl,
  verifyEnvelopeTabsPlaced,
} from "@/lib/docusign/envelope";
import { logEvent } from "@/lib/data/events";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type { BrandProfile, ShowProfile } from "@/lib/data/types";

// Give the post-response after() tab-placement check (bounded ~8s + a Supabase
// insert) headroom before Vercel tears the invocation down, so the
// io.tabs_unverified tripwire isn't dropped near a timeout. Effective cap still
// depends on the Vercel plan (Hobby caps at 10s; Pro honors this).
export const maxDuration = 30;

function siteOrigin(req: NextRequest): string {
  const envOrigin = process.env.NEXT_PUBLIC_SITE_URL;
  if (envOrigin) return envOrigin.replace(/\/$/, "");
  return new URL(req.url).origin;
}

const MANAGED_BLOCK =
  "This brand is a managed account. Taylslate does not send a DocuSign envelope for it.";

async function managedBlock(brandProfileId: string | null): Promise<NextResponse | null> {
  if (!(await isBrandProfileManaged(brandProfileId))) return null;
  return NextResponse.json({ error: MANAGED_BLOCK }, { status: 409 });
}

function brandDisplayName(bp: BrandProfile, fallback: string): string {
  if (bp.brand_identity) {
    return bp.brand_identity.split(/[.,—–-]/)[0]?.trim() || bp.brand_identity;
  }
  if (bp.brand_website) {
    return bp.brand_website.replace(/^https?:\/\/(www\.)?/, "").split("/")[0];
  }
  return fallback;
}

export async function POST(
  request: NextRequest,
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
  const packageDeal = packageIoInput(deal as { ad_type?: string | null; num_episodes?: number | null; total_gross?: number | null; total_net?: number | null; agreed_episode_count?: number | null });
  if (dealAdType === "package" && !packageDeal) {
    return NextResponse.json({ error: "This package cannot be sent." }, { status: 409 });
  }

  // Show countersignature: envelope already exists (brand signed first). Mint a
  // recipient-view URL for the publisher — same helper pattern as the brand
  // path, targeted at routing-order 2. No PDF, no new envelope, no deal writes;
  // the Connect webhook remains the only writer for show_signed_at / PDFs.
  if (deal.status === "brand_signed") {
    const showProfile = await getShowProfileByUserId(user.id);
    if (showProfile && showProfile.id === deal.show_profile_id) {
      if (!deal.docusign_envelope_id) {
        return NextResponse.json(
          { error: "No DocuSign envelope on this deal" },
          { status: 409 }
        );
      }
      const blocked = await managedBlock(deal.brand_profile_id);
      if (blocked) return blocked;
      try {
        const signing = await getShowSigningUrl({
          envelopeId: deal.docusign_envelope_id,
          signer: {
            name:
              user.user_metadata?.full_name ??
              showProfile.show_name ??
              user.email ??
              "Publisher",
            email: user.email ?? "",
            clientUserId: "show",
          },
          returnUrl: `${siteOrigin(request)}/api/deals/${deal.id}/docusign-return`,
        });
        return NextResponse.json({
          signing_url: signing.url,
          envelope_id: deal.docusign_envelope_id,
        });
      } catch (err) {
        console.error("[send-to-docusign] show signing url failed:", err instanceof Error ? err.message : "Unknown error");
        return NextResponse.json({ error: "Could not generate the signing link." }, { status: 502 });
      }
    }
  }

  const brandProfile = await getBrandProfileByUserId(user.id);
  if (!brandProfile || brandProfile.id !== deal.brand_profile_id) {
    // Show owners hitting a non-countersign status own the deal but can't
    // start brand signing — 409 (wrong state), not 403 (stranger).
    const showProfile = await getShowProfileByUserId(user.id);
    if (showProfile && showProfile.id === deal.show_profile_id) {
      return NextResponse.json(
        { error: `Cannot send for signature in status ${deal.status}` },
        { status: 409 }
      );
    }
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }
  const blocked = await managedBlock(deal.brand_profile_id);
  if (blocked) return blocked;
  // planning: first send. io_sent: envelope already created; refresh the
  // signing URL without treating a blocked or abandoned attempt as unsent.
  if (deal.status !== "planning" && deal.status !== "io_sent") {
    return NextResponse.json(
      { error: `Cannot send for signature in status ${deal.status}` },
      { status: 409 }
    );
  }

  const outreach = await getOutreachById(deal.outreach_id);
  if (!outreach) {
    return NextResponse.json({ error: "Outreach missing" }, { status: 500 });
  }

  // The show accepted but hasn't finished onboarding yet, so there's no
  // show_profile to sign the IO. This is expected (deals are created at accept
  // time) — surface a clear, actionable state, not a 500. show_profile_id is
  // backfilled the moment the show completes onboarding.
  if (!deal.show_profile_id) {
    return NextResponse.json(
      {
        error:
          "This show hasn't finished setting up their account yet. You'll be able to send the IO for signature once they complete onboarding.",
        code: "show_not_onboarded",
      },
      { status: 409 }
    );
  }

  const { data: sp } = await supabaseAdmin
    .from("show_profiles")
    .select("*")
    .eq("id", deal.show_profile_id)
    .single();
  if (!sp) {
    return NextResponse.json({ error: "Show profile missing" }, { status: 500 });
  }
  const showUserId = (sp as ShowProfile).user_id;
  const [{ data: showUser }, showLoginEmail] = await Promise.all([
    supabaseAdmin.from("profiles").select("full_name").eq("id", showUserId).single(),
    getAuthEmail(showUserId),
  ]);

  const brandName = brandDisplayName(brandProfile, user.email ?? "Advertiser");
  const showName = (sp as ShowProfile).show_name ?? outreach.show_name;
  const brandSigningEmail = user.email ?? "";
  const showSigningEmail = showLoginEmail || outreach.sent_to_email;

  // Generate the IO PDF — also fires io.generated event. A saved order
  // supplies the negotiated terms and lines; otherwise the deal defaults stand.
  const savedIo = await getIOByDealId(deal.id);
  const rendered = await generateIoPdfFromDeal({
    deal,
    brandProfile,
    showProfile: sp as ShowProfile,
    outreach,
    brandSigningEmail,
    showSigningEmail,
    saved: savedIo ? ioToSaved(savedIo) : undefined,
    ...(packageDeal ? { packageDeal } : {}),
  });
  await logEvent({
    eventType: "io.generated",
    entityType: "deal",
    entityId: deal.id,
    actorId: user.id,
    payload: {
      io_number: rendered.ioNumber,
      total_gross: rendered.totalGross,
      total_net: rendered.totalNet,
      post_dates: rendered.postDates,
    },
  });

  // Persist the IO record BEFORE any envelope work — you cannot sign a
  // document that has no database record. Runs on the resume path too, so a
  // re-send heals deals whose envelope predates this persistence (idempotent
  // for healthy deals: existing row with matching count is a no-op). A
  // failure here aborts the send: no envelope, no signing URL.
  try {
    await persistIoForDeal({
      dealId: deal.id,
      rendered,
      contacts: {
        advertiserName: brandName,
        advertiserContactEmail: brandSigningEmail || null,
        publisherName: showName,
        publisherContactName: (showUser?.full_name as string) ?? showName,
        publisherContactEmail: showSigningEmail,
      },
      actorId: user.id,
      source: "send_to_docusign",
    });
  } catch (err) {
    console.error("[send-to-docusign] IO persistence failed:", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Could not record the insertion order." }, { status: 500 });
  }

  let envelopeId = deal.docusign_envelope_id ?? null;
  if (!envelopeId) {
    try {
      const env = await createEnvelope({
        pdfBuffer: rendered.pdfBuffer,
        documentName: `${rendered.ioNumber}.pdf`,
        emailSubject: `${brandName} x ${showName} — IO for signature`,
        brand: { name: user.user_metadata?.full_name ?? brandName, email: brandSigningEmail },
        show: { name: (showUser?.full_name as string) ?? showName, email: showSigningEmail },
      });
      envelopeId = env.envelopeId;
      await updateWave12Deal(deal.id, {
        docusign_envelope_id: envelopeId,
        status: "io_sent",
      });
      await logEvent({
        eventType: "io.sent_for_signature",
        entityType: "deal",
        entityId: deal.id,
        actorId: user.id,
        payload: { envelope_id: envelopeId, io_number: rendered.ioNumber },
      });
    } catch (err) {
      console.error("[send-to-docusign] envelope create failed:", err instanceof Error ? err.message : "Unknown error");
      return NextResponse.json({ error: "Could not reach DocuSign." }, { status: 502 });
    }
  }

  // Log-only anchor-tab backstop — runs for BOTH freshly-created and reused
  // envelopes (a reused envelope could predate the anchor fix, or a future
  // regression could ship tabless envelopes; either way we want the tripwire).
  // Runs AFTER the response (Next `after()`), so the signer's happy path is
  // byte-for-byte unchanged — no added latency, no new failure path, never voids.
  // On unresolved anchors it writes an `io.tabs_unverified` row to domain_events
  // (keyed to the deal) plus a console.error. verifyEnvelopeTabsPlaced never
  // throws and is time-bounded. Registering after() is itself wrapped so a runtime
  // without waitUntil can't turn a successful send into an error.
  const envelopeIdForCheck = envelopeId;
  try {
    after(async () => {
      const tabCheck = await verifyEnvelopeTabsPlaced(envelopeIdForCheck);
      if (!tabCheck.ok) {
        console.error(
          `[send-to-docusign] anchor tab placement UNVERIFIED for envelope ${envelopeIdForCheck} (deal ${deal.id}) — missing=[${tabCheck.missing.join(",")}] error=${tabCheck.error ?? "none"}`
        );
        await logEvent({
          eventType: "io.tabs_unverified",
          entityType: "deal",
          entityId: deal.id,
          actorId: user.id,
          payload: {
            envelope_id: envelopeIdForCheck,
            io_number: rendered.ioNumber,
            missing_recipients: tabCheck.missing,
            error: tabCheck.error ?? null,
          },
        });
      }
    });
  } catch (scheduleErr) {
    console.error(
      `[send-to-docusign] could not schedule tab-placement check for ${envelopeIdForCheck}:`,
      scheduleErr instanceof Error ? scheduleErr.message : scheduleErr
    );
  }

  // Generate brand signing URL. Returns to the deal page after signing.
  try {
    const signing = await getBrandSigningUrl({
      envelopeId,
      signer: {
        name: user.user_metadata?.full_name ?? brandName,
        email: brandSigningEmail,
        clientUserId: "brand",
      },
      returnUrl: `${siteOrigin(request)}/api/deals/${deal.id}/docusign-return`,
    });
    return NextResponse.json({ signing_url: signing.url, envelope_id: envelopeId });
  } catch (err) {
    console.error("[send-to-docusign] signing url failed:", err instanceof Error ? err.message : "Unknown error");
    return NextResponse.json({ error: "Could not generate the signing link." }, { status: 502 });
  }
}
