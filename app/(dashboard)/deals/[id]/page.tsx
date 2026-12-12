// Dispatcher: Wave-12 (outreach-driven) deals get the new sign-flow UI;
// legacy deals fall back to the original edit form so older data stays usable.

import { notFound } from "next/navigation";
import {
  getAuthenticatedUser,
  getBrandProfileByUserId,
  getOutreachById,
  getShowProfileByUserId,
  getWave12DealById,
} from "@/lib/data/queries";
import { supabaseAdmin } from "@/lib/supabase/admin";
import LegacyDealClient from "./legacy-client";
import Wave12DealClient from "@/components/deals/Wave12DealClient";
import { listMakeGoodsFailSoft } from "@/lib/make-goods/propose";
import { buildTrackingLink } from "@/lib/io/tracking-link";
import { buildShowNotesBlurb } from "@/lib/io/show-notes";
import { computeApplicationFeeCents } from "@/lib/stripe/payment-intent";
import { getDealSetupSecret } from "@/lib/deals/payment-secrets";
import { getPlan, type PlanId } from "@/lib/billing/plans";
import { isMissingAchColumn } from "@/lib/payments/ach-schema";
import type { DealPaymentView } from "@/components/deals/PaymentStatusList";
import type { BrandProfile, ShowProfile } from "@/lib/data/types";

interface PageProps {
  params: Promise<{ id: string }>;
}

function episodeChargeForBrand(
  showProfile: { audience_size?: number | string | null } | null,
  agreedCpm: number,
  feePercentage: number
): {
  grossCents: number;
  feeCents: number;
  chargedCents: number;
  feePercentage: number;
} | null {
  const audience = Number(showProfile?.audience_size ?? 0);
  if (!Number.isFinite(audience) || audience <= 0 || !(agreedCpm > 0)) return null;
  if (!Number.isFinite(feePercentage) || feePercentage < 0 || feePercentage > 1) {
    return null;
  }

  // Same cents rounding as generateIoPdfFromDeal, then the same fee the
  // charge path adds on top.
  const grossDollars = Math.round((audience / 1000) * agreedCpm * 100) / 100;
  const grossCents = Math.round(grossDollars * 100);
  if (grossCents <= 0) return null;
  const feeCents = computeApplicationFeeCents(grossCents, feePercentage);
  return {
    grossCents,
    feeCents,
    chargedCents: grossCents + feeCents,
    feePercentage,
  };
}

const PAYMENT_COLUMNS =
  "status,payment_method_type,charged_at,settled_at,returned_at,io_line_item_id,amount_charged_cents,gross_amount_cents";
const PAYMENT_COLUMNS_CARD =
  "status,charged_at,io_line_item_id,amount_charged_cents,gross_amount_cents";

async function loadDealPayments(dealId: string): Promise<DealPaymentView[]> {
  try {
    const first = await supabaseAdmin
      .from("payments")
      .select(PAYMENT_COLUMNS)
      .eq("deal_id", dealId)
      .order("charged_at", { ascending: true });
    let rows = first.data as DealPaymentView[] | null;
    let error = first.error;
    if (isMissingAchColumn(error)) {
      const retry = await supabaseAdmin
        .from("payments")
        .select(PAYMENT_COLUMNS_CARD)
        .eq("deal_id", dealId)
        .order("charged_at", { ascending: true });
      rows = (retry.data as DealPaymentView[] | null)?.map((row) => ({
        ...row,
        payment_method_type: "card",
        settled_at: null,
        returned_at: null,
      })) ?? null;
      error = retry.error;
    }
    if (error || !rows) return [];
    return rows.map((row) => ({
      status: row.status ?? null,
      payment_method_type:
        row.payment_method_type === "us_bank_account" ? "us_bank_account" : "card",
      charged_at: row.charged_at ?? null,
      settled_at: row.settled_at ?? null,
      returned_at: row.returned_at ?? null,
      io_line_item_id: row.io_line_item_id ?? null,
      amount_charged_cents: row.amount_charged_cents ?? null,
      gross_amount_cents: row.gross_amount_cents ?? null,
    }));
  } catch {
    return [];
  }
}

async function bankColumnAvailable(dealId: string): Promise<boolean> {
  try {
    const probe = await supabaseAdmin
      .from("deals")
      .select("payment_method_type")
      .eq("id", dealId)
      .maybeSingle();
    return !probe.error;
  } catch {
    return false;
  }
}

function brandDisplayName(bp: Partial<BrandProfile> | null): string {
  if (!bp) return "Brand";
  if (bp.brand_identity) {
    return bp.brand_identity.split(/[.,—–-]/)[0]?.trim() || bp.brand_identity;
  }
  if (bp.brand_website) {
    return bp.brand_website.replace(/^https?:\/\/(www\.)?/, "").split("/")[0];
  }
  return "Brand";
}

