// One gate for every brand-facing audience field.
// Owners (the show owner, an approved roster agent, an internal admin)
// keep the stored number. Everyone else is a brand. Brands see nothing
// while BRAND_AUDIENCE_RANGE_ENABLED is false.
// A claimed show with owner-entered data will show a range once that
// flag is on. The exact number never goes to a brand.
// No caller passes claimed or ownerEntered yet. No column exists for them.
// This module is pure: no server imports, safe in client components.

import { formatAudienceRange } from "@/lib/catalog/format-audience-range";

export const AUDIENCE_FIELD_KEYS = [
  "audience_size",
  "audience_low",
  "audience_high",
  "audienceSize",
  "audienceLow",
  "audienceHigh",
  "subscriberCount",
  "subscriber_count",
  "averageViews",
  "avg_views",
  "avg_recent_views",
  "viewCount",
  "view_count",
  "estimated_impressions",
  "estimated_views",
  "totalImpressions",
] as const;

export type AudienceFieldKey = (typeof AUDIENCE_FIELD_KEYS)[number];

const AUDIENCE_KEY_SET = new Set<string>(AUDIENCE_FIELD_KEYS);

const SNAKE_RANGE = ["audience_low", "audience_high"] as const;
const CAMEL_RANGE = ["audienceLow", "audienceHigh"] as const;
const CAMEL_PRESENT = ["audienceSize", "audienceLow", "audienceHigh"] as const;

export type AudienceViewer = "owner" | "brand";

/** Default off. Flip this when a claimed show may show a range to brands. */
export const BRAND_AUDIENCE_RANGE_ENABLED = false;

export interface AudienceViewOptions {
  claimed?: boolean;
  ownerEntered?: boolean;
  enabled?: boolean;
}

export interface AudienceDisplay {
  text: string | null;
  hidden: boolean;
}

/**
 * Later switch. Returns true only when the flag is on and the show is
 * both claimed and owner-entered. A claimed show with owner-entered data
 * will show a range. The exact number never goes to a brand.
 */
