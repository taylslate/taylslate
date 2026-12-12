// ============================================================
// TAYLSLATE DATA TYPES
// Single source of truth for the entire platform.
// Maps to Supabase tables when connected; used with seed data until then.
// ============================================================

// ---- User Roles ----

export type UserRole = "brand" | "agency" | "agent" | "show";

export type SubscriptionTier = "free" | "starter" | "growth" | "business";

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  company_name?: string;
  company_url?: string;
  role: UserRole;
  tier: SubscriptionTier;
  /**
   * Billing catalogue id on the profiles row (`pay_as_you_go`, `starter`,
   * `operator`, `agency`). Customer-facing names live on the plan catalogue.
   */
  plan?: string;
  created_at: string;
  /** Concierge account. Chris runs it. Migration 041. */
  is_managed?: boolean;
}

// ---- Shows ----

export type Platform = "podcast" | "youtube";

export type AdFormat =
  | "host_read"
  | "scripted"
  | "personal_experience"
  | "dynamic_insertion"
  | "integration";

export type Placement = "pre-roll" | "mid-roll" | "post-roll";

export type PriceType = "cpm" | "flat_rate";

export interface ShowContact {
  name: string;
  email: string;
  method: "email" | "form" | "network_rep" | "agent";
}

export interface ShowDemographics {
  age_18_24?: number;
  age_25_34?: number;
  age_35_44?: number;
  age_45_54?: number;
  age_55_plus?: number;
  male?: number;
  female?: number;
  us?: number;
  uk?: number;
  canada?: number;
  australia?: number;
  hhi_50k_plus?: number; // household income $50K+
  hhi_100k_plus?: number;
}

/**
 * Country shares parsed from a media kit. Each value is a percent
 * 0–100. Absent keys were not in the kit.
 */
export interface AudienceGeography {
  us?: number;
  uk?: number;
  canada?: number;
  australia?: number;
}

export interface ShowRateCard {
  preroll_cpm?: number;
  midroll_cpm?: number;
  postroll_cpm?: number;
  flat_rate?: number; // for YouTube or flat-rate podcast deals
}

export interface Show {
  id: string;
  name: string;
  platform: Platform;
  description: string;
  image_url?: string;

  // Taxonomy
  categories: string[];
  tags: string[];

  // Network & contacts
  network?: string;
  contact: ShowContact;
  agent_id?: string; // references an agent Profile

  // Audience
  audience_size: number; // avg downloads/ep (podcast) or avg views (youtube)
  /**
   * Optional per-episode audience range. Display only. Pricing still uses
   * audience_size. Left off until a stored range is on the row. Not filled
   * by an estimate or a scrape.
   */
  audience_low?: number | null;
  audience_high?: number | null;
  demographics: ShowDemographics;
  audience_interests: string[];
  /**
   * Estimated audience purchase power 0-100 (Wave 14 Phase 2B). Derived from
   * a category proxy (lib/scoring/purchase-power) and persisted to
   * shows.audience_purchase_power; one of three non-gating conviction
   * dimensions. Optional: undefined on shows ingested before the proxy ran.
   */
  audience_purchase_power?: number;

  // Pricing — the gold
  rate_card: ShowRateCard;
  price_type: PriceType;
  min_buy?: number; // minimum campaign spend

  // Ad formats
  ad_formats: AdFormat[];
  episode_cadence: "daily" | "weekly" | "biweekly" | "monthly";
  avg_episode_length_min: number;

  // Sponsors (current + historical)
  current_sponsors: string[];
  past_sponsors?: string[];

  // External IDs
  apple_id?: string;
  spotify_id?: string;
  youtube_channel_id?: string;
  rss_url?: string;

  // Verification
  /**
   * Deprecated. Do not branch on this flag. Ownership is ownership_status.
   */
  is_claimed: boolean;
  /**
   * Deprecated. Nothing sets this flag. Ranking reads ownership_status
   * through ownershipTier. Do not branch on this column.
   */
  is_verified: boolean;
  /**
   * unclaimed, claimed, or verified. transformShow leaves this off so a
   * brand page does not receive the label. Scoring and the owner or admin
   * show API copy it from the raw row. Claimed is computed in memory until
   * migration 100 can store it. See lib/ownership/tier.ts.
   */
  ownership_status?: "unclaimed" | "claimed" | "verified";
  /**
   * Discovery visibility (migration 031). FALSE excludes the show from all
   * shared brand-facing discovery/catalog reads (getAllShows / getShowsFiltered).
   * Written FALSE for accept-materialized non-catalog shows and seeded ([SEED])
   * test shows; TRUE (the DB default) for open-catalog and YouTube-discovered
   * shows. Optional in the type — undefined is treated as discoverable.
   */
  is_discoverable?: boolean;

  // Availability
  available_slots?: number; // open ad slots in next 30 days
  next_available_date?: string;

  // Metadata
  data_sources?: string[]; // e.g. ["seed"], ["discovery"], ["agent_import"]
  last_api_refresh?: string;

  /**
   * Simulcast surfaces (migration 026). Populated only when a podcast
   * and a long-form YouTube record for the same show are merged into one
   * record (lib/discovery mergeSimulcasts). Each surface carries that
   * medium's audience, CPM range, and links. Null/undefined for a show that
   * lives on one medium — the primary row's own audience and rate card are
   * the record. Scoring does not add the two audiences together.
   */
  surfaces?: ShowSurfaces;
  /**
   * Medium-specific priors (migration 026): CPM range, engagement
   * weight, frequency. Written for every discovered show. Launch engagement
   * weight is 1 — the number is recorded, and discovery does not filter or
   * reweight on it. Scores guide; medium does not gate.
   */
  medium_priors?: ShowMediumPriors;

  created_at: string;
  updated_at: string;
}

