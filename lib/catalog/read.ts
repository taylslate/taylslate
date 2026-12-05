// Server-side reads of public.open_catalog. Service role only.
// owner_email and recent_episodes are never selected.

import { supabaseAdmin } from "@/lib/supabase/admin";
import { openCatalogReadEnabled } from "./flags";

export const OPEN_CATALOG_READ_COLUMNS =
  "podcast_index_id, apple_id, feed_url, title, author, categories, episode_count, last_episode_at, cadence_episodes_per_week, audience_low, audience_high, audience_confidence";

const TEXT_QUERY_LIMIT = 60;
const CATEGORY_QUERY_LIMIT = 80;
const MAX_TERMS = 8;
const READ_TIMEOUT_MS = 4000;
const MAX_CATEGORY = 80;
const CATALOG_ID = /^[1-9][0-9]{0,15}$/;
const APPLE_ID = /^[0-9]{1,20}$/;

export interface OpenCatalogRow {
  podcast_index_id: number;
  apple_id: string | null;
  feed_url: string | null;
  title: string;
  author: string | null;
  categories: string[];
  episode_count: number | null;
  last_episode_at: string | null;
  cadence_episodes_per_week: number | null;
  audience_low: number | null;
  audience_high: number | null;
  audience_confidence: string | null;
}

export interface OpenCatalogSearch {
  terms: string[];
  categories?: string[];
  limit?: number;
  match?: "title" | "title_and_author";
}

export interface OpenCatalogReadResult {
  ok: boolean;
  rows: OpenCatalogRow[];
}

interface CatalogResult {
  data: unknown;
  error: { code?: string } | null;
}

interface CatalogQuery extends PromiseLike<CatalogResult> {
  ilike(column: string, pattern: string): CatalogQuery;
  overlaps(column: string, values: string[]): CatalogQuery;
  eq(column: string, value: string): CatalogQuery;
  order(column: string, options: { ascending: boolean }): CatalogQuery;
  limit(count: number): CatalogQuery;
  abortSignal?(signal: AbortSignal): CatalogQuery;
  maybeSingle(): PromiseLike<CatalogResult>;
}

export function sanitizeCatalogTerm(raw: string): string | null {
  const kept = raw.replace(/[^\p{L}\p{N} '&.+\\%_-]/gu, "");
  const trimmed = kept.trim();
  if (trimmed.length < 2 || trimmed.length > 60) return null;
  return trimmed.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export function acceptedCatalogFeedUrl(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return null;
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    return trimmed;
  } catch {
    return null;
  }
}

export function normalizeCatalogTitle(name: string): string {
  let spaced = name
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  let prev = "";
  while (spaced !== prev) {
    prev = spaced;
    spaced = spaced.replace(/ (podcast|youtube|yt|channel)$/, "").trim();
  }
  return spaced;
}

function errorCode(error: unknown): string {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === "string" && code.trim()) return code.trim();
  }
  return "error";
}

function logRead(code: string): void {
  console.error("[open-catalog] read", code || "error");
}

function textOrNull(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asRow(value: unknown): OpenCatalogRow | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = row.podcast_index_id;
  const podcastIndexId = typeof id === "number" ? id : typeof id === "string" && CATALOG_ID.test(id) ? Number(id) : NaN;
  if (!Number.isSafeInteger(podcastIndexId) || podcastIndexId <= 0) return null;
  const categories = Array.isArray(row.categories)
    ? row.categories.filter((category): category is string => typeof category === "string" && category.trim() !== "")
    : [];
  return {
    podcast_index_id: podcastIndexId,
    apple_id: textOrNull(row.apple_id),
    feed_url: textOrNull(row.feed_url),
    title: textOrNull(row.title) ?? "",
    author: textOrNull(row.author),
    categories,
    episode_count: numberOrNull(row.episode_count),
    last_episode_at: textOrNull(row.last_episode_at),
    cadence_episodes_per_week: numberOrNull(row.cadence_episodes_per_week),
    audience_low: numberOrNull(row.audience_low),
    audience_high: numberOrNull(row.audience_high),
    audience_confidence: textOrNull(row.audience_confidence),
  };
}

function catalogSelect(): CatalogQuery {
  return supabaseAdmin.from("open_catalog").select(OPEN_CATALOG_READ_COLUMNS) as unknown as CatalogQuery;
}

function withTimeout(query: CatalogQuery): CatalogQuery {
  const signal = AbortSignal.timeout(READ_TIMEOUT_MS);
  return typeof query.abortSignal === "function" ? query.abortSignal(signal) : query;
}

async function run(query: PromiseLike<CatalogResult>): Promise<CatalogResult> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(query),
      new Promise<CatalogResult>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(Object.assign(new Error("timeout"), { code: "timeout" }));
        }, READ_TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
    return { data: null, error: { code: errorCode(error) } };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function ordered(query: CatalogQuery, limit: number): CatalogQuery {
  return query.order("last_episode_at", { ascending: false }).limit(limit);
}

