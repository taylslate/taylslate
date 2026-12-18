// Stored transcript, match judgment, and human review for one IO line.
// Column names match public.airchecks (migrations 038, 039, 040, and 080).
// A match is data only. review_decision confirmed is set only after the
// existing charge path succeeds. rejected does not charge.

export type AircheckStatus = "pending" | "transcribed" | "failed";

export type AircheckMatchResult = "matched" | "not_matched" | "skipped";

/** Completed human decision. Null until confirm's charge succeeds or the line is rejected. */
export type AircheckReviewDecision = "confirmed" | "rejected";

/** Whether one buy field showed up in the transcript. */
export type AircheckFieldCheck = "found" | "missing";

export interface AircheckMatchEvidence {
  excerpt: string | null;
  /** Set when the row was skipped. Null when the transcript was judged. */
  reason: string | null;
  brand: AircheckFieldCheck;
  code_or_url: AircheckFieldCheck;
  position: AircheckFieldCheck;
  /** No IO column stores read length, so this stays missing. */
  length: AircheckFieldCheck;
}

export interface AircheckRow {
  id: string;
  io_line_item_id: string;
  episode_identifier: string | null;
  audio_url: string | null;
  transcript_text: string | null;
  provider: string | null;
  status: AircheckStatus;
  error: string | null;
  match_result: AircheckMatchResult | null;
  match_evidence: AircheckMatchEvidence | null;
  matched_at: string | null;
  review_decision: AircheckReviewDecision | null;
  review_reason: string | null;
  /** Internal admin email. */
  decided_by: string | null;
  decided_at: string | null;
  /** Set when confirm's charge failed. The decision stays unconfirmed. */
  charge_error: string | null;
  /** Set while a confirm or reject holds the row. Migration 080. */
  confirm_claimed_at?: string | null;
  /** Internal admin email that holds confirm_claimed_at. */
  confirm_claimed_by?: string | null;
  created_at: string;
  updated_at: string;
  /** Timestamped transcript pieces. Null until an automated transcription run stores them. */
  transcript_segments?: AircheckSegment[] | null;
  duration_seconds?: number | null;
  audio_minutes?: number | null;
  estimated_cost_usd?: number | null;
  window_start?: string | null;
  window_end?: string | null;
  /** True after a match judgment. A person still confirms before any charge. */
  ready_for_review?: boolean;
  confidence?: number | null;
  ad_start_seconds?: number | null;
  ad_end_seconds?: number | null;
  match_reasons?: string[] | null;
}

/** One timestamped piece of a transcript. */
export interface AircheckSegment {
  start_seconds: number;
  end_seconds: number;
  text: string;
}

/** What the review screen shows for one IO line. No transcript body. */
export interface AircheckReviewView {
  ioLineItemId: string;
  showName: string;
  advertiserName: string | null;
  brandName: string | null;
  promoCode: string | null;
  url: string | null;
  placement: string | null;
  hasAircheck: boolean;
  matchResult: AircheckMatchResult | null;
  excerpt: string | null;
  skipReason: string | null;
  checks: {
    brand: AircheckFieldCheck;
    codeOrUrl: AircheckFieldCheck;
    position: AircheckFieldCheck;
    length: AircheckFieldCheck;
  } | null;
  reviewDecision: AircheckReviewDecision | null;
  reviewReason: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  chargeError: string | null;
}

/** Transcript fields only. A retry must not clear a match written earlier in the same call. */
export interface AircheckWrite {
  io_line_item_id: string;
  episode_identifier: string | null;
  audio_url: string | null;
  transcript_text: string | null;
  provider: string | null;
  status: AircheckStatus;
  error: string | null;
  /** Cleared when a retry stores status failed. The check forbids true unless transcribed. */
  ready_for_review?: boolean;
}

/**
 * The buy a transcript is compared to. Assembled from columns that already
 * exist. Talking points are not stored anywhere on the line, the IO, or the
 * deal, so that field is null from the loader.
 */
export interface AircheckBuy {
  /** insertion_orders.advertiser_name and brand_profiles.brand_name. */
  brandNames: string[];
  /** deals.promo_code */
  promoCode: string | null;
  /** brand_profiles.brand_website — the URL a host would say. */
  url: string | null;
  /** io_line_items.placement: pre-roll, mid-roll, or post-roll. */
  placement: string | null;
  /** Not a column. Null unless a caller already has the script text. */
  talkingPoints: string | null;
}

/**
 * One line on the admin queue at /admin/airchecks.
 * No transcript, audio URL, or decided_by.
 */
export interface AircheckQueueRow {
  id: string;
  ioLineItemId: string;
  showName: string;
  advertiserName: string | null;
  placement: string | null;
  matchResult: AircheckMatchResult | null;
  confidence: number | null;
  matchedAt: string | null;
  chargeError: string | null;
}

export interface AircheckJudgment {
  match_result: AircheckMatchResult;
  match_evidence: AircheckMatchEvidence;
}