/** Dollars. Podcast: the placement CPMs on the rate card. YouTube: implied CPM band. */
export interface ShowCpmRange {
  min: number;
  max: number;
}

/** Per-medium links. Absent keys mean that link is unknown. */
export interface ShowSurfaceLinks {
  /** Podcast RSS feed URL. */
  rss?: string;
  /** Long-form YouTube channel URL. */
  channel?: string;
}

/**
 * One medium of a simulcast show. `rss_url` / `youtube_channel_id` stay so
 * existing readers of the light 026 shape keep working.
 */
export interface ShowSurface {
  audience_size?: number;
  cpm_range?: ShowCpmRange;
  links?: ShowSurfaceLinks;
  rate_card?: ShowRateCard;
  rss_url?: string;
  youtube_channel_id?: string;
}

/**
 * Simulcast payload: the same show on podcast and long-form YouTube, one
 * record. Absent keys mean the show is not on that surface.
 */
export interface ShowSurfaces {
  podcast?: ShowSurface;
  youtube?: ShowSurface;
}

/**
 * Medium-specific prior. `engagement_weight` is 1 at launch — stored, not
 * applied. Discovery must not drop or re-rank a show because of this object.
 */
export interface MediumPrior {
  cpm_min?: number;
  cpm_max?: number;
  engagement_weight: number;
  /** Default test cadence, in spots. */
  frequency_spots: number;
}

export interface ShowMediumPriors {
  podcast?: MediumPrior;
  youtube?: MediumPrior;
}

// ---- Campaigns (Brand Side) ----

export type CampaignStatus =
  | "draft"
  | "planned"
  | "active"
  | "completed"
  | "archived";

export interface CampaignBrief {
  brand_url?: string;
  target_age_range?: string;
  target_gender?: string;
  target_interests: string[];
  keywords: string[];
  campaign_goals?: string;
}

// ---- Campaign Brief v2 (Wave 14 Phase 2A) ----
// Free-text-led brief intake. Stored in the same campaigns.brief JSONB
// column, discriminated by `version: 2`. Fields are optional because a
// draft row exists before the brand finishes the form (the derive-product
// endpoint needs a campaign id); validation happens at submit.

export type BriefGoal =
  | "test_channel"
  | "scale_winner"
  | "direct_response"
  | "brand_awareness"
  | "lead_gen";

export type BriefFlightPreset =
  | "asap"
  | "next_30_days"
  | "next_60_days"
  | "next_quarter";

export interface BriefFlight {
  mode: "preset" | "dates";
  preset?: BriefFlightPreset;
  start_date?: string; // ISO date
  end_date?: string;   // ISO date
}

/** Brand-confirmed product derivation plus where it came from. */
export interface BriefProduct extends ProductDerivation {
  source: "url" | "paragraph";
  url?: string | null;
}

/** Fields the returning-brand check-in lets the brand edit directly. */
export type BriefChangedFieldKey =
  | "product_url"
  | "customer_description"
  | "exclusions";

export interface BriefChangedField {
  before: string | null;
  after: string | null;
}

export interface CampaignBriefV2 {
  version: 2;
  product?: BriefProduct;
  customer_text?: string;
  /** Returning-brand check-in: prior pattern reused and/or what changed. */
  customer_context?: {
    reused_from_pattern_id?: string;
    /** Legacy free-text delta; no longer written by the intake form. */
    delta_text?: string;
    /** New full product URL on the returning-brand path. */
    product_url?: string | null;
    /**
     * Field-level before/after for fields the brand edited in the
     * check-in. Audit record — Layer 4 reads the new full values from
     * customer_text / exclusions_text / product_url, not from here.
     */
    changed_fields?: Partial<Record<BriefChangedFieldKey, BriefChangedField>>;
    /**
     * Brand-confirmed re-derivation when the returning brand changed the
     * product URL. Canonical over the prior pattern's product attributes
     * for category, AOV bucket, and analog retrieval.
     */
    product_attributes?: ProductDerivation;
  };
  goals?: BriefGoal[];
  goals_context?: string;
  flight?: BriefFlight;
  exclusions_text?: string;
  /** Set when the brand submits the brief; absent on un-submitted drafts. */
  submitted_at?: string;
}

export function isBriefV2(
  brief: CampaignBrief | CampaignBriefV2
): brief is CampaignBriefV2 {
  return (brief as CampaignBriefV2).version === 2;
}

export interface ShowRecommendation {
  show_id: string;
  show_name: string;
  platform: Platform;
  network?: string;
  image_url?: string;
  fit_score: number; // 0-100
  estimated_cpm: number;
  audience_size: number;
  categories: string[];
  current_sponsors: string[];
  allocated_budget: number;
  num_episodes: number;
  placement: Placement;
  estimated_impressions: number;
  overlap_flag: boolean;
  overlap_with: string[];
  contact_email: string;
}

export interface YouTubeRecommendation {
  show_id: string;
  show_name: string;
  platform: "youtube";
  network?: string;
  image_url?: string;
  fit_score: number; // 0-100
  audience_size: number; // avg views per video
  categories: string[];
  current_sponsors: string[];
  allocated_budget: number;
  flat_fee_per_video: number;
  num_videos: number;
  estimated_views: number; // audience_size × num_videos
  overlap_flag: boolean;
  overlap_with: string[];
  contact_email: string;
}

export interface ExpansionShow {
  show_id: string;
  show_name: string;
  platform: Platform;
  network?: string;
  image_url?: string;
  fit_score: number; // 0-100
  estimated_cpm?: number; // podcast only
  flat_fee?: number; // youtube only — per video
  audience_size: number;
  categories: string[];
  current_sponsors: string[];
  contact_email: string;
  reason: string; // why this show is a good expansion pick
}

