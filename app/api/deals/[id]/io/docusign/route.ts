// POST /api/deals/[id]/io/docusign
// Legacy package deals only. Outreach deals stay on send-to-docusign.
// The brand signs in DocuSign. The show's verified owner is routing order 2
// and receives DocuSign's own email. No clientUserId is set for the show.

import { NextRequest, NextResponse, after } from "next/server";
import { getAuthEmail } from "@/lib/auth/auth-email";
import { getAuthenticatedUser, updateWave12Deal } from "@/lib/data/queries";
import { logEvent } from "@/lib/data/events";
import { isAdTypeEnabled } from "@/lib/deals/ad-type";
import { NO_VERIFIED_OWNER, cadenceSpacedPostDates, packageIoInput } from "@/lib/deals/package-lines";
import {
  createEnvelope,
  getBrandSigningUrl,
  verifyEnvelopeTabsPlaced,
} from "@/lib/docusign/envelope";
import { dealIoNumber } from "@/lib/io/io-number";
import { persistIoForDeal } from "@/lib/io/persist-io";
import { generateIoPdfFromDeal } from "@/lib/pdf/io-generator";
import { packagePaymentClause } from "@/lib/pdf/io-terms";
import { enforceLegacyIoDocusign } from "@/lib/security/rate-limit";
import { supabaseAdmin } from "@/lib/supabase/admin";
import type {
  BrandProfile,
  Placement,
  ShowEpisodeCadence,
  ShowProfile,
  Wave12Deal,
  Wave12DealStatus,
} from "@/lib/data/types";

export const maxDuration = 30;
export const runtime = "nodejs";

const NOT_FOUND = "Not found";
const DRAFT_BLOCKED = "A draft IO for this deal cannot be replaced.";
const EDIT_BLOCKED =
  "This draft has dates or terms that differ from the package. Send the IO by email, or clear those edits first.";
const NOT_AVAILABLE = "This ad type is not available.";
const NOT_PACKAGE = "DocuSign from this page is only for a package buy.";
const ALREADY_SENT = "This IO was already sent.";
const MANAGED_BLOCK =
  "This brand is a managed account. Taylslate does not send a DocuSign envelope for it.";
const CADENCES: readonly ShowEpisodeCadence[] = [
  "daily",
  "multiple_weekly",
  "weekly",
  "biweekly",
  "monthly",
  "irregular",
];

interface LegacyDealRow {
  id: string;
  brand_id: string | null;
  show_id: string | null;
  outreach_id: string | null;
  ad_type: string | null;
  status: string | null;
  docusign_envelope_id: string | null;
  num_episodes: number | null;
  placement: string | null;
  flight_start: string | null;
  flight_end: string | null;
  total_gross: number | null;
  total_net: number | null;
  agreed_episode_count: number | null;
  agreed_placement: string | null;
  agreed_flight_start: string | null;
  agreed_flight_end: string | null;
}

interface ShowRow {
  id: string;
  name: string | null;
  platform: string | null;
  episode_cadence: string | null;
  ownership_status: string | null;
}

function siteOrigin(req: NextRequest): string {
  const envOrigin = process.env.NEXT_PUBLIC_SITE_URL;
  if (envOrigin) return envOrigin.replace(/\/$/, "");
  return new URL(req.url).origin;
}

function notFound() {
  return NextResponse.json({ error: NOT_FOUND }, { status: 404 });
}

function cadenceOf(value: string | null | undefined): ShowEpisodeCadence {
  return CADENCES.includes(value as ShowEpisodeCadence) ? (value as ShowEpisodeCadence) : "weekly";
}

function showProfileFromShow(show: ShowRow, ownerId: string): ShowProfile {
  return {
    id: show.id,
    user_id: ownerId,
    show_name: show.name ?? "Publisher",
    platform: show.platform === "youtube" ? "youtube" : "podcast",
    episode_cadence: cadenceOf(show.episode_cadence),
    audience_size: null,
    ad_read_types: ["personal_experience"],
    created_at: "",
    updated_at: "",
  };
}

function waveDeal(deal: LegacyDealRow, reads: number): Wave12Deal {
  const placement = (deal.agreed_placement || deal.placement || "mid-roll") as Placement;
  return {
    id: deal.id,
    outreach_id: "",
    brand_profile_id: "",
    show_profile_id: null,
    status: (deal.status ?? "planning") as Wave12DealStatus,
    agreed_cpm: 0,
    agreed_episode_count: reads,
    agreed_placement: placement,
    agreed_flight_start: deal.flight_start || deal.agreed_flight_start || "",
    agreed_flight_end: deal.flight_end || deal.agreed_flight_end || "",
    docusign_envelope_id: deal.docusign_envelope_id,
    created_at: "",
    updated_at: "",
  };
}