export default async function DealDetailPage({ params }: PageProps) {
  const { id } = await params;
  const user = await getAuthenticatedUser();
  if (!user) notFound();

  // Try the Wave 12 path first — most new deals will land here.
  const wave12 = await getWave12DealById(id);
  if (wave12 && wave12.outreach_id) {
    const [brandProfile, showProfile] = await Promise.all([
      getBrandProfileByUserId(user.id),
      getShowProfileByUserId(user.id),
    ]);
    const ownsAsBrand = brandProfile?.id === wave12.brand_profile_id;
    const ownsAsShow = showProfile?.id === wave12.show_profile_id;
    if (!ownsAsBrand && !ownsAsShow) notFound();

    const [bpRes, spRes, outreach, feeRes] = await Promise.all([
      supabaseAdmin
        .from("brand_profiles")
        .select("brand_identity, brand_website")
        .eq("id", wave12.brand_profile_id)
        .single(),
      supabaseAdmin
        .from("show_profiles")
        .select("show_name, audience_size")
        .eq("id", wave12.show_profile_id)
        .single(),
      getOutreachById(wave12.outreach_id),
      ownsAsBrand
        ? supabaseAdmin
            .from("profiles")
            .select("platform_fee_percentage,plan,email,full_name,company_name")
            .eq("id", user.id)
            .maybeSingle<{
              platform_fee_percentage: number | string | null;
              plan: string | null;
              email: string | null;
              full_name: string | null;
              company_name: string | null;
            }>()
        : Promise.resolve({ data: null }),
    ]);
    const bp = bpRes.data;
    const sp = spRes.data;
    const showName =
      (sp as ShowProfile | null)?.show_name ?? outreach?.show_name ?? "Show";
    const brandName = brandDisplayName(bp as Partial<BrandProfile> | null);
    // Tracking link is generated on read — never persisted. Null when the brand
    // has no website on file, in which case the client renders nothing.
    const trackingLink = buildTrackingLink({
      brandWebsite: (bp as Partial<BrandProfile> | null)?.brand_website,
      dealId: wave12.id,
      showName,
    });
    // Show-notes blurb is likewise generated on read — it stitches the SAVED
    // promo code (Layer A) and the tracking link (Layer B) into one copy-paste
    // string. router.refresh() after a promo save re-derives it automatically.
    const showNotesBlurb = buildShowNotesBlurb({
      brandName,
      promoCode: wave12.promo_code,
      trackingLink,
    });
    const onBank = wave12.payment_method_type === "us_bank_account";
    let feePercentage = Number(feeRes.data?.platform_fee_percentage);
    let bankFeePercentage: number | null = null;
    if (ownsAsBrand && feeRes.data?.plan) {
      try {
        bankFeePercentage = getPlan(feeRes.data.plan as PlanId).bankFeePercentage;
      } catch {
        bankFeePercentage = null;
      }
    }
    if (onBank) {
      feePercentage = bankFeePercentage ?? Number.NaN;
    }
    const episodeCharge = ownsAsBrand
      ? episodeChargeForBrand(sp, wave12.agreed_cpm, feePercentage)
      : null;
    const [makeGoods, payments, bankAvailable] = await Promise.all([
      listMakeGoodsFailSoft(wave12.id),
      loadDealPayments(wave12.id),
      ownsAsBrand ? bankColumnAvailable(wave12.id) : Promise.resolve(false),
    ]);
    const cardFeePercentage = Number(feeRes.data?.platform_fee_percentage);
    const payerName = ownsAsBrand
      ? feeRes.data?.company_name || feeRes.data?.full_name || brandName
      : null;
    const payerEmail = ownsAsBrand ? feeRes.data?.email ?? user.email ?? null : null;
    return (
      <Wave12DealClient
        deal={{ ...wave12, setup_intent_client_secret: ownsAsBrand ? await getDealSetupSecret(wave12.id) : null }}
        showName={showName}
        brandName={brandName}
        viewerRole={ownsAsBrand ? "brand" : "show"}
        trackingLink={trackingLink}
        showNotesBlurb={showNotesBlurb}
        episodeCharge={episodeCharge}
        makeGoods={makeGoods}
        bankAvailable={bankAvailable}
        cardFeePercentage={ownsAsBrand && Number.isFinite(cardFeePercentage) ? cardFeePercentage : null}
        bankFeePercentage={ownsAsBrand ? bankFeePercentage : null}
        payerName={payerName}
        payerEmail={payerEmail}
        payments={payments}
      />
    );
  }

  // Legacy fall-through.
  return <LegacyDealClient dealId={id} />;
}