export interface Campaign {
  id: string;
  user_id: string;
  /** Wave 8: the brand profile the campaign was created from, if any. */
  brand_profile_id?: string | null;
  name: string;
  brief: CampaignBrief | CampaignBriefV2;
  budget_total: number;
  platforms: Platform[];
  status: CampaignStatus;
  recommendations: ShowRecommendation[]; // podcast recommendations (legacy)
  youtube_recommendations?: YouTubeRecommendation[];
  expansion_opportunities?: ExpansionShow[];
  // Wave 6: Scoring engine output
  scored_shows?: ScoredShowRecord[]; // JSONB from scoring engine
  selected_show_ids?: string[];      // podcast IDs the brand checked
  scoring_meta?: Record<string, unknown>;
  // Wave 7: Media plan builder persistence
  media_plan?: MediaPlan | null;
  // Wave 14 Phase 2C Layer 5 (migration 029): campaign-level portfolio override
  // INPUTS. Durable system-of-record for the brand's test config, kept separate
  // from the recomputed cost/tier cache on conviction_scores. null ⇒ default
  // (3 spots / 'midroll'); survives a discovery re-run (which mints a new
  // pattern). test_placement uses the DISCOVERY vocabulary ('preroll' |
  // 'midroll' | 'postroll'), mapped to Wave 7 at the media-plan handoff.
  test_spot_count?: number | null;
  test_placement?: "preroll" | "midroll" | "postroll" | null;
  created_at: string;
  updated_at: string;
}

// ---- Brand Profile (Wave 8) ----

export type BrandTargetGender = "mostly_men" | "mostly_women" | "mixed" | "no_preference";

export type BrandCampaignGoal =
  | "direct_sales"
  | "brand_awareness"
  | "new_product"
  | "test_podcast";

export interface BrandProfile {
  id: string;
  user_id: string;

  // Durable, user-confirmed short brand name (A6). Preferred over the
  // brand_identity paragraph split for the outreach From: name, IO advertiser
  // name, and pitch/notification sender. Optional; when null, callers fall back
  // to the bounded brand_identity clause / website domain.
  brand_name?: string | null;

  // Step 2–4 (free text)
  brand_identity?: string | null;
  brand_website?: string | null;
  target_customer?: string | null;

  // Step 5 (age range)
  target_age_min?: number | null;
  target_age_max?: number | null;

  // Step 6
  target_gender?: BrandTargetGender | null;

  // Step 7
  content_categories?: string[];

  // Step 8 — multi-select, 1-3 goals
  campaign_goals?: BrandCampaignGoal[] | null;

  // Step 9
  exclusions?: string | null;

  onboarded_at?: string | null;
  created_at: string;
  updated_at: string;
}

// ---- Show Profile (Wave 9) ----

export type ShowProfilePlatform = "podcast" | "youtube" | "both";

export type ShowEpisodeCadence =
  | "daily"
  | "multiple_weekly"
  | "weekly"
  | "biweekly"
  | "monthly"
  | "irregular";

export type ShowAdFormat = "host_read_baked" | "dynamic_insertion";

export type ShowAdReadType =
  | "personal_experience"
  | "scripted"
  | "talking_points"
  | "any";

export type ShowPlacement = "pre_roll" | "mid_roll" | "post_roll";

export type ShowCategoryExclusion =
  | "gambling"
  | "alcohol"
  | "supplements"
  | "political"
  | "crypto"
  | "adult"
  | "none";

export interface ShowProfile {
  id: string;
  user_id: string;

  // Step 1
  feed_url?: string | null;

  // Step 2
  show_name?: string | null;
  show_description?: string | null;
  show_image_url?: string | null;
  show_categories?: string[];
  episode_count?: number | null;

  // Step 3
  platform?: ShowProfilePlatform | null;

  // Step 4
  episode_cadence?: ShowEpisodeCadence | null;

  // Step 5
  audience_size?: number | null;

  // Media kit (migration 045). Pasted or uploaded text, the country
  // shares parsed from it, and a display slug. Scoring attaches those
  // shares only through a verified show tie, never through the slug.
  media_kit_text?: string | null;
  audience_geography?: AudienceGeography | null;
  show_slug?: string | null;

  // Step 6
  expected_cpm?: number | null;

  // Steps 7-10 (multi-select)
  ad_formats?: ShowAdFormat[];
  ad_read_types?: ShowAdReadType[];
  placements?: ShowPlacement[];
  category_exclusions?: ShowCategoryExclusion[];

  // Brand history (Wave 14 Phase 2D Layer 2) — self-reported top advertisers,
  // captured in onboarding after exclusions. Optional enrichment; discovery
  // conviction signal. Stored as JSONB on show_profiles.brand_history (migration 019).
  brand_history?: ShowBrandHistoryEntry[];

  // Step 11 (Wave 11) — contact routing. Both optional, fall back to profiles.email.
  ad_copy_email?: string | null;
  billing_email?: string | null;

  onboarded_at?: string | null;
  created_at: string;
  updated_at: string;
}

// ---- Media Plan (Wave 7) ----

export type PlanSpacing = "weekly" | "biweekly" | "monthly";

/** Per-show configuration chosen by the brand in the plan builder. */
export interface MediaPlanLineItem {
  podcast_id: string;      // references ScoredShowRecord.podcastId
  placement: Placement;
  num_episodes: number;
  /**
   * Published creator surfaces (newsletter, social, community) the brand
   * added onto this show. Omitted when none are selected. Not a score input.
   */
  addon_surface_ids?: string[];
}

export interface MediaPlan {
  default_placement: Placement;
  default_episodes: number;
  spacing: PlanSpacing;
  line_items: MediaPlanLineItem[];
  updated_at: string;
}

