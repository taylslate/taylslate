// RSS enrichment that stays inside a fixed memory budget.
// fetch() gunzips a feed inside undici before any cap runs, then a regexp
// flattens that string (String::SlowFlatten from CompressionStream). This
// phase reads the wire bytes itself, stops at a hard cap, and keeps only
// the fields the importer stores.

import { createReadStream, existsSync } from "node:fs";
import { request as httpRequest, type IncomingMessage } from "node:http";
import { request as httpsRequest } from "node:https";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip, createInflate, type Gunzip, type Inflate } from "node:zlib";
import { appendRss, clearEnrichment, type RssRecord } from "../../lib/catalog/checkpoint";
import { CATALOG_USER_AGENT } from "../../lib/catalog/credit";
import {
  episodesPerWeek,
  parseFeed,
  RSS_CONCURRENCY,
  RSS_ITEM_CAP,
  RSS_MAX_REDIRECTS,
  RSS_RECENT_LIMIT,
  RSS_TIMEOUT_MS,
  RSS_WINDOW_MS,
  decodeXmlEntities,
  type FeedFetch,
  type RecentEpisode,
} from "../../lib/catalog/rss";
import { cleanText, sanitizeText } from "../../lib/catalog/text";
import { assertPublicHost, cleanHttpUrl, type LookupFn } from "../../lib/catalog/url";
import { loadCounts, logged, openLoggedDump } from "./dump-log";

export const FEED_DECODED_BYTE_CAP = 5 * 1024 * 1024;
export const FEED_COMPRESSED_BYTE_CAP = 5 * 1024 * 1024;
export const FEED_CONCURRENCY = RSS_CONCURRENCY;
const FIELD_CHAR_CAP = 8000;
const OWNER_CHAR_CAP = 4000;
const SCAN_TAIL = 64;
const DANGER_TAIL = 16;

const SKIP: FeedFetch = {
  status: "skip",
  ownerEmail: null,
  episodesPerWeek: null,
  recentEpisodes: [],
};

export type FeedRequest = (url: string, init?: RequestInit) => Promise<Response>;

export interface RssPhaseArgs {
  dumpPath: string;
  checkpointDir: string;
  fresh: boolean;
  now: Date;
  printCounts?: boolean;
}

export interface RssPhaseDeps {
  log?: (line: string) => void;
  fetchImpl?: FeedRequest;
  lookup?: LookupFn;
  timeoutMs?: number;
}

type Outcome =
  | { kind: "retry" }
  | { kind: "too_large" }
  | { kind: "skip" }
  | { kind: "ok"; feed: FeedFetch };

interface Work {
  id: number;
  feedUrl: string | null;
}

export async function runRssPhase(args: RssPhaseArgs, deps: RssPhaseDeps = {}): Promise<number> {
  const log = logged(deps.log);
  if (args.fresh) clearEnrichment(args.checkpointDir);
  const dump = openLoggedDump(args.dumpPath, log);
  if (!dump) return 1;
  try {
    const counts = loadCounts(dump, args.now, log, args.printCounts !== false);
    if (!counts) return 1;
    const nowSeconds = Math.floor(args.now.getTime() / 1000);
    const done = await readDoneIds(args.checkpointDir);
    const work: Work[] = [];
    let skipped = 0;
    {
      const shows = dump.kept(nowSeconds);
      for (const show of shows) {
        if (done.has(show.id)) skipped += 1;
        else work.push({ id: show.id, feedUrl: show.feedUrl });
      }
    }
    const stats = { fetched: 0, failed: 0, owners: 0, tooLarge: 0, recorded: 0 };
    const nowIso = args.now.toISOString();
    const nowMs = args.now.getTime();
    await runPool(work, FEED_CONCURRENCY, async (show) => {
      const outcome = show.feedUrl
        ? await fetchOne(show.feedUrl, deps, nowMs)
        : ({ kind: "skip" } satisfies Outcome);
      if (outcome.kind === "retry") {
        stats.failed += 1;
        return;
      }
      const ok = outcome.kind === "ok";
      const record: RssRecord = {
        id: show.id,
        ownerEmail: ok ? outcome.feed.ownerEmail : null,
        episodesPerWeek: ok ? outcome.feed.episodesPerWeek : null,
        recentEpisodes: ok ? outcome.feed.recentEpisodes.slice(0, RSS_RECENT_LIMIT) : [],
        fetchedAt: nowIso,
        ok,
      };
      appendRss(args.checkpointDir, record);
      stats.recorded += 1;
      if (stats.recorded % 1000 === 0) log(`RSS recorded: ${stats.recorded}`);
      if (outcome.kind === "too_large") stats.tooLarge += 1;
      else if (ok) {
        stats.fetched += 1;
        if (record.ownerEmail) stats.owners += 1;
      } else stats.failed += 1;
    });
    log(`RSS skipped: ${skipped}`);
    log(`RSS fetched: ${stats.fetched}`);
    log(`RSS failed: ${stats.failed}`);
    log(`RSS owner stored: ${stats.owners}`);
    log(`Dropped feed too large: ${stats.tooLarge}`);
    return 0;
  } finally {
    dump.close();
  }
}

