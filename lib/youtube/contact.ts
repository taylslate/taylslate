// Outreach contact order: show-claimed address, then the podcast RSS
// owner address, then one live YouTube description lookup.
// The YouTube address is for that thread only. It is not written to
// youtube_channel_emails.

import { fetchOwnerEmail } from "@/lib/podscan-import/feed";
import { extractChannelContactEmails } from "@/lib/youtube-library/emails";
import { fetchLiveChannelDescription, type LiveLookupOptions } from "./live";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type ContactSource = "claimed" | "rss" | "youtube" | "none";

export interface ResolvedCreatorContact {
  email: string | null;
  source: ContactSource;
  /** True when the address must stay on the outreach thread and nowhere else. */
  threadOnly: boolean;
}

export function normalizeOutreachEmail(value: string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (!email || email.length > 320 || !EMAIL.test(email)) return null;
  return email;
}

/** First usable address in the required order. Later sources are ignored. */
export function pickOutreachContact(input: {
  claimedEmail?: string | null;
  rssOwnerEmail?: string | null;
  youtubeEmail?: string | null;
}): ResolvedCreatorContact {
  const claimed = normalizeOutreachEmail(input.claimedEmail);
  if (claimed) return { email: claimed, source: "claimed", threadOnly: false };
  const rss = normalizeOutreachEmail(input.rssOwnerEmail);
  if (rss) return { email: rss, source: "rss", threadOnly: false };
  const youtube = normalizeOutreachEmail(input.youtubeEmail);
  if (youtube) return { email: youtube, source: "youtube", threadOnly: true };
  return { email: null, source: "none", threadOnly: false };
}

export function emailFromChannelDescription(description: string | null | undefined): string | null {
  const found = extractChannelContactEmails(description);
  for (const row of found) {
    const email = normalizeOutreachEmail(row.email);
    if (email) return email;
  }
  return null;
}

export interface CreatorContactInput {
  claimedEmail?: string | null;
  rssUrl?: string | null;
  youtubeChannelId?: string | null;
}

export interface CreatorContactDeps {
  fetchRssOwner?: (rssUrl: string) => Promise<string | null>;
  fetchYoutubeDescription?: (channelId: string) => Promise<string | null>;
  live?: LiveLookupOptions;
}

async function defaultRssOwner(rssUrl: string): Promise<string | null> {
  const result = await fetchOwnerEmail(rssUrl, {});
  return normalizeOutreachEmail(result.email);
}

export async function resolveCreatorContact(
  input: CreatorContactInput,
  deps: CreatorContactDeps = {}
): Promise<ResolvedCreatorContact> {
  const claimed = normalizeOutreachEmail(input.claimedEmail);
  if (claimed) return { email: claimed, source: "claimed", threadOnly: false };

  let rssOwner: string | null = null;
  const rssUrl = typeof input.rssUrl === "string" ? input.rssUrl.trim() : "";
  if (rssUrl) {
    try {
      const fetchRss = deps.fetchRssOwner ?? defaultRssOwner;
      rssOwner = normalizeOutreachEmail(await fetchRss(rssUrl));
    } catch {
      rssOwner = null;
    }
  }
  if (rssOwner) return { email: rssOwner, source: "rss", threadOnly: false };

  const channelId = typeof input.youtubeChannelId === "string" ? input.youtubeChannelId.trim() : "";
  if (!channelId) return { email: null, source: "none", threadOnly: false };
  try {
    const fetchDescription =
      deps.fetchYoutubeDescription ?? ((id: string) => fetchLiveChannelDescription(id, deps.live));
    const description = await fetchDescription(channelId);
    const email = emailFromChannelDescription(description);
    if (!email) return { email: null, source: "none", threadOnly: false };
    return { email, source: "youtube", threadOnly: true };
  } catch {
    return { email: null, source: "none", threadOnly: false };
  }
}