/** Serializable subset of ScoredShow for JSONB storage */
export interface ScoredShowRecord {
  podcastId: string;
  name: string;
  description: string;
  imageUrl: string | null;
  websiteUrl: string | null;
  rssUrl: string | null;
  categories: string[];
  publisherName: string | null;
  language: string | null;
  episodeCount: number;
  lastPostedAt: string | null;
  contactEmail?: string | null;
  audienceSize: number;
  /**
   * Optional per-episode audience range for display. Pricing and totals
   * keep using audienceSize. Omitted when the show has no stored range.
   */
  audienceLow?: number | null;
  audienceHigh?: number | null;
  prsScore: number | null;
  compositeScore: number;
  dimensionScores: {
    audienceFit: number | null;
    adEngagement: number | null;
    sponsorRetention: number | null;
    reach: number;
  };
  estimatedCpm: number;
  demographics: {
    genderSkew: string | null;
    dominantAge: string | null;
    purchasingPower: string | null;
  } | null;
  sponsorCount: number;
  adEngagementRate: number | null;
  brandSafety: {
    maxRiskLevel: string;
    recommendation: string;
  } | null;
  source: "category_leaders" | "search" | "discover";
  /** Wave 14 Phase 2C Layer 5: the placement the brand selected in discovery,
   *  carried into the media plan so the line item seeds at it (Wave 7 vocabulary
   *  'pre-roll'/'mid-roll'/'post-roll'). Optional — legacy scored shows omit it
   *  and the builder falls back to its default placement. */
  placement?: Placement;
  /** True when `estimatedCpm` is a discovery band (a guess), false when
   *  it is a real onboarded rate card or a brand's own CPM override. Carried from
   *  discovery so the media plan can mark the CPM/spend as an estimate. Optional.
   *  Legacy scored shows omit it. */
  costIsEstimate?: boolean;
  /** True when `audienceSize` is not a number the show provided,
   *  false when the show is onboarded (self-reported reach). Lets the plan mark
   *  the audience/downloads number as an estimate. Optional. Legacy rows omit it. */
  audienceIsEstimate?: boolean;
}

// ---- Outreach Drafts ----

export interface OutreachDraft {
  show_id: string;
  show_name: string;
  platform: Platform;
  contact_email: string;
  subject: string;
  body: string;
  sent?: boolean;
}

// ---- Outreach (Wave 11) ----

export type OutreachResponseStatus =
  | "pending"
  | "accepted"
  | "countered"
  | "declined"
  | "no_response";

export type OutreachPlacement = Placement;

export interface Outreach {
  id: string;
  brand_profile_id: string;
  campaign_id: string;
  show_id?: string | null;
  show_name: string;

  proposed_cpm: number;
  proposed_episode_count: number;
  proposed_placement: OutreachPlacement;
  proposed_flight_start: string;
  proposed_flight_end: string;

  pitch_body: string;

  sent_at?: string | null;
  sent_to_email: string;

  response_status: OutreachResponseStatus;
  responded_at?: string | null;
  counter_cpm?: number | null;
  counter_message?: string | null;
  decline_reason?: string | null;

  token: string;

  created_at: string;
  updated_at: string;
}

// ---- Wave 12: Outreach-driven Deal lifecycle ----
// New status values for deals created from accepted outreaches. Older legacy
// deal statuses (planning, io_sent, live, completed) coexist on the same
// table — Wave-12 deals are identified by a non-null outreach_id.

export type Wave12DealStatus =
  | "planning"        // outreach accepted, IO not yet sent for signature
  | "io_sent"         // IO emailed or DocuSign envelope created; not yet signed
  | "brand_signed"    // brand signed, awaiting show countersignature
  | "show_signed"     // both signed (terminal until delivery starts)
  | "live"            // ad campaign in flight
  | "delivering"      // verification mid-flight
  | "completed"       // wrapped
  | "cancelled";      // any party cancelled or 14-day timeout fired

export interface Wave12Deal {
  id: string;
  outreach_id: string;
  brand_profile_id: string;
  // Nullable: a deal is created at accept time even before the show onboards
  // (backfilled by backfillShowProfileOnAcceptedDeals). Downstream reads must
  // null-guard before using it (IO preview / DocuSign send).
  show_profile_id: string | null;
  status: Wave12DealStatus;

  agreed_cpm: number;
  agreed_episode_count: number;
  agreed_placement: Placement;
  agreed_flight_start: string;
  agreed_flight_end: string;

  docusign_envelope_id?: string | null;
  brand_signed_at?: string | null;
  show_signed_at?: string | null;
  signed_io_pdf_url?: string | null;
  signature_certificate_url?: string | null;
  // Wave 13 — brand card-on-file for pay-as-delivers charges. The SetupIntent
  // is created after brand signature; the Stripe webhook persists the confirmed
  // payment method here so episode charges use the deal-specific card.
  setup_intent_id?: string | null;
  setup_intent_client_secret?: string | null;
  payment_method_id?: string | null;
  // ACH1. Null payment_method_type means card. Bank setup uses its own
  // SetupIntent id so the card secret column stays card-only.
  payment_method_type?: "card" | "us_bank_account" | null;
  bank_setup_intent_id?: string | null;
  mandate_id?: string | null;
  brand_reminder_sent_at?: string | null;
  cancelled_at?: string | null;
  cancellation_reason?: string | null;

  // Wave 14 Phase 2D — promo code read on air for conversion attribution.
  // Null until the brand explicitly saves one; the UI prefills a show-name slug.
  promo_code?: string | null;

  created_at: string;
  updated_at: string;
}

// ---- Domain Events (Wave 12) ----