async function loadDeal(id: string): Promise<LegacyDealRow | null> {
  const { data, error } = await supabaseAdmin.from("deals").select("*").eq("id", id).maybeSingle();
  if (error || !data) return null;
  return data as LegacyDealRow;
}

async function ioAlreadySent(dealId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("insertion_orders")
    .select("sent_at,status")
    .eq("deal_id", dealId);
  if (error) return true;
  return (data ?? []).some(
    (row) => row.sent_at != null || (row.status != null && row.status !== "draft")
  );
}

async function verifiedOwner(showId: string): Promise<{ userId: string; email: string; name: string } | null> {
  const { data: show, error: showError } = await supabaseAdmin
    .from("shows")
    .select("id,name,ownership_status")
    .eq("id", showId)
    .maybeSingle<Pick<ShowRow, "id" | "name" | "ownership_status">>();
  if (showError || !show || show.ownership_status !== "verified") return null;

  const { data: proof, error: proofError } = await supabaseAdmin
    .from("show_ownership_proofs")
    .select("user_id,status")
    .eq("show_id", showId)
    .eq("status", "verified")
    .maybeSingle<{ user_id: string | null; status: string | null }>();
  if (proofError || !proof?.user_id || proof.status !== "verified") return null;

  const email = await getAuthEmail(proof.user_id);
  if (!email) return null;
  const { data: profile } = await supabaseAdmin
    .from("profiles")
    .select("full_name,company_name")
    .eq("id", proof.user_id)
    .maybeSingle<{ full_name: string | null; company_name: string | null }>();
  const name = profile?.full_name?.trim() || profile?.company_name?.trim() || show.name || "Publisher";
  return { userId: proof.user_id, email, name };
}

interface DraftOrder {
  id: string;
  io_number?: string | null;
  sent_at?: string | null;
  status?: string | null;
  payment_terms?: string | null;
  signed_at?: string | null;
}

interface DraftLine {
  id?: string | null;
  verified?: boolean | null;
  post_date?: string | null;
}

function isDraftOrder(row: DraftOrder): boolean {
  return row.sent_at == null && (row.status == null || row.status === "draft");
}

async function loadDealOrders(dealId: string): Promise<DraftOrder[] | null> {
  const { data, error } = await supabaseAdmin
    .from("insertion_orders")
    .select("id,io_number,sent_at,status,payment_terms,signed_at")
    .eq("deal_id", dealId);
  if (error) return null;
  return (data ?? []) as DraftOrder[];
}

async function linesForIo(ioId: string): Promise<DraftLine[] | null> {
  const { data, error } = await supabaseAdmin
    .from("io_line_items")
    .select("id,verified,post_date")
    .eq("io_id", ioId);
  if (error) return null;
  return (data ?? []) as DraftLine[];
}

async function ioHasPayment(lineIds: string[]): Promise<"yes" | "no" | "error"> {
  if (lineIds.length === 0) return "no";
  const { data, error } = await supabaseAdmin
    .from("payments")
    .select("id")
    .in("io_line_item_id", lineIds)
    .limit(1);
  if (error) return "error";
  return (data ?? []).length > 0 ? "yes" : "no";
}

async function ioIsReplaceable(ioId: string): Promise<"yes" | "no" | "error"> {
  const lines = await linesForIo(ioId);
  if (!lines) return "error";
  if (lines.some((line) => line.verified === true)) return "no";
  const ids = lines.map((line) => line.id).filter((id): id is string => typeof id === "string" && id.length > 0);
  const paid = await ioHasPayment(ids);
  if (paid === "error") return "error";
  if (paid === "yes") return "no";
  return "yes";
}

/** A failed envelope leaves the deal-numbered IO sent and with no envelope. Put it back to draft so a retry can continue. */
async function releaseUnenvelopedPackageIo(dealId: string): Promise<boolean> {
  const orders = await loadDealOrders(dealId);
  if (!orders) return false;
  const mine = orders.find((row) => row.io_number === dealIoNumber(dealId));
  if (!mine) return true;
  if (mine.signed_at) return false;
  if (isDraftOrder(mine)) return true;
  const safe = await ioIsReplaceable(mine.id);
  if (safe !== "yes") return false;
  const { error } = await supabaseAdmin
    .from("insertion_orders")
    .update({ status: "draft", sent_at: null })
    .eq("id", mine.id)
    .eq("deal_id", dealId);
  return !error;
}

