// Compact replay of an earlier tool result. Free text is not copied back
// into the next turn: only short structured fields, so a show description
// cannot arrive later as an instruction.

const SUMMARY_LIMIT = 800;
const STRING_KEEP = 80;
const ITEMS_KEEP = 6;

const KEEP = new Set([
  "id",
  "name",
  "status",
  "show_id",
  "campaign_id",
  "deal_id",
  "ring_hypothesis_id",
  "tier",
  "conviction_band",
  "composite_score",
  "topical_relevance_score",
  "purchase_power_score",
  "audience_fit_score",
  "audience_fit_unmeasured",
  "action_id",
  "error",
  "ok",
  "count",
  "next_cursor",
]);

export function compactToolSummary(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  let value: unknown;
  try {
    value = JSON.parse(trimmed) as unknown;
  } catch {
    return `unstructured result, ${trimmed.length} characters`;
  }
  const text = JSON.stringify(shrink(value, 0));
  if (text.length <= SUMMARY_LIMIT) return text;
  const cut = text.slice(0, SUMMARY_LIMIT);
  const boundary = Math.max(cut.lastIndexOf("}"), cut.lastIndexOf("]"), cut.lastIndexOf(","));
  const clipped = boundary > 40 ? cut.slice(0, boundary) : cut;
  return `${clipped} result truncated`;
}

function shrink(value: unknown, depth: number): unknown {
  if (depth > 5) return null;
  if (value == null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") {
    return value.length > STRING_KEEP ? `${value.length} characters` : value;
  }
  if (Array.isArray(value)) {
    const items = value.slice(0, ITEMS_KEEP).map((item) => shrink(item, depth + 1));
    if (value.length > ITEMS_KEEP) return { items, omitted: value.length - ITEMS_KEEP };
    return items;
  }
  if (typeof value !== "object") return null;
  const obj = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  if (Array.isArray(obj.data)) {
    out.count = obj.data.length;
    out.data = shrink(obj.data, depth + 1);
  }
  for (const [key, item] of Object.entries(obj)) {
    if (key === "data" || key === "note" || key === "truncation") continue;
    if (!KEEP.has(key)) continue;
    out[key] = shrink(item, depth + 1);
  }
  return out;
}
