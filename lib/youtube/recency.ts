// Live upload recency. Dates stay on the request. They are not stored.

/** Abandoned channels: no upload we can see inside this window. */
export const LIVE_UPLOAD_RECENCY_DAYS = 180;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Keep a channel when the newest upload we have is inside the window.
 * A missing or unparseable date does not invent a drop. The caller passes
 * the newest search.list publishedAt, or the newest uploads-playlist
 * publishedAt when that call returned one.
 */
export function passesLiveUploadRecency(
  publishedAt: string | null | undefined,
  now: Date,
  windowDays = LIVE_UPLOAD_RECENCY_DAYS
): boolean {
  if (publishedAt == null || publishedAt.trim() === "") return true;
  const at = Date.parse(publishedAt);
  if (!Number.isFinite(at)) return true;
  const days = Number.isFinite(windowDays) && windowDays > 0 ? windowDays : LIVE_UPLOAD_RECENCY_DAYS;
  return now.getTime() - at <= days * DAY_MS;
}

/** Newest parseable timestamp, or null when none of the values parse. */
export function newestPublishedAt(values: readonly (string | null | undefined)[]): string | null {
  let best: { at: number; raw: string } | null = null;
  for (const value of values) {
    if (value == null || value.trim() === "") continue;
    const at = Date.parse(value);
    if (!Number.isFinite(at)) continue;
    if (!best || at > best.at) best = { at, raw: value };
  }
  return best?.raw ?? null;
}