export type DomainEventType =
  | "deal.created"
  | "deal.updated"
  | "deal.status_changed"
  | "deal.cancelled"
  | "io.generated"
  | "io.sent_for_signature"
  | "io.brand_signed"
  | "io.show_signed"
  | "io.completed"
  | "io.declined"
  | "io.counter_accepted"
  | "io.timeout_cancelled"
  // Log-only backstop: DocuSign accepted the envelope but did not resolve the
  // SignHere anchor tabs for one or more recipients (see send-to-docusign).
  | "io.tabs_unverified"
  // insertion_orders + io_line_items rows written for a DocuSign-flow deal
  // (send-to-docusign persistence or the backfill script).
  | "io.persisted"
  // Tripwire: persistIoForDeal found an IO row with a wrong line-item count
  // but could not repair it (payments/invoice references or verified items).
  | "io.repair_skipped"
  // Diagnostic: a Connect webhook was delivered + HMAC-verified + matched to a
  // deal but classified as no-op (e.g. Connect not subscribed to
  // recipient-completed, or "Include Data" omitting the recipients block).
  | "io.webhook_ignored"
  // Wave 13 — subscription/plan transitions
  | "customer.upgraded"
  | "customer.downgraded"
  | "customer.plan_changed"
  | "customer.seat_added"
  | "customer.seat_removed"
  | "customer.conversion_alert_sent"
  // Wave 13 — payment lifecycle (Stripe pay-as-delivers)
  | "payment.charged"
  | "payment.failed"
  | "payment.processing"
  | "payment.settled"
  | "payment.disputed"
  // Pay-as-delivers delivery verification (mark-delivered): the verified
  // flip, and its rollback when the paired charge fails — a failed charge
  // must not leave a delivered-but-unbilled line item.
  | "io_line_item.delivered"
  | "io_line_item.delivery_rolled_back"
  // Aircheck review — human confirm (charge succeeded) or reject (no charge).
  | "aircheck.confirmed"
  | "aircheck.rejected"
  | "aircheck.confirm_blocked"
  | "aircheck.charge_failed"
  // Automated aircheck. Transcript stored, then a match is ready for a person.
  // Neither event charges or marks the line delivered.
  | "aircheck.transcribed"
  | "aircheck.ready_for_review"
  // Wave 13 — Stripe subscription webhook state
  | "subscription.updated"
  | "subscription.deleted"
  // Wave 13 — Pay-as-delivers SetupIntent + payout flow
  | "deal.setup_intent_created"
  | "deal.setup_intent_failed"
  | "deal.payment_method_attached"
  | "deal.bank_verification_pending"
  | "deal.payment_method_conflict"
  // Stripe customer-level payment method attach (audit; deal-level attach is
  // authoritative via setup_intent.succeeded which carries the deal_id).
  | "payment_method.attached"
  | "payout.transferred"
  | "payout.early_requested"
  | "payout.held"
  | "payout.released"
  | "payout.at_risk_return"
  // Wave 14 Phase 2A — brief intake + interpretation loop
  | "brief.url_derived"
  | "brief.url_derivation_failed"
  | "brief.submitted"
  | "brief.interpretation_completed"
  | "brief.interpretation_failed"
  // Wave 14 Phase 2A Layer 5 — interpretation confirm + refine loop
  | "brief.refinement_submitted"
  | "brief.refinement_failed"
  | "brief.interpretation_confirmed"
  // Wave 14 Phase 2B Layer 3 — conviction scoring run finished
  | "conviction.scored"
  // Wave 14 Phase 2B Layer 4 — batched per-ring reasoning prose
  | "conviction.reasoning_generated"
  | "conviction.reasoning_failed"
  // Wave 14 Phase 2C Layer 2 — test/scale/dropped portfolio split completed
  | "portfolio.tiered"
  // Wave 14 Phase 2C Layer 5 — an override (spot-count / placement / per-show
  // CPM / reset) triggered a recompute of the split
  | "portfolio.override_applied"
  // Wave 14 Phase 2C Layer 4 — scale-tier watchlist curation + promotion
  | "scale_show.saved"
  | "scale_show.dismissed"
  | "scale_show.promoted_to_test"
  // Discovery selection signal — one append-only snapshot per discovery session
  // at the media-plan handoff: the shown set, the selected set, the filters
  // applied, and the estimated prices at selection time. Preserves optionality
  // for later intelligence (what a brand chose vs. what it was shown).
  | "discovery.selection_captured"
  // Wave 14 Phase 2D — per-deal promo code captured/edited at IO time
  | "deal.promo_code_set"
  // Accept-flow cluster — onboarding backfill of show_profile_id onto deals
  // created at accept time before the show onboarded. Audit signal so a
  // 0-count (or ambiguous-email skip) after onboarding is not silent.
  | "deal.show_profile_backfilled"
  | "deal.backfill_ambiguous"
  // Layer 1 — founder test-deal seeding tool (fabricated planning-status deal
  // between the test brand + show accounts, for browser-verifying deal-view
  // surfaces). Marker event; payload carries { seeded: true, seed_batch, ids }.
  | "deal.seeded"
  // Verification layer — founder accept-path seeding tool (seeds a `pending`
  // campaign + outreach so the REAL public accept path can be driven live).
  // Marker event; payload carries { seeded, seed_batch, variant, ids }.
  | "outreach.seeded"
  // Layer 1 — founder test-account impersonation
  | "admin.impersonate"
  // Layer 3 — founder returned from an impersonated session to their admin
  // session. Doubles as the single-use sentinel for the return token: its
  // presence (payload.impersonate_event_id linking the originating
  // admin.impersonate row) marks that token spent.
  | "admin.impersonation_ended"
  // Layer 2 — founder test-data teardown (DELETE /api/admin/seed-deal). Marker
  // event; payload carries the union of every entity id removed by the teardown.
  | "admin.seed_teardown"
  // scripts/cleanup-test-data.ts — one row per deleted batch, written inside
  // the same transaction as the deletes. Payload: { batch, ids, count }.
  | "admin.test_data_cleanup"
  // Managed brand handed to its owner. The auth user id does not change;
  // deals, campaigns, and IOs stay on that id. Payload: actor_email,
  // brand_user_id, old_email, new_email, timestamp.
  | "account.handoff"
  // Learning review — a brand or rep note, or a brand-reported count.
  | "learning.override_saved"
  | "learning.conversion_reported"
  | "learning.conversion_cleared"
  // Make-good from an aircheck. detected proposes options. approved and
  // declined are the brand on the deal. No DocuSign and no charge.
  | "make_good.detected"
  | "make_good.approved"
  | "make_good.declined"
  // Roster link review. Payloads carry ids, counts, and lengths only.
  | "roster_link.dispute_opened"
  | "roster_link.approve_blocked"
  | "roster_link.dispute_resolved"
  | "roster_link.owner_heads_up"
  // Brand decision on a pending API write action.
  | "api_action.approved"
  | "api_action.rejected"
  | "api_action.executed"
  | "api_action.execution_failed"
  // Command agent turn finished, or the daily token cap stopped a turn.
  | "command_agent.turn"
  | "command_agent.cap_hit"
  // Creator YouTube channel saved, or Google revoke failed and the tokens were still deleted.
  | "youtube.channel_connected"
  | "youtube.google_revoke_failed";