export async function readDoneIds(dir: string): Promise<Set<number>> {
  const path = join(dir, "rss.jsonl");
  const ids = new Set<number>();
  if (!existsSync(path)) return ids;
  const input = createReadStream(path, { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  try {
    for await (const line of lines) {
      const id = idAtLineStart(line);
      if (id != null) ids.add(id);
    }
  } catch {
    // A torn final line is skipped. That show is fetched again.
    return ids;
  }
  return ids;
}

function idAtLineStart(line: string): number | null {
  if (!line.startsWith('{"id":')) return null;
  let end = 6;
  while (end < line.length && line.charCodeAt(end) >= 48 && line.charCodeAt(end) <= 57) end += 1;
  if (end === 6 || line[end] !== ",") return null;
  const id = Number(line.slice(6, end));
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return id;
}

async function runPool(items: readonly Work[], limit: number, fn: (item: Work) => Promise<void>): Promise<void> {
  if (items.length === 0) return;
  let cursor = 0;
  const workers = Math.max(1, Math.min(limit, items.length));
  async function worker(): Promise<void> {
    for (;;) {
      const index = cursor;
      cursor += 1;
      if (index >= items.length) return;
      const item = items[index];
      if (!item) return;
      await fn(item);
    }
  }
  await Promise.all(Array.from({ length: workers }, () => worker()));
}

async function fetchOne(feedUrl: string, deps: RssPhaseDeps, nowMs: number): Promise<Outcome> {
  const fetchImpl = deps.fetchImpl ?? rawCatalogFetch;
  const lookup = deps.lookup ?? defaultLookup;
  const timeoutMs = deps.timeoutMs ?? RSS_TIMEOUT_MS;
  let current = cleanHttpUrl(feedUrl);
  if (!current) return { kind: "skip" };
  const seen = new Set<string>();
  for (let hop = 0; hop <= RSS_MAX_REDIRECTS; hop += 1) {
    if (seen.has(current)) return { kind: "skip" };
    seen.add(current);
    let url: URL;
    try {
      url = new URL(current);
    } catch {
      return { kind: "skip" };
    }
    const blocked = await assertPublicHost(url.hostname, lookup);
    if (blocked) return { kind: "skip" };
    let res: Response;
    try {
      res = await fetchImpl(current, {
        redirect: "manual",
        headers: {
          "User-Agent": CATALOG_USER_AGENT,
          Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
          "Accept-Encoding": "gzip, deflate",
        },
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch {
      return { kind: "retry" };
    }
    if (isRedirect(res.status)) {
      const location = res.headers.get("location");
      await cancelBody(res);
      if (!location || hop === RSS_MAX_REDIRECTS) return { kind: "skip" };
      const next = cleanHttpUrl(new URL(location, current).toString());
      if (!next) return { kind: "skip" };
      current = next;
      continue;
    }
    if (res.status >= 500 || res.status === 429) {
      await cancelBody(res);
      return { kind: "retry" };
    }
    if (!res.ok) {
      await cancelBody(res);
      return { kind: "skip" };
    }
    try {
      return await consumeFeedResponse(res, nowMs);
    } catch {
      return { kind: "retry" };
    }
  }
  return { kind: "skip" };
}

function isRedirect(status: number): boolean {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

async function cancelBody(res: Response): Promise<void> {
  try {
    await res.body?.cancel();
  } catch {
    // The socket is already closed.
  }
}

export async function rawCatalogFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const target = new URL(url);
  if (target.protocol !== "http:" && target.protocol !== "https:") {
    throw Object.assign(new Error("protocol"), { name: "TypeError" });
  }
  const request = target.protocol === "https:" ? httpsRequest : httpRequest;
  const headers = new Headers(init.headers);
  return new Promise((resolve, reject) => {
    const signal = init.signal ?? undefined;
    if (signal?.aborted) {
      reject(abortError(signal));
      return;
    }
    const req = request(
      target,
      { method: "GET", headers: Object.fromEntries(headers.entries()) },
      (incoming) => {
        resolve(responseFromIncoming(incoming));
      }
    );
    const onAbort = () => {
      req.destroy();
    };
    if (signal) signal.addEventListener("abort", onAbort, { once: true });
    req.on("error", (err) => {
      if (signal) signal.removeEventListener("abort", onAbort);
      if (signal?.aborted) reject(abortError(signal));
      else reject(err);
    });
    req.on("close", () => {
      if (signal) signal.removeEventListener("abort", onAbort);
    });
    req.end();
  });
}

function abortError(signal: AbortSignal): Error {
  const reason = signal.reason;
  if (reason instanceof Error) return reason;
  const err = new Error("aborted");
  err.name = "AbortError";
  return err;
}

function responseFromIncoming(incoming: IncomingMessage): Response {
  const headers = new Headers();
  for (const [key, value] of Object.entries(incoming.headers)) {
    if (typeof value === "string") headers.set(key, value);
    else if (Array.isArray(value)) headers.set(key, value.join(", "));
  }
  const body = Readable.toWeb(incoming) as ReadableStream<Uint8Array>;
  return new Response(body, { status: incoming.statusCode ?? 0, headers });
}

async function defaultLookup(host: string): Promise<string[]> {
  const dns = await import("node:dns/promises");
  const records = await dns.lookup(host, { all: true, verbatim: true });
  return records.map((record) => record.address);
}

export async function consumeFeedResponse(response: Response, nowMs: number): Promise<Outcome> {
  const body = response.body;
  if (!body) return { kind: "ok", feed: emptyOk() };
  const encoding = (response.headers.get("content-encoding") ?? "").toLowerCase();
  const extractor = createFeedExtractor(nowMs);
  const decoder = new TextDecoder();
  let compressed = 0;
  let decoded = 0;
  let tooLarge = false;
  const stop = () => tooLarge || extractor.poisoned;

  const onDecoded = (chunk: Uint8Array) => {
    if (decoded + chunk.byteLength > FEED_DECODED_BYTE_CAP) {
      tooLarge = true;
      return;
    }
    decoded += chunk.byteLength;
    extractor.push(decoder.decode(chunk, { stream: true }));
  };

  try {
    if (encoding.includes("gzip") || encoding.includes("deflate")) {
      await pumpInflate(body, encoding.includes("gzip"), (chunk) => {
        if (compressed + chunk.length > FEED_COMPRESSED_BYTE_CAP) {
          tooLarge = true;
          return false;
        }
        compressed += chunk.length;
        return !stop();
      }, onDecoded, stop);
    } else {
      await pumpRaw(body, (chunk) => {
        if (compressed + chunk.byteLength > FEED_COMPRESSED_BYTE_CAP || decoded + chunk.byteLength > FEED_DECODED_BYTE_CAP) {
          tooLarge = true;
          return false;
        }
        compressed += chunk.byteLength;
        onDecoded(chunk);
        return !stop();
      });
    }
  } catch {
    if (tooLarge) return { kind: "too_large" };
    if (extractor.poisoned) return { kind: "skip" };
    return { kind: "retry" };
  }
  if (tooLarge) return { kind: "too_large" };
  if (!extractor.poisoned) extractor.push(decoder.decode());
  if (extractor.poisoned) return { kind: "skip" };
  return { kind: "ok", feed: extractor.finish() };
}

function emptyOk(): FeedFetch {
  return { status: "ok", ownerEmail: null, episodesPerWeek: 0, recentEpisodes: [] };
}

async function pumpRaw(body: ReadableStream<Uint8Array>, onChunk: (chunk: Uint8Array) => boolean): Promise<void> {
  const reader = body.getReader();
  try {
    for (;;) {
      const step = await reader.read();
      if (step.done) return;
      if (!step.value || step.value.byteLength === 0) continue;
      if (!onChunk(step.value)) return;
    }
  } finally {
    try {
      await reader.cancel();
    } catch {
      // Already closed.
    }
  }
}

async function pumpInflate(
  body: ReadableStream<Uint8Array>,
  gzip: boolean,
  onCompressed: (chunk: Buffer) => boolean,
  onDecoded: (chunk: Uint8Array) => void,
  stop: () => boolean
): Promise<void> {
  const source = Readable.fromWeb(body as import("node:stream/web").ReadableStream<Uint8Array>, { highWaterMark: 16 * 1024 });
  const limit = new Transform({
    highWaterMark: 16 * 1024,
    transform(chunk: Buffer, _encoding, callback) {
      if (!onCompressed(chunk) || stop()) {
        callback(new Error("cap"));
        return;
      }
      callback(null, chunk);
    },
  });
  const inflater: Gunzip | Inflate = gzip ? createGunzip({ chunkSize: 16 * 1024 }) : createInflate({ chunkSize: 16 * 1024 });
  const sink = new Transform({
    highWaterMark: 16 * 1024,
    transform(chunk: Buffer, _encoding, callback) {
      onDecoded(chunk);
      if (stop()) {
        callback(new Error("cap"));
        return;
      }
      callback();
    },
  });
  try {
    await pipeline(source, limit, inflater, sink);
  } catch {
    if (stop()) return;
    throw new Error("inflate");
  }
}

function createFeedExtractor(nowMs: number): FeedExtractor {
  return new FeedExtractor(nowMs);
}

class FeedExtractor {
  poisoned = false;
  private mode: "scan" | "owner" | "item" = "scan";
  private buf = "";
  private dangerTail = "";
  private ownerDone = false;
  private ownerEmail: string | null = null;
  private items = 0;
  private dated = 0;
  private recent: RecentEpisode[] = [];
  private sniffer: ItemSniffer | null = null;
  private readonly cutoff: number;
  private readonly latest: number;

  constructor(private readonly nowMs: number) {
    this.cutoff = nowMs - RSS_WINDOW_MS;
    this.latest = nowMs + 2 * 24 * 60 * 60 * 1000;
  }

  push(text: string): boolean {
    if (this.poisoned || !text) return this.poisoned;
    const probe = this.dangerTail + text;
    if (findCI(probe, "<!doctype") >= 0 || findCI(probe, "<!entity") >= 0) {
      this.poisoned = true;
      this.buf = "";
      this.sniffer = null;
      return true;
    }
    this.dangerTail = probe.slice(-DANGER_TAIL);
    if (this.mode === "item" && this.sniffer) {
      const rest = this.sniffer.push(text);
      if (rest == null) return false;
      this.finishItem();
      this.sniffer = null;
      this.mode = "scan";
      this.buf += rest;
      this.drain();
      return this.poisoned;
    }
    this.buf += text;
    this.drain();
    return this.poisoned;
  }

  finish(): FeedFetch {
    if (this.poisoned) return { ...SKIP, recentEpisodes: [] };
    return {
      status: "ok",
      ownerEmail: this.ownerEmail,
      episodesPerWeek: episodesPerWeek(this.dated),
      recentEpisodes: this.recent,
    };
  }

  private drain(): void {
    for (;;) {
      if (this.mode === "scan") {
        if (!this.stepScan()) return;
        continue;
      }
      if (this.mode === "owner") {
        if (!this.stepOwner()) return;
        continue;
      }
      return;
    }
  }

  private stepScan(): boolean {
    if (this.items >= RSS_ITEM_CAP && this.ownerDone) {
      this.buf = "";
      return false;
    }
    const ownerAt = this.ownerDone ? -1 : findOpenTag(this.buf, "<itunes:owner");
    const itemAt = this.items >= RSS_ITEM_CAP ? -1 : findOpenTag(this.buf, "<item");
    let at = -1;
    let next: "owner" | "item" | null = null;
    if (ownerAt >= 0 && (itemAt < 0 || ownerAt <= itemAt)) {
      at = ownerAt;
      next = "owner";
    } else if (itemAt >= 0) {
      at = itemAt;
      next = "item";
    }
    if (at < 0 || !next) {
      if (this.buf.length > SCAN_TAIL) this.buf = this.buf.slice(-SCAN_TAIL);
      return false;
    }
    if (next === "owner") {
      this.buf = this.buf.slice(at);
      this.mode = "owner";
      return true;
    }
    const rest = this.buf.slice(at);
    this.buf = "";
    this.sniffer = new ItemSniffer();
    this.mode = "item";
    const leftover = this.sniffer.push(rest);
    if (leftover == null) return false;
    this.finishItem();
    this.sniffer = null;
    this.mode = "scan";
    this.buf = leftover;
    return true;
  }

  private stepOwner(): boolean {
    const end = findCI(this.buf, "</itunes:owner>");
    if (end < 0) {
      if (this.buf.length > OWNER_CHAR_CAP) {
        this.ownerDone = true;
        this.mode = "scan";
        this.buf = this.buf.slice(-SCAN_TAIL);
        return true;
      }
      return false;
    }
    const block = this.buf.slice(0, end + "</itunes:owner>".length);
    this.buf = this.buf.slice(end + "</itunes:owner>".length);
    const parsed = parseFeed(`<rss><channel>${block}</channel></rss>`, this.nowMs);
    this.ownerEmail = parsed.ownerEmail;
    this.ownerDone = true;
    this.mode = "scan";
    return true;
  }

  private finishItem(): void {
    const sniffer = this.sniffer;
    if (!sniffer) return;
    this.items += 1;
    const published = publishedMs(plainDate(sniffer.pub));
    if (published != null && published >= this.cutoff && published <= this.latest) this.dated += 1;
    if (this.recent.length < RSS_RECENT_LIMIT) {
      this.recent.push({
        title: plainText(sniffer.title, 180),
        description: plainText(sniffer.description, 400) || plainText(sniffer.encoded, 400) || plainText(sniffer.summary, 400),
        publishedAt: published == null ? null : new Date(published).toISOString(),
      });
    }
  }
}

function publishedMs(value: string): number | null {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function plainDate(raw: string): string {
  const unwrapped = unwrapCdata(raw);
  const decoded = decodeXmlEntities(unwrapped);
  return sanitizeText(decoded.replace(/<[^>]*>/g, " ")).trim();
}

function plainText(raw: string, max: number): string {
  const unwrapped = unwrapCdata(raw);
  const decoded = decodeXmlEntities(unwrapped);
  return cleanText(decoded.replace(/<[^>]*>/g, " "), max);
}

function unwrapCdata(text: string): string {
  return text.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/gi, "$1");
}

class ItemSniffer {
  title = "";
  pub = "";
  description = "";
  encoded = "";
  summary = "";
  private buf = "";
  private capture: { key: "title" | "pub" | "description" | "encoded" | "summary"; close: string; raw: string; store: boolean } | null = null;
  private skipping = "";

  push(text: string): string | null {
    this.buf += text;
    return this.drain();
  }

  private drain(): string | null {
    for (;;) {
      if (this.skipping) {
        const end = findCI(this.buf, this.skipping);
        if (end < 0) {
          if (this.buf.length > SCAN_TAIL) this.buf = this.buf.slice(-SCAN_TAIL);
          return null;
        }
        this.buf = this.buf.slice(end + this.skipping.length);
        this.skipping = "";
        continue;
      }
      if (this.capture) {
        const end = findCI(this.buf, this.capture.close);
        if (end < 0) {
          if (this.capture.raw.length + this.buf.length > FIELD_CHAR_CAP) {
            const room = FIELD_CHAR_CAP - this.capture.raw.length;
            if (room > 0) this.capture.raw += this.buf.slice(0, room);
            this.storeCapture();
            this.skipping = this.capture.close;
            this.capture = null;
            this.buf = this.buf.slice(Math.max(0, room));
            continue;
          }
          return null;
        }
        this.capture.raw += this.buf.slice(0, end);
        this.buf = this.buf.slice(end + this.capture.close.length);
        this.storeCapture();
        this.capture = null;
        continue;
      }
      const closeAt = findCI(this.buf, "</item>");
      const field = earliestField(this.buf);
      if (field && (closeAt < 0 || field.at < closeAt)) {
        const afterName = this.buf.slice(field.at + field.open.length);
        const gt = afterName.indexOf(">");
        if (gt < 0) {
          if (afterName.length > 2000) {
            this.buf = this.buf.slice(field.at + 1);
            continue;
          }
          if (this.buf.length > SCAN_TAIL + field.open.length) this.buf = this.buf.slice(field.at);
          return null;
        }
        const selfClose = gt > 0 && afterName[gt - 1] === "/";
        this.buf = afterName.slice(gt + 1);
        if (!selfClose) {
          this.capture = { key: field.key, close: field.close, raw: "", store: this.empty(field.key) };
        }
        continue;
      }
      if (closeAt >= 0) {
        const rest = this.buf.slice(closeAt + "</item>".length);
        this.buf = "";
        return rest;
      }
      if (this.buf.length > SCAN_TAIL) this.buf = this.buf.slice(-SCAN_TAIL);
      return null;
    }
  }

  private empty(key: "title" | "pub" | "description" | "encoded" | "summary"): boolean {
    if (key === "title") return this.title.length === 0;
    if (key === "pub") return this.pub.length === 0;
    if (key === "description") return this.description.length === 0;
    if (key === "encoded") return this.encoded.length === 0;
    return this.summary.length === 0;
  }

  private storeCapture(): void {
    const capture = this.capture;
    if (!capture || !capture.store) return;
    const value = capture.raw.slice(0, FIELD_CHAR_CAP);
    if (capture.key === "title") this.title = value;
    else if (capture.key === "pub") this.pub = value;
    else if (capture.key === "description") this.description = value;
    else if (capture.key === "encoded") this.encoded = value;
    else this.summary = value;
  }
}

function earliestField(haystack: string): { at: number; open: string; close: string; key: "title" | "pub" | "description" | "encoded" | "summary" } | null {
  const fields: Array<{ open: string; close: string; key: "title" | "pub" | "description" | "encoded" | "summary" }> = [
    { open: "<title", close: "</title>", key: "title" },
    { open: "<pubdate", close: "</pubdate>", key: "pub" },
    { open: "<content:encoded", close: "</content:encoded>", key: "encoded" },
    { open: "<itunes:summary", close: "</itunes:summary>", key: "summary" },
    { open: "<description", close: "</description>", key: "description" },
  ];
  let best: { at: number; open: string; close: string; key: "title" | "pub" | "description" | "encoded" | "summary" } | null = null;
  for (const field of fields) {
    const at = findOpenTag(haystack, field.open);
    if (at < 0) continue;
    if (!best || at < best.at) best = { at, open: field.open, close: field.close, key: field.key };
  }
  return best;
}

function findOpenTag(haystack: string, tag: string, from = 0): number {
  let cursor = from;
  while (cursor < haystack.length) {
    const at = findCI(haystack, tag, cursor);
    if (at < 0) return -1;
    const next = at + tag.length;
    if (next >= haystack.length) return -1;
    const code = haystack.charCodeAt(next);
    if (code === 62 || code === 47 || code === 32 || code === 9 || code === 10 || code === 13) return at;
    cursor = at + 1;
  }
  return -1;
}

function findCI(haystack: string, needle: string, from = 0): number {
  const size = needle.length;
  if (size === 0 || from > haystack.length - size) return from <= haystack.length && size === 0 ? from : -1;
  const end = haystack.length - size;
  for (let i = Math.max(0, from); i <= end; i += 1) {
    let matched = true;
    for (let j = 0; j < size; j += 1) {
      if (lowerAscii(haystack.charCodeAt(i + j)) !== lowerAscii(needle.charCodeAt(j))) {
        matched = false;
        break;
      }
    }
    if (matched) return i;
  }
  return -1;
}

function lowerAscii(code: number): number {
  if (code >= 65 && code <= 90) return code + 32;
  return code;
}
