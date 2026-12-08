// Deal ad type. host_read is the default. package bills one verified read
// at a time. impression is named and refused everywhere a caller could set it.

import { supabaseAdmin } from "@/lib/supabase/admin";

export const AD_TYPES = ["host_read", "package", "impression"] as const;

export type AdType = (typeof AD_TYPES)[number];

export const DEFAULT_AD_TYPE: AdType = "host_read";

export const ENABLED_AD_TYPES = ["host_read", "package"] as const;

export type EnabledAdType = (typeof ENABLED_AD_TYPES)[number];

const NOT_AVAILABLE = "This ad type is not available.";
const FROZEN = "The ad type cannot change after the IO is sent.";
const NOT_FOUND = "Deal not found.";
const SAVE_FAILED = "Could not save the ad type.";

export function isAdType(value: unknown): value is AdType {
  return typeof value === "string" && (AD_TYPES as readonly string[]).includes(value);
}

export function isAdTypeEnabled(value: unknown): value is EnabledAdType {
  return typeof value === "string" && (ENABLED_AD_TYPES as readonly string[]).includes(value);
}

/** True when a deals select failed because ad_type is not on the table yet. */
export function isMissingAdTypeColumn(
  error: { code?: string; message?: string } | null | undefined
): boolean {
  if (!error) return false;
  const message = error.message ?? "";
  if (error.code === "42703") return /ad_type/i.test(message) || message.length === 0;
  if (error.code === "PGRST204") return /ad_type/i.test(message);
  return /ad_type/i.test(message) && /does not exist|schema cache/i.test(message);
}

export function adTypeLabel(adType: AdType): string {
  if (adType === "package") return "Package";
  if (adType === "impression") return "Impression";
  return "Host read";
}

export type SetDealAdTypeResult = { ok: true } | { ok: false; error: string };

interface DealGateRow {
  id: string;
  status: string | null;
  docusign_envelope_id: string | null;
}

interface IoGateRow {
  sent_at: string | null;
  status: string | null;
}

function ioIsSent(row: IoGateRow): boolean {
  return row.sent_at != null || (row.status != null && row.status !== "draft");
}

/**
 * Server-only write. Refuses a type that is not enabled, and refuses once
 * the IO has been sent. Returns a result. Does not throw database text.
 */
export async function setDealAdType(
  dealId: string,
  adType: AdType
): Promise<SetDealAdTypeResult> {
  if (!isAdTypeEnabled(adType)) {
    return { ok: false, error: NOT_AVAILABLE };
  }

  try {
    const { data: deal, error: dealError } = await supabaseAdmin
      .from("deals")
      .select("id,status,docusign_envelope_id")
      .eq("id", dealId)
      .maybeSingle<DealGateRow>();
    if (dealError || !deal) {
      return { ok: false, error: NOT_FOUND };
    }
    if (deal.docusign_envelope_id || deal.status !== "planning") {
      return { ok: false, error: FROZEN };
    }

    const { data: orders, error: ioError } = await supabaseAdmin
      .from("insertion_orders")
      .select("sent_at,status")
      .eq("deal_id", dealId);
    if (ioError) {
      return { ok: false, error: SAVE_FAILED };
    }
    if ((orders as IoGateRow[] | null)?.some(ioIsSent)) {
      return { ok: false, error: FROZEN };
    }

    const { error: updateError } = await supabaseAdmin
      .from("deals")
      .update({ ad_type: adType })
      .eq("id", dealId);
    if (updateError) {
      return { ok: false, error: SAVE_FAILED };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: SAVE_FAILED };
  }
}
