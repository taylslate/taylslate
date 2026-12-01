import { CATALOG_USER_AGENT } from "./credit";
import { cleanText, normalizeEmail, sanitizeText } from "./text";
import { assertPublicHost, cleanHttpUrl, type LookupFn } from "./url";

export const RSS_BYTE_CAP = 4 * 1024 * 1024;
export const RSS_TIMEOUT_MS = 10_000;
export const RSS_MAX_REDIRECTS = 3;
export const RSS_CONCURRENCY = 4;
export const RSS_WINDOW_MS = 90 * 24 * 60 * 60 * 1000;
export const RSS_RECENT_LIMIT = 20;
export const RSS_ITEM_CAP = 200;

export interface RecentEpisode {
  title: string;
  description: string;
  publishedAt: string | null;
}

export interface FeedFetch {
  status: "ok" | "skip" | "retry";
  ownerEmail: string | null;
  episodesPerWeek: number | null;
  recentEpisodes: RecentEpisode[];
}

const EMPTY: FeedFetch = {
  status: "skip",
  ownerEmail: null,
  episodesPerWeek: null,
  recentEpisodes: [],
};

export function decodeXmlEntities(text: string): string {
  return text.replace(
    /&(?:#(\d{1,7})|#x([0-9a-fA-F]{1,6})|amp|lt|gt|quot|apos);/g,
    (all, dec: string | undefined, hex: string | undefined) => {
      if (dec) return safeChar(Number(dec));
      if (hex) return safeChar(parseInt(hex, 16));
      const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
      return named[all.slice(1, -1)] ?? all;
    }
  );
}

function safeChar(code: number): string {
  if (!Number.isFinite(code) || code < 0 || code > 0x10ffff) return "";
  if (code === 0 || (code >= 0xd800 && code <= 0xdfff)) return "";
  return String.fromCodePoint(code);
}

function unwrapCdata(text: string): string {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1");
}

function stripTags(text: string): string {
  return text.replace(/<[^>]*>/g, " ");
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function tagInner(block: string, name: string): string | null {
  const safe = escapeRegExp(name);
  const pattern = new RegExp(`<${safe}\\b[^>]*>([\\s\\S]*?)<\\/${safe}>`, "i");
  const match = pattern.exec(block);
  if (!match) return null;
  return match[1] ?? null;
}

function textOf(block: string, names: readonly string[]): string {
  for (const name of names) {
    const inner = tagInner(block, name);
    if (inner == null) continue;
    const decoded = stripTags(decodeXmlEntities(unwrapCdata(inner)));
    const cleaned = cleanText(decoded, name === "title" ? 180 : 400);
    if (cleaned) return cleaned;
  }
  return "";
}

export function episodesPerWeek(datedInWindow: number): number {
  if (!Number.isFinite(datedInWindow) || datedInWindow <= 0) return 0;
  return Math.round((datedInWindow * 7 * 100) / 90) / 100;
}

export function parseFeed(xml: string, nowMs: number): FeedFetch {
  if (/<!DOCTYPE/i.test(xml) || /<!ENTITY/i.test(xml)) return EMPTY;
  const ownerBlock = /<itunes:owner\b[^>]*>[\s\S]{0,4000}?<\/itunes:owner>/i.exec(xml);
  let ownerEmail: string | null = null;
  if (ownerBlock) {
    const email = tagInner(ownerBlock[0], "itunes:email");
    if (email != null) {
      ownerEmail = normalizeEmail(cleanText(stripTags(decodeXmlEntities(unwrapCdata(email))), 320));
    }
  }
  const recentEpisodes: RecentEpisode[] = [];
  let dated = 0;
  const cutoff = nowMs - RSS_WINDOW_MS;
  const latest = nowMs + 2 * 24 * 60 * 60 * 1000;
  const itemRe = /<item\b[^>]*>[\s\S]*?<\/item>/gi;
  let match: RegExpExecArray | null;
  let seen = 0;
  while ((match = itemRe.exec(xml)) && seen < RSS_ITEM_CAP) {
    seen += 1;
    const block = match[0];
    if (recentEpisodes.length < RSS_RECENT_LIMIT) {
      recentEpisodes.push({
        title: textOf(block, ["title"]),
        description: textOf(block, ["description", "content:encoded", "itunes:summary"]),
        publishedAt: publishedAt(textOf(block, ["pubDate"])),
      });
    }
    const published = publishedMs(tagTextRaw(block, "pubDate"));
    if (published != null && published >= cutoff && published <= latest) dated += 1;
  }
  return {
    status: "ok",
    ownerEmail,
    episodesPerWeek: episodesPerWeek(dated),
    recentEpisodes,
  };
}

function tagTextRaw(block: string, name: string): string {
  const inner = tagInner(block, name);
  if (inner == null) return "";
  return sanitizeText(stripTags(decodeXmlEntities(unwrapCdata(inner)))).trim();
}

function publishedMs(value: string): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function publishedAt(value: string): string | null {
  const ms = publishedMs(value);
  if (ms == null) return null;
  return new Date(ms).toISOString();
}

function redirectStatus(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

async function readCapped(res: Response): Promise<{ text: string; tooLarge: boolean }> {
  const reader = res.body?.getReader();
  if (!reader) {
    const text = await res.text();
    return { text: text.slice(0, RSS_BYTE_CAP), tooLarge: text.length > RSS_BYTE_CAP };
  }
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  let tooLarge = false;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    size += chunk.value.byteLength;
    if (size > RSS_BYTE_CAP) {
      tooLarge = true;
      await reader.cancel();
      break;
    }
    text += decoder.decode(chunk.value, { stream: true });
  }
  text += decoder.decode();
  return { text, tooLarge };
}

export async function fetchFeed(
  feedUrl: string,
  deps: { fetchImpl?: typeof fetch; lookup?: LookupFn; timeoutMs?: number; nowMs?: number }
): Promise<FeedFetch> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const lookup = deps.lookup ?? defaultLookup;
  const nowMs = deps.nowMs ?? Date.now();
  let current = cleanHttpUrl(feedUrl);
  if (!current) return EMPTY;
  const seen = new Set<string>();
  for (let hop = 0; hop <= RSS_MAX_REDIRECTS; hop += 1) {
    if (seen.has(current)) return EMPTY;
    seen.add(current);
    let url: URL;
    try {
      url = new URL(current);
    } catch {
      return EMPTY;
    }
    const blocked = await assertPublicHost(url.hostname, lookup);
    if (blocked) return EMPTY;
    let res: Response;
    try {
      res = await fetchImpl(current, {
        redirect: "manual",
        headers: {
          "User-Agent": CATALOG_USER_AGENT,
          Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
        },
        signal: AbortSignal.timeout(deps.timeoutMs ?? RSS_TIMEOUT_MS),
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      if (name === "TimeoutError" || name === "AbortError") return { ...EMPTY, status: "retry" };
      return { ...EMPTY, status: "retry" };
    }
    if (redirectStatus(res.status)) {
      const location = res.headers.get("location");
      if (!location || hop === RSS_MAX_REDIRECTS) return EMPTY;
      const next = cleanHttpUrl(new URL(location, current).toString());
      if (!next) return EMPTY;
      current = next;
      continue;
    }
    if (res.status >= 500 || res.status === 429) return { ...EMPTY, status: "retry" };
    if (!res.ok) return EMPTY;
    try {
      const body = await readCapped(res);
      return parseFeed(body.text, nowMs);
    } catch {
      return { ...EMPTY, status: "retry" };
    }
  }
  return EMPTY;
}

async function defaultLookup(host: string): Promise<string[]> {
  const dns = await import("node:dns/promises");
  const records = await dns.lookup(host, { all: true, verbatim: true });
  return records.map((record) => record.address);
}

export async function mapPool<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Math.max(1, Math.min(limit, items.length || 1));
  async function worker(): Promise<void> {
    while (next < items.length) {
      const index = next;
      next += 1;
      out[index] = await fn(items[index], index);
    }
  }
  if (items.length === 0) return out;
  await Promise.all(Array.from({ length: workers }, () => worker()));
  return out;
}