function categoryVariants(categories: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const category of categories) {
    const trimmed = category.trim();
    if (!trimmed || trimmed.length > MAX_CATEGORY || /[\u0000,{}\\"]/.test(trimmed)) continue;
    for (const variant of [trimmed, trimmed.toLowerCase()]) {
      if (seen.has(variant)) continue;
      seen.add(variant);
      out.push(variant);
    }
  }
  return out;
}

function dedupe(rows: OpenCatalogRow[]): OpenCatalogRow[] {
  const seen = new Set<number>();
  const out: OpenCatalogRow[] = [];
  for (const row of rows) {
    if (seen.has(row.podcast_index_id)) continue;
    seen.add(row.podcast_index_id);
    out.push(row);
  }
  return out;
}

export async function queryOpenCatalog(input: OpenCatalogSearch): Promise<OpenCatalogReadResult> {
  if (!openCatalogReadEnabled()) return { ok: false, rows: [] };
  try {
    const terms: string[] = [];
    for (const raw of input.terms) {
      if (terms.length >= MAX_TERMS) break;
      const term = sanitizeCatalogTerm(raw);
      if (term) terms.push(term);
    }
    const variants = categoryVariants(input.categories ?? []);
    if (terms.length === 0 && variants.length === 0) return { ok: true, rows: [] };

    const textLimit = Math.min(TEXT_QUERY_LIMIT, Math.max(1, input.limit ?? TEXT_QUERY_LIMIT));
    const match = input.match ?? "title_and_author";
    const queries: CatalogQuery[] = [];
    for (const term of terms) {
      const pattern = `%${term}%`;
      queries.push(withTimeout(ordered(catalogSelect().ilike("title", pattern), textLimit)));
      if (match !== "title") {
        queries.push(withTimeout(ordered(catalogSelect().ilike("author", pattern), textLimit)));
      }
    }
    if (variants.length > 0) {
      queries.push(
        withTimeout(ordered(catalogSelect().overlaps("categories", variants), CATEGORY_QUERY_LIMIT))
      );
    }

    const results = await Promise.all(queries.map((query) => run(query)));
    const rows: OpenCatalogRow[] = [];
    let failures = 0;
    for (const result of results) {
      if (result.error) {
        failures += 1;
        logRead(result.error.code ?? "error");
        continue;
      }
      if (!Array.isArray(result.data)) continue;
      for (const item of result.data) {
        const row = asRow(item);
        if (row) rows.push(row);
      }
    }
    if (results.length > 0 && failures === results.length) return { ok: false, rows: [] };
    return { ok: true, rows: dedupe(rows) };
  } catch (error) {
    logRead(errorCode(error));
    return { ok: false, rows: [] };
  }
}

export async function searchOpenCatalog(input: OpenCatalogSearch): Promise<OpenCatalogRow[]> {
  return (await queryOpenCatalog(input)).rows;
}

async function singleEq(
  column: "apple_id" | "feed_url" | "podcast_index_id",
  value: string
): Promise<{ ok: true; row: OpenCatalogRow | null } | { ok: false }> {
  const result = await run(withTimeout(catalogSelect().eq(column, value).limit(1)).maybeSingle());
  if (result.error) {
    logRead(result.error.code ?? "error");
    return { ok: false };
  }
  return { ok: true, row: asRow(result.data) };
}

export async function findOpenCatalogByIds(input: {
  appleId?: string | null;
  feedUrl?: string | null;
}): Promise<OpenCatalogRow | null> {
  if (!openCatalogReadEnabled()) return null;
  try {
    const appleId = input.appleId?.trim() ?? "";
    if (APPLE_ID.test(appleId)) {
      const found = await singleEq("apple_id", appleId);
      if (!found.ok) return null;
      if (found.row) return found.row;
    }
    const feedUrl = acceptedCatalogFeedUrl(input.feedUrl);
    if (!feedUrl) return null;
    const found = await singleEq("feed_url", feedUrl);
    return found.ok ? found.row : null;
  } catch (error) {
    logRead(errorCode(error));
    return null;
  }
}

export async function getOpenCatalogRow(podcastIndexId: string | number): Promise<OpenCatalogRow | null> {
  if (!openCatalogReadEnabled()) return null;
  const id = typeof podcastIndexId === "number" ? String(podcastIndexId) : podcastIndexId.trim();
  if (!CATALOG_ID.test(id)) return null;
  try {
    const found = await singleEq("podcast_index_id", id);
    return found.ok ? found.row : null;
  } catch (error) {
    logRead(errorCode(error));
    return null;
  }
}

export async function matchOpenCatalogShow(input: {
  appleId?: string | null;
  title?: string | null;
}): Promise<OpenCatalogRow | null> {
  if (!openCatalogReadEnabled()) return null;
  const byApple = await findOpenCatalogByIds({ appleId: input.appleId });
  if (byApple) return byApple;
  const title = input.title?.trim() ?? "";
  if (title.length < 2) return null;
  const found = await queryOpenCatalog({
    terms: [title],
    categories: [],
    limit: 20,
    match: "title",
  });
  if (!found.ok) return null;
  const target = normalizeCatalogTitle(title);
  if (!target) return null;
  const hits = found.rows.filter((row) => normalizeCatalogTitle(row.title) === target);
  return hits.length === 1 ? hits[0] : null;
}
