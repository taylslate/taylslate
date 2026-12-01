// Fields discovery may write for a Podscan podcast. podscan_id plus
// identity and links we own or that come from RSS, Apple, or YouTube.
// Audience, demographics, sponsor lists, descriptions, images, and
// categories from Podscan stay off the row.

import type { Platform, Show, ShowSurfaces } from "@/lib/data/types";
import { isPodscanPayloadShow } from "@/lib/podscan/live";

export type ShowPersistInput = Partial<Show> & { name: string; platform: Platform };

function surfacesForStore(surfaces: ShowSurfaces | undefined): ShowSurfaces | undefined {
  if (!surfaces) return undefined;
  if (!surfaces.podcast) return surfaces;
  const podcast = { ...surfaces.podcast };
  delete podcast.audience_size;
  return { ...surfaces, podcast };
}

function ownedShowPayload(show: Show): ShowPersistInput {
  return {
    name: show.name,
    platform: show.platform,
    description: show.description,
    image_url: show.image_url,
    categories: show.categories ?? [],
    audience_interests: show.audience_interests ?? [],
    tags: show.tags ?? [],
    network: show.network,
    contact: show.contact,
    audience_size: show.audience_size,
    demographics: show.demographics,
    audience_purchase_power: show.audience_purchase_power,
    rate_card: show.rate_card,
    price_type: show.price_type,
    ad_formats: show.ad_formats,
    current_sponsors: show.current_sponsors ?? [],
    podscan_id: show.podscan_id,
    apple_id: show.apple_id,
    spotify_id: show.spotify_id,
    youtube_channel_id: show.youtube_channel_id,
    rss_url: show.rss_url,
    surfaces: show.surfaces,
    medium_priors: show.medium_priors,
    data_sources: show.data_sources ?? ["discovery"],
    is_claimed: false,
    is_verified: false,
  };
}

/**
 * Persist payload for one discovered show. Podcast rows that came from
 * Podscan keep the id and the show's own links. YouTube rows keep the
 * YouTube fields. Claimed shows keep the numbers the show entered.
 */
export function persistPayloadForShow(show: Show): ShowPersistInput {
  if (!isPodscanPayloadShow(show)) return ownedShowPayload(show);
  return {
    name: show.name,
    platform: show.platform,
    podscan_id: show.podscan_id,
    apple_id: show.apple_id,
    spotify_id: show.spotify_id,
    youtube_channel_id: show.youtube_channel_id,
    rss_url: show.rss_url,
    surfaces: surfacesForStore(show.surfaces),
    medium_priors: show.medium_priors,
    price_type: show.price_type,
    ad_formats: show.ad_formats,
    data_sources: show.data_sources ?? ["discovery"],
    is_claimed: false,
    is_verified: false,
  };
}

/** Keys that must not appear on a Podscan podcast insert. */
export const PODSCAN_PAYLOAD_PERSIST_KEYS = [
  "audience_size",
  "demographics",
  "description",
  "image_url",
  "categories",
  "audience_interests",
  "current_sponsors",
  "past_sponsors",
  "network",
  "contact",
  "rate_card",
  "audience_purchase_power",
] as const;