async function draftEditBlock(
  dealId: string,
  postDates: string[],
  clause: string
): Promise<NextResponse | null> {
  const orders = await loadDealOrders(dealId);
  if (!orders) return NextResponse.json({ error: DRAFT_BLOCKED }, { status: 409 });
  const rebuilt = postDates.map((date) => date.slice(0, 10)).filter(Boolean).sort();
  const packageNumber = dealIoNumber(dealId);
  for (const draft of orders.filter(isDraftOrder)) {
    if (draft.io_number === packageNumber) continue;
    const terms = (draft.payment_terms ?? "").trim();
    if (terms && terms !== clause.trim()) {
      return NextResponse.json({ error: EDIT_BLOCKED }, { status: 409 });
    }
    const lines = await linesForIo(draft.id);
    if (!lines) return NextResponse.json({ error: DRAFT_BLOCKED }, { status: 409 });
    const dates = lines
      .map((line) => (line.post_date ?? "").slice(0, 10))
      .filter(Boolean)
      .sort();
    if (dates.length > 0 && (dates.length !== rebuilt.length || dates.some((date, index) => date !== rebuilt[index]))) {
      return NextResponse.json({ error: EDIT_BLOCKED }, { status: 409 });
    }
  }
  return null;
}

async function deleteReplaceableDrafts(dealId: string): Promise<NextResponse | null> {
  const orders = await loadDealOrders(dealId);
  if (!orders) return NextResponse.json({ error: DRAFT_BLOCKED }, { status: 409 });

  const drafts = orders.filter(isDraftOrder);
  for (const draft of drafts) {
    const safe = await ioIsReplaceable(draft.id);
    if (safe !== "yes") return NextResponse.json({ error: DRAFT_BLOCKED }, { status: 409 });
    const { error: lineDelete } = await supabaseAdmin.from("io_line_items").delete().eq("io_id", draft.id);
    if (lineDelete) return NextResponse.json({ error: DRAFT_BLOCKED }, { status: 409 });
    const { error: ioDelete } = await supabaseAdmin.from("insertion_orders").delete().eq("id", draft.id);
    if (ioDelete) return NextResponse.json({ error: DRAFT_BLOCKED }, { status: 409 });
  }
  return null;
}

