// Display formatting for an audience range that is already stored.
// This does not estimate, scrape, or invent a count.
// estimateAudienceRange stays unused. Pricing stays on the single audience_size.

const EN_DASH = "\u2013";

export interface AudienceRangeProps {
  audienceLow?: number;
  audienceHigh?: number;
}

export interface AudienceRangeColumns {
  audience_low?: number;
  audience_high?: number;
}

function positiveBound(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

function trimZero(text: string): string {
  return text.endsWith(".0") ? text.slice(0, -2) : text;
}

/** Compact a positive count: 800, 1.5k, 25k, 1.2m. */
export function formatCompactAudience(value: number): string {
  if (value >= 999_500_000) {
    const billions = value / 1_000_000_000;
    const digits = billions >= 10 ? 0 : 1;
    return `${trimZero(billions.toFixed(digits))}b`;
  }
  if (value >= 999_500) {
    const millions = value / 1_000_000;
    const digits = millions >= 100 ? 0 : 1;
    const text = trimZero(millions.toFixed(digits));
    if (Number(text) >= 1000) return "1b";
    return `${text}m`;
  }
  if (value >= 999.5) {
    const thousands = value / 1_000;
    const digits = value >= 10_000 ? 0 : 1;
    const text = trimZero(thousands.toFixed(digits));
    if (Number(text) >= 1000) return "1m";
    return `${text}k`;
  }
  const rounded = Math.round(value);
  if (rounded >= 1000) return "1k";
  return rounded.toLocaleString("en-US");
}

/**
 * Format a stored audience range.
 * `5k–25k` when both ends are positive and differ.
 * `5k` when both ends are the same number.
 * `10k+` when only the low end is usable.
 * `≤25k` when only the high end is usable.
 * null when both ends are missing, zero, negative, or not finite,
 * so the caller keeps its existing single-number or "Unknown" label.
 */
export function formatAudienceRange(low: unknown, high: unknown): string | null {
  const start = positiveBound(low);
  const end = positiveBound(high);
  if (start == null && end == null) return null;
  if (start != null && end != null) {
    const [from, to] = start <= end ? [start, end] : [end, start];
    const left = formatCompactAudience(from);
    const right = formatCompactAudience(to);
    if (left === right) return left;
    return `${left}${EN_DASH}${right}`;
  }
  if (start != null) return `${formatCompactAudience(start)}+`;
  if (end != null) return `\u2264${formatCompactAudience(end)}`;
  return null;
}

/** Range text when one exists. Otherwise the caller's existing label, unchanged. */
export function formatAudienceRangeOr(low: unknown, high: unknown, fallback: string): string {
  return formatAudienceRange(low, high) ?? fallback;
}

function readBound(record: Record<string, unknown>, camel: string, snake: string): unknown {
  if (Object.prototype.hasOwnProperty.call(record, camel)) return record[camel];
  if (Object.prototype.hasOwnProperty.call(record, snake)) return record[snake];
  return undefined;
}

/** Copy usable bounds onto a camelCase display object. Omits missing or invalid ends. */
export function audienceRangeProps(source: unknown): AudienceRangeProps {
  if (!source || typeof source !== "object") return {};
  const record = source as Record<string, unknown>;
  const low = positiveBound(readBound(record, "audienceLow", "audience_low"));
  const high = positiveBound(readBound(record, "audienceHigh", "audience_high"));
  const out: AudienceRangeProps = {};
  if (low != null) out.audienceLow = low;
  if (high != null) out.audienceHigh = high;
  return out;
}

/** Same bounds, in the snake_case shape stored on a show row. */
export function audienceRangeColumns(source: unknown): AudienceRangeColumns {
  const range = audienceRangeProps(source);
  const out: AudienceRangeColumns = {};
  if (range.audienceLow != null) out.audience_low = range.audienceLow;
  if (range.audienceHigh != null) out.audience_high = range.audienceHigh;
  return out;
}