export function brandMayViewRange(
  show: { claimed?: boolean; ownerEntered?: boolean } | null | undefined,
  enabled = BRAND_AUDIENCE_RANGE_ENABLED
): boolean {
  return enabled === true && show?.claimed === true && show?.ownerEntered === true;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function rangeFlags(
  show: unknown,
  opts?: AudienceViewOptions
): { claimed?: boolean; ownerEntered?: boolean } {
  const record = asRecord(show);
  return {
    claimed: opts?.claimed ?? record?.claimed === true,
    ownerEntered: opts?.ownerEntered ?? record?.ownerEntered === true,
  };
}

function rangeAllowed(show: unknown, opts?: AudienceViewOptions): boolean {
  return brandMayViewRange(rangeFlags(show, opts), opts?.enabled ?? BRAND_AUDIENCE_RANGE_ENABLED);
}

function isRangeKey(key: string): boolean {
  return (
    key === "audience_low" ||
    key === "audience_high" ||
    key === "audienceLow" ||
    key === "audienceHigh"
  );
}

/**
 * Owner returns the same object. Brand returns a copy with audience size
 * and range keys set to null and audience_unmeasured true. When the range
 * hook allows it, low and high stay and the size is still null.
 * Every other key is kept. videoCount is not an audience field.
 */
export function audienceForViewer<T>(
  show: T,
  viewer: AudienceViewer,
  opts?: AudienceViewOptions
): T {
  if (viewer === "owner" || show == null || typeof show !== "object" || Array.isArray(show)) {
    return show;
  }
  const copy = { ...(show as Record<string, unknown>) };
  const present = new Set(Object.keys(copy));
  const allowRange = rangeAllowed(show, opts);
  const touchSnake =
    present.has("audience_size") ||
    present.has("audience_low") ||
    present.has("audience_high");
  const touchCamel = CAMEL_PRESENT.some((key) => present.has(key));

  // Snake rows (and rows with no camel audience keys) use the public shape.
  // Camel rows keep camel keys and do not gain snake keys.
  if (touchSnake || !touchCamel) {
    copy.audience_size = null;
    if (!allowRange) {
      for (const key of SNAKE_RANGE) copy[key] = null;
    }
  }
  if (touchCamel) {
    copy.audienceSize = null;
    if (!allowRange) {
      for (const key of CAMEL_RANGE) copy[key] = null;
    }
  }
  for (const key of AUDIENCE_FIELD_KEYS) {
    if (!present.has(key) || isRangeKey(key)) continue;
    if (key === "audience_size" || key === "audienceSize") continue;
    copy[key] = null;
  }
  copy.audience_unmeasured = true;
  return copy as T;
}

function positiveCount(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

/** Same compact count the owner roster uses today: 800, 1.5K, 12K. */
function ownerCountText(value: number): string {
  if (value >= 1000) {
    return `${(value / 1000).toFixed(value >= 10000 ? 0 : 1)}K`;
  }
  return String(Math.round(value));
}

function readBound(record: Record<string, unknown>, camel: string, snake: string): unknown {
  if (Object.prototype.hasOwnProperty.call(record, snake)) return record[snake];
  if (Object.prototype.hasOwnProperty.call(record, camel)) return record[camel];
  return undefined;
}

/**
 * Brand: hidden, no text, unless the range hook allows a stored range.
 * Owner: the range label, or the compact count the roster shows today.
 */
export function audienceDisplay(
  show: unknown,
  viewer: AudienceViewer,
  opts?: AudienceViewOptions
): AudienceDisplay {
  const record = asRecord(show);
  if (viewer !== "owner") {
    if (record && rangeAllowed(show, opts)) {
      const text = formatAudienceRange(
        readBound(record, "audienceLow", "audience_low"),
        readBound(record, "audienceHigh", "audience_high")
      );
      return { text, hidden: text == null };
    }
    return { text: null, hidden: true };
  }
  if (!record) return { text: null, hidden: false };
  const range = formatAudienceRange(
    readBound(record, "audienceLow", "audience_low"),
    readBound(record, "audienceHigh", "audience_high")
  );
  if (range) return { text: range, hidden: false };
  const size = positiveCount(record.audience_size ?? record.audienceSize);
  if (size == null) return { text: null, hidden: false };
  return { text: ownerCountText(size), hidden: false };
}

/** Impression sums. Brand: hidden. Owner: the compact count. */
export function audienceTotalDisplay(total: number, viewer: AudienceViewer): AudienceDisplay {
  if (viewer !== "owner") return { text: null, hidden: true };
  if (typeof total !== "number" || !Number.isFinite(total) || total < 0) {
    return { text: null, hidden: false };
  }
  return { text: ownerCountText(total), hidden: false };
}

/**
 * Paths of audience fields that hold a non-null value.
 * audience_unmeasured is allowed. Tests call this on every brand response.
 */
export function findAudienceLeaks(body: unknown): string[] {
  const leaks: string[] = [];
  walk(body, "", leaks);
  return leaks;
}

function walk(value: unknown, path: string, leaks: string[]): void {
  if (Array.isArray(value)) {
    value.forEach((item, index) => walk(item, `${path}[${index}]`, leaks));
    return;
  }
  if (!value || typeof value !== "object") return;
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    const next = path ? `${path}.${key}` : key;
    if (AUDIENCE_KEY_SET.has(key) && child != null) leaks.push(next);
    walk(child, next, leaks);
  }
}

/** Null audience_size on published surfaces a brand can see. Owners keep it. */
export function redactGroupedSurfaceAudience<T extends { audience_size?: number | null }>(
  grouped: Record<string, T[]>,
  ownerIds: ReadonlySet<string>
): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const key of Object.keys(grouped)) {
    const viewer: AudienceViewer = ownerIds.has(key) ? "owner" : "brand";
    out[key] = grouped[key].map((row) => audienceForViewer(row, viewer));
  }
  return out;
}