async function brandIsManaged(brandId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin
    .from("profiles")
    .select("is_managed")
    .eq("id", brandId)
    .maybeSingle<{ is_managed: boolean | null }>();
  if (error) return true;
  return data?.is_managed === true;
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await params;
  const deal = await loadDeal(id);
  if (!deal || deal.brand_id !== user.id) return notFound();
  if (!deal.show_id) return NextResponse.json({ verified_owner: false });
  const owner = await verifiedOwner(deal.show_id);
  return NextResponse.json({ verified_owner: owner != null });
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const user = await getAuthenticatedUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const { id } = await params;
  const deal = await loadDeal(id);
  if (!deal || deal.brand_id !== user.id) return notFound();

  const limited = await enforceLegacyIoDocusign(user.id);
  if (limited) return limited;

  const adType = deal.ad_type ?? "host_read";
  if (!isAdTypeEnabled(adType)) {
    return NextResponse.json({ error: NOT_AVAILABLE }, { status: 409 });
  }
  if (adType !== "package" || deal.outreach_id) {
    return NextResponse.json({ error: NOT_PACKAGE }, { status: 409 });
  }

  if (!deal.docusign_envelope_id) {
    const released = await releaseUnenvelopedPackageIo(deal.id);
    if (!released) return NextResponse.json({ error: ALREADY_SENT }, { status: 409 });
  }

  const sent = await ioAlreadySent(deal.id);
  const notPlanning = deal.status !== "planning";
  if ((sent || notPlanning) && !deal.docusign_envelope_id) {
    return NextResponse.json({ error: ALREADY_SENT }, { status: 409 });
  }

  if (await brandIsManaged(deal.brand_id ?? "")) {
    return NextResponse.json({ error: MANAGED_BLOCK }, { status: 409 });
  }

  if (!deal.show_id) {
    return NextResponse.json({ error: NO_VERIFIED_OWNER }, { status: 409 });
  }
  const owner = await verifiedOwner(deal.show_id);
  if (!owner) {
    return NextResponse.json({ error: NO_VERIFIED_OWNER }, { status: 409 });
  }

  const { data: show, error: showError } = await supabaseAdmin
    .from("shows")
    .select("id,name,platform,episode_cadence,ownership_status")
    .eq("id", deal.show_id)
    .maybeSingle<ShowRow>();
  if (showError || !show?.name) {
    return NextResponse.json({ error: NO_VERIFIED_OWNER }, { status: 409 });
  }

  const brandEmail = await getAuthEmail(user.id);
  if (!brandEmail) {
    return NextResponse.json({ error: "Could not record the insertion order." }, { status: 500 });
  }
  const { data: brandProfileRow } = await supabaseAdmin
    .from("profiles")
    .select("full_name,company_name")
    .eq("id", user.id)
    .maybeSingle<{ full_name: string | null; company_name: string | null }>();
  const brandName =
    brandProfileRow?.full_name?.trim() || brandProfileRow?.company_name?.trim() || "Advertiser";

  const returnUrl = `${siteOrigin(request)}/api/deals/${deal.id}/docusign-return`;

  if (deal.docusign_envelope_id) {
    try {
      const signing = await getBrandSigningUrl({
        envelopeId: deal.docusign_envelope_id,
        signer: { name: brandName, email: brandEmail, clientUserId: "brand" },
        returnUrl,
      });
      return NextResponse.json({
        signing_url: signing.url,
        envelope_id: deal.docusign_envelope_id,
      });
    } catch {
      return NextResponse.json({ error: "Could not generate the signing link." }, { status: 502 });
    }
  }

  const packageDeal = packageIoInput(deal);
  if (!packageDeal) {
    return NextResponse.json({ error: "This package cannot be sent." }, { status: 409 });
  }

  const brandProfile: BrandProfile = {
    id: user.id,
    user_id: user.id,
    brand_name: brandName,
    created_at: "",
    updated_at: "",
  };

  let rendered;
  try {
    rendered = await generateIoPdfFromDeal({
      deal: waveDeal(deal, packageDeal.reads),
      brandProfile,
      showProfile: showProfileFromShow(show, owner.userId),
      brandSigningEmail: brandEmail,
      showSigningEmail: owner.email,
      packageDeal,
    });
  } catch {
    return NextResponse.json({ error: "Could not record the insertion order." }, { status: 500 });
  }

  const edited = await draftEditBlock(
    deal.id,
    cadenceSpacedPostDates(
      deal.flight_start || deal.agreed_flight_start || "",
      packageDeal.reads,
      show.episode_cadence
    ),
    packagePaymentClause(packageDeal.totalCents, packageDeal.reads)
  );
  if (edited) return edited;

  const draftBlock = await deleteReplaceableDrafts(deal.id);
  if (draftBlock) return draftBlock;

  try {
    await persistIoForDeal({
      dealId: deal.id,
      rendered,
      contacts: {
        advertiserName: brandName,
        advertiserContactEmail: brandEmail,
        publisherName: show.name,
        publisherContactName: owner.name,
        publisherContactEmail: owner.email,
      },
      actorId: user.id,
      source: "legacy_package_docusign",
    });
  } catch {
    return NextResponse.json({ error: "Could not record the insertion order." }, { status: 500 });
  }

  const raced = await deleteReplaceableDrafts(deal.id);
  if (raced) {
    await releaseUnenvelopedPackageIo(deal.id);
    return raced;
  }

  let envelopeId: string;
  try {
    const env = await createEnvelope({
      pdfBuffer: rendered.pdfBuffer,
      documentName: `${rendered.ioNumber}.pdf`,
      emailSubject: `${brandName} x ${show.name}: IO for signature`,
      brand: { name: brandName, email: brandEmail },
      show: { name: owner.name, email: owner.email },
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
  } catch {
    await releaseUnenvelopedPackageIo(deal.id);
    return NextResponse.json({ error: "Could not reach DocuSign." }, { status: 502 });
  }

  const envelopeIdForCheck = envelopeId;
  try {
    after(async () => {
      const tabCheck = await verifyEnvelopeTabsPlaced(envelopeIdForCheck);
      if (!tabCheck.ok) {
        console.error(
          `[io/docusign] anchor tab placement unverified for envelope ${envelopeIdForCheck}`
        );
        await logEvent({
          eventType: "io.tabs_unverified",
          entityType: "deal",
          entityId: deal.id,
          actorId: user.id,
          payload: {
            envelope_id: envelopeIdForCheck,
            io_number: rendered.ioNumber,
            missing: tabCheck.missing,
          },
        });
      }
    });
  } catch {
    // A runtime without after() must not turn a sent envelope into an error.
  }

  try {
    const signing = await getBrandSigningUrl({
      envelopeId,
      signer: { name: brandName, email: brandEmail, clientUserId: "brand" },
      returnUrl,
    });
    return NextResponse.json({ signing_url: signing.url, envelope_id: envelopeId });
  } catch {
    return NextResponse.json({ error: "Could not generate the signing link." }, { status: 502 });
  }
}
