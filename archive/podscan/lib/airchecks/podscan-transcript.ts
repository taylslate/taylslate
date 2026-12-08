// Enclosure lookup for an episode audio URL and RSS guid.
// podscanLiveEnabled() is the only switch. A skipped lookup returns an
// empty hit, sets no error, and does not fetch. Transcript text is never
// requested. Callers store whatever this function puts on `transcript`.

import { podscanLiveEnabled } from "@/lib/podscan/enabled";
import { looksLikeAudioUrl } from "./rss";

const PODSCAN_ENCLOSURE_URL =
  "https://podscan.fm/api/v1/episodes/search/by/enclosure-url";

const LOOKUP_FAILED = "Episode lookup failed.";

export interface PodscanTranscriptHit {
  transcript: string | null;
  audioUrl: string | null;
  /** RSS guid, when the lookup echoed one. Not a vendor episode id. */
  episodeGuid: string | null;
  /** Set on transport or HTTP failure of a live lookup. Empty episodes are not an error. */
  error: string | null;
}

function stringField(
  record: Record<string, unknown>,
  keys: string[]
): string | null {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return null;
}

function firstEpisode(body: unknown): Record<string, unknown> | null {
  if (!body || typeof body !== "object") return null;
  const record = body as Record<string, unknown>;
  const list = Array.isArray(record.episodes)
    ? record.episodes
    : Array.isArray(record.data)
      ? record.data
      : record.episode
        ? [record.episode]
        : [];
  const hit = list[0];
  if (!hit || typeof hit !== "object") return null;
  return hit as Record<string, unknown>;
}

function audioFromHit(hit: Record<string, unknown>): string | null {
  const enclosure = stringField(hit, ["episode_audio_url"]);
  if (enclosure) return enclosure;
  const page = stringField(hit, ["episode_url"]);
  if (page && looksLikeAudioUrl(page)) return page;
  return null;
}

export async function lookupPodscanTranscript(
  enclosureUrl: string
): Promise<PodscanTranscriptHit> {
  const empty: PodscanTranscriptHit = {
    transcript: null,
    audioUrl: null,
    episodeGuid: null,
    error: null,
  };
  if (!podscanLiveEnabled()) return empty;

  const key = process.env.PODSCAN_API_KEY?.trim() ?? "";
  const url = new URL(PODSCAN_ENCLOSURE_URL);
  url.searchParams.set("enclosure_url", enclosureUrl);
  url.searchParams.set("exclude_transcript", "true");

  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${key}`,
        Accept: "application/json",
      },
    });
  } catch {
    console.error("episode lookup failed", { code: "transport" });
    return { ...empty, error: LOOKUP_FAILED };
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    console.error("episode lookup failed", { status: res.status });
    return { ...empty, error: LOOKUP_FAILED };
  }

  let body: unknown;
  try {
    body = await res.json();
  } catch {
    console.error("episode lookup failed", { code: "invalid_json" });
    return { ...empty, error: LOOKUP_FAILED };
  }
  const hit = firstEpisode(body);
  if (!hit) return empty;
  return {
    transcript: null,
    audioUrl: audioFromHit(hit),
    episodeGuid: stringField(hit, ["episode_guid"]),
    error: null,
  };
}