export type DomainEntityType =
  | "deal"
  | "insertion_order"
  | "outreach"
  // Wave 13 — billing/subscription state lives on profiles
  | "customer"
  // Wave 13 — payments table + per-profile subscription audit
  | "payment"
  | "profile"
  // Wave 13 — pay-as-delivers payouts to show connected accounts
  | "payout"
  // Pay-as-delivers delivery verification events hang off io_line_items
  | "io_line_item"
  // Roster link review: dispute, approve block, resolve, and the rep heads-up.
  | "roster_link"
  // Aircheck review decision, one row per IO line.
  | "aircheck"
  // Make-good proposal and the brand's decision.
  | "make_good"
  // Wave 14 Phase 2A — brief derivation/interpretation events hang off campaigns
  | "campaign"
  // A recorded public API write waiting for a brand decision.
  | "api_action"
  // A brand's command agent conversation.
  | "command_agent_conversation";

export interface DomainEvent {
  id: string;
  event_type: DomainEventType;
  entity_type: DomainEntityType;
  entity_id: string;
  actor_id?: string | null;
  payload: Record<string, unknown>;
  schema_version: string;
  created_at: string;
}

// ---- Deals ----
// A deal is the relationship between a brand/agency and a show for a campaign.
// When approved, it generates an IO.

export type DealStatus = "planning" | "io_sent" | "live" | "completed";

export interface Deal {
  id: string;
  campaign_id?: string; // optional — agent-side deals may not have a campaign
  show_id: string;
  brand_id: string; // profile id of the brand
  agent_id?: string; // profile id of the agent (if show has one)
  agency_id?: string; // profile id of the agency (if applicable)

  // Deal terms
  status: DealStatus;
  num_episodes: number;
  placement: Placement;
  ad_format: AdFormat;
  price_type: PriceType;
  cpm_rate: number; // the actual negotiated CPM
  gross_cpm?: number; // CPM charged to brand (if agency involved)
  guaranteed_downloads: number; // per episode

  // Calculated
  net_per_episode: number; // what the show receives per episode
  gross_per_episode?: number; // what the brand/agency pays per episode
  total_net: number; // total show payment
  total_gross?: number; // total brand payment

  // Content terms
  is_scripted: boolean;
  is_personal_experience: boolean;
  reader_type: "host_read" | "producer_read" | "guest_read";
  content_type: "evergreen" | "dated";
  pixel_required: boolean;

  // Exclusivity
  competitor_exclusion: string[]; // brand names
  exclusivity_days: number; // typically 90
  rofr_days: number; // right of first refusal, typically 30

  // Dates
  flight_start: string;
  flight_end: string;

  notes?: string;
  /**
   * How the buy is billed. Server-written. host_read is the default.
   * Omitted on rows loaded before the column exists.
   */
  ad_type?: "host_read" | "package" | "impression";
  created_at: string;
  updated_at: string;
}

// ---- Insertion Orders ----

export type IOStatus =
  | "draft"
  | "sent"
  | "signed"
  | "active"
  | "completed"
  | "cancelled";

/** Who pays the IO when an agency of record is named. */
export type IoPayer = "brand" | "agency";

export interface IOLineItem {
  id: string;
  format: Platform;
  post_date: string; // scheduled episode air date
  guaranteed_downloads: number;
  show_name: string;
  placement: Placement;
  is_scripted: boolean;
  is_personal_experience: boolean;
  reader_type: "host_read" | "producer_read" | "guest_read";
  content_type: "evergreen" | "dated";
  pixel_required: boolean;
  gross_rate: number; // what brand/agency pays
  gross_cpm: number; // CPM charged to brand
  price_type: PriceType;
  net_due: number; // what show receives
  /** Per-line read format (host-read, produced). Null keeps the show default. */
  spot_format?: string | null;
  /**
   * Creator-attached add-on bought on this IO (show_surfaces.id).
   * Null on a normal episode line. Does not change the platform fee.
   */
  show_surface_id?: string | null;
  delivery_proof_url?: string | null;
  delivery_proof_submitted_at?: string | null;

  // Post-delivery tracking
  actual_post_date?: string;
  actual_downloads?: number;
  episode_url?: string;
  ad_timestamp?: string; // time in episode where ad appears
  verified: boolean;
  make_good_triggered: boolean;
  make_good_reason?: string;
}

export interface InsertionOrder {
  id: string;
  io_number: string; // e.g., "IO-2026-0001"
  deal_id: string;

  // Parties
  advertiser_name: string;
  advertiser_contact_name?: string;
  advertiser_contact_email?: string;

  publisher_name: string; // show entity name (e.g., "Left Field Enterprises")
  publisher_contact_name: string;
  publisher_contact_email: string;
  publisher_address?: string;

  agency_name?: string;
  agency_contact_name?: string;
  agency_contact_email?: string;
  agency_billing_contact?: string;
  agency_address?: string;
  send_invoices_to?: string;

  // Line items
  line_items: IOLineItem[];

  // Totals
  total_downloads: number;
  total_gross: number;
  total_net: number;

  // Terms (standard boilerplate from VeritoneOne template)
  payment_terms: string; // e.g., "Net 30 EOM", or the off-platform sentence
  /** When true, the PDF prints payment_terms and leaves out Taylslate fee language. */
  payment_off_platform?: boolean;
  competitor_exclusion: string[];
  exclusivity_days: number;
  rofr_days: number;
  /** When false, the ROFR term is left out of the PDF. Defaults on. */
  rofr_enabled?: boolean;
  cancellation_notice_days: number; // calendar days, typically 14
  download_tracking_days: number; // typically 45
  /** When false, the download-tracking term is left out of the PDF. Defaults on. */
  download_tracking_enabled?: boolean;
  make_good_threshold: number; // typically 0.10 (10%)
  /** When false, the make-good term is left out of the PDF. Defaults on. */
  make_good_enabled?: boolean;
  /** Who pays when agency_name is set. Defaults to the advertiser. */
  payer?: IoPayer;

  // Status & signature
  status: IOStatus;
  sent_at?: string;
  signed_at?: string;
  signed_by_publisher?: string;
  signed_by_agency?: string;

  created_at: string;
  updated_at: string;
}

// ---- Invoices ----

export type InvoiceStatus =
  | "draft"
  | "sent"
  | "paid"
  | "overdue"
  | "disputed"
  | "cancelled";

export interface InvoiceLineItem {
  id: string;
  io_line_item_id: string; // references the IO line item
  show_name: string;
  post_date: string;
  description: string; // e.g., "Mid-roll ad - Oddvice - Aug 2, 2021"
  guaranteed_downloads: number;
  actual_downloads?: number;
  rate: number; // net due amount
  make_good: boolean;
}

export interface Invoice {
  id: string;
  invoice_number: string; // e.g., "INV-2026-0001"
  io_id: string;
  io_number: string; // for display

  // Parties
  bill_to_name: string;
  bill_to_email: string;
  bill_to_address?: string;

  from_name: string;
  from_email: string;
  from_address?: string;

  // Reference
  advertiser_name: string;
  campaign_period: string; // e.g., "August 2021"

  // Line items
  line_items: InvoiceLineItem[];

  // Totals
  subtotal: number;
  adjustments: number; // make-good deductions
  total_due: number;

  // Payment
  status: InvoiceStatus;
  due_date: string;
  sent_at?: string;
  paid_at?: string;
  payment_method?: string;

  notes?: string;
  created_at: string;
  updated_at: string;
}

// ---- Payment Tracking ----

export type PaymentStatus =
  | "pending"
  | "processing"
  | "completed"
  | "failed"
  | "refunded";

export interface Payment {
  id: string;
  invoice_id: string;
  amount: number;
  status: PaymentStatus;
  method: "stripe" | "wire" | "check" | "ach" | "manual";
  stripe_payment_id?: string;
  processed_at?: string;
  created_at: string;
  payment_method_type?: "card" | "us_bank_account" | null;
  stripe_charge_id?: string | null;
  returned_at?: string | null;
  failure_code?: string | null;
  settled_at?: string | null;
  platform_fee_percentage_at_charge?: number | null;
  gross_amount_cents?: number | null;
  amount_charged_cents?: number | null;
}

// ---- Agent-Show Relationship ----

export interface AgentShowRelationship {
  id: string;
  agent_id: string; // profile id
  show_id: string;
  commission_rate?: number; // agent's cut, e.g., 0.15 for 15%
  is_exclusive: boolean; // is this agent the exclusive rep?
  created_at: string;
  /** pending waits for admin approval. approved is a live roster link. */
  status?: "pending" | "approved" | "rejected";
  /** admin: written by an internal admin. import: bulk roster. claim: agent request. */
  source?: "admin" | "import" | "claim";
  approved_by?: string | null;
  approved_at?: string | null;
}

// ---- Dashboard Aggregates (computed, not stored) ----

export interface AgentDashboardStats {
  total_shows: number;
  active_deals: number;
  pending_invoices: number;
  revenue_this_month: number;
  revenue_outstanding: number;
}

export interface BrandDashboardStats {
  active_campaigns: number;
  total_spend: number;
  total_impressions: number;
  shows_booked: number;
}

// ---- Wave 14 Phase 1: Discovery Agent Foundation row types ----
// These mirror the columns added by migration 019. Service-side admin
// types (snake_case) — used by lib/data/reasoning-log.ts and any future
// code that reads these tables directly.

export type AovBucket = "low" | "mid" | "high";

// Wave 14 Phase 2A Layer 2 — AI-derived product read from a brand URL (or
// pasted paragraph). Returned by /api/campaigns/[id]/derive-product for the
// brief intake read-back card. Not persisted — the brand-confirmed version
// is saved when the brief is submitted.
export interface ProductDerivation {
  brand_name: string;
  category: string;
  product_description: string;
  aov_bucket: AovBucket | null;
  aov_reasoning: string;
  key_attributes: string[];
}

export type RingHypothesisKind = "primary" | "lateral" | "confirmed";

export type ConvictionBand = "high" | "medium" | "low" | "speculative";

export type ConvictionTier = "test" | "scale" | "dropped";

// Wave 14 Phase 2C (migration 028). How a per-show spot cost was derived;
// persisted to conviction_scores.cost_basis (controlled vocabulary). Gates
// whether cost is allowed to decide the test/scale split: 'rate_card' (real
// onboarded) and 'derived' (podcast downloads × CPM) are gate-worthy;
// 'flat_fee' (non-onboarded YouTube) is conviction-only, cost never gates.
// Canonical home so the data layer can type the persisted column without
// importing from lib/discovery (lib/discovery/spot-cost.ts re-exports this).
export type CostBasis = "derived" | "flat_fee" | "rate_card";

// Wave 14 Phase 2B. Coarse audience-affluence tier from a category proxy
// (lib/scoring/purchase-power). Collapses to the shows.audience_purchase_power
// int via fixed anchors high=80 / medium=50 / low=25. One of three NON-GATING
// conviction dimensions — never a hard filter.
export type PurchasePowerTier = "high" | "medium" | "low";

// Wave 14 Phase 2A. Five-state brand decision on a proposed ring hypothesis.
// Replaces the boolean brand_confirmed flag; see migration 021.
export type BrandDecision =
  | "pending"
  | "confirmed"
  | "rejected"
  | "refined"
  | "added_by_brand";

export interface CampaignPatternRow {
  id: string;
  campaign_id: string | null;
  customer_id: string | null;
  created_at: string;
  product_attributes: Record<string, unknown>;
  customer_description: string | null;
  aov_bucket: AovBucket | null;
  scoring_weights: Record<string, unknown> | null;
}

export interface RingHypothesisRow {
  id: string;
  campaign_pattern_id: string;
  created_at: string;
  kind: RingHypothesisKind;
  label: string;
  reasoning: string | null;
  confidence: ConvictionBand;
  confidence_score: number | null;
  // DEPRECATED (Wave 14 Phase 2A): use brand_decision. Preserved for
  // backwards compatibility; not written by new code.
  brand_confirmed: boolean | null;
  brand_decision: BrandDecision;
  // Stable display slot within a pattern (migration 025). primary=0, laterals
  // 1..n; a refinement inherits its predecessor's slot, a brand-added ring
  // takes the next slot. Reconstruction sorts by this, not created_at.
  // Nullable for rows written before migration 025 backfilled.
  slot_position: number | null;
}

export interface ConvictionScoreRow {
  id: string;
  campaign_pattern_id: string;
  show_id: string | null;
  ring_hypothesis_id: string | null;
  created_at: string;
  audience_fit_score: number | null;
  topical_relevance_score: number | null;
  purchase_power_score: number | null;
  composite_score: number | null;
  conviction_band: ConvictionBand | null;
  reasoning: string | null;
  tier: ConvictionTier | null;
  // Wave 14 Phase 2C (migration 028) — per-show derived cost + tier curation.
  // Per-show values written to ALL of a show's ring rows by the tier pass; null
  // until tierCampaignPortfolio runs (or when persistence fails soft → the view
  // computes them on read). All integer cents; cpm_used_cents null for flat-fee.
  per_spot_cents: number | null;
  three_spot_cents: number | null;
  cpm_used_cents: number | null;
  cost_basis: CostBasis | null;
  cost_is_estimate: boolean | null;
  needs_quote: boolean | null;
  // Brand watchlist curation on the scale tier (write actions are Layer 4).
  brand_saved: boolean | null;
  brand_dismissed: boolean | null;
  // Wave 14 Phase 2C Layer 5 (migration 029) — per-show override INPUTS, written
  // to ALL of a show's ring rows (same grain as the cost columns above). Durable
  // system-of-record, kept separate from the cost/tier cache: the recompute reads
  // these + the band tables to rewrite the cache, so a per-show edit survives a
  // later campaign-level recompute. null ⇒ no override (derive from the band /
  // use the campaign placement default). cpm_override_cents is integer cents;
  // placement_override uses the discovery vocabulary (preroll/midroll/postroll).
  cpm_override_cents: number | null;
  placement_override: "preroll" | "midroll" | "postroll" | null;
}

export interface AnalogMatchRow {
  id: string;
  campaign_pattern_id: string;
  analog_name: string;
  reasoning: string | null;
  similarity_score: number | null;
  /** FK to the campaign_patterns row the analog came from (migration 022). */
  analog_pattern_id: string | null;
  created_at: string;
}

/**
 * Cited genre benchmark (migration 045). `value` is null until a
 * source is recorded — scoring must not treat that as zero.
 * purchase_rate is a fraction (0.024 = 2.4%).
 */
export interface BenchmarkRow {
  id: string;
  genre: string;
  metric: string;
  value: number | null;
  source: string | null;
  as_of: string | null;
  created_at: string;
}

export interface FounderAnnotationRow {
  id: string;
  show_id: string | null;
  author_id: string | null;
  created_at: string;
  note: string;
  tags: string[];
}

/**
 * Self-reported by a show during onboarding (Wave 14 Phase 1).
 * Stored as JSONB on show_profiles.brand_history.
 */
export interface ShowBrandHistoryEntry {
  brand_name: string;
  category?: string;
  deal_type?: "one-off" | "annual";
  notes?: string;
}

// ---- Wave 14 Phase 2A Layer 4: brief interpretation ----
// Shape returned by POST /api/campaigns/[id]/interpret and rendered by the
// Layer 5 interpretation page. Ring ids are nullable because pattern
// library persistence is fail-soft — the interpretation still returns when
// a write fails; Layer 5 disables the confirm flow for rings without ids.

export interface InterpretedRing {
  ring_hypothesis_id: string | null;
  ring_label: string;
  confidence: ConvictionBand;
  reasoning: string;
  /** Brand names of library analogs the model cited for this ring. */
  analog_campaigns: string[];
}

export interface BriefInterpretation {
  campaign_pattern_id: string | null;
  campaign_pattern: {
    customer_summary: string;
    interpretation_confidence: ConvictionBand;
    /** Structured parse of the brief's free-text exclusions. */
    exclusions_parsed: string[];
  };
  primary_ring: InterpretedRing;
  lateral_rings: InterpretedRing[];
}
