import { lookupAppleIds, MinuteLimiter, APPLE_PER_MINUTE } from "./apple";
import {
  appendApple,
  appendRss,
  clearEnrichment,
  readApple,
  readRss,
  type AppleRecord,
  type RssRecord,
} from "./checkpoint";
import { DumpError, openDump, type DumpHandle } from "./dump";
import type { DumpShow } from "./filter";
import { createLogger, formatCounts } from "./log";
import { catalogRow } from "./rows";
import { fetchFeed, mapPool, RSS_CONCURRENCY, type FeedFetch } from "./rss";
import type { LookupFn } from "./url";

export interface CatalogDb {
  upsertOpenCatalog(rows: Record<string, unknown>[]): Promise<{ error: { code?: string } | null }>;
}

export interface OpenCatalogRunArgs {
  dumpPath: string;
  checkpointDir: string;
  commit: boolean;
  confirm: number | null;
  rss: boolean;
  apple: boolean;
  fresh: boolean;
  now: Date;
}

export interface OpenCatalogDeps {
  db?: CatalogDb | null;
  openDb?: () => Promise<CatalogDb | null>;
  log?: (line: string) => void;
  fetchImpl?: typeof fetch;
  lookup?: LookupFn;
  sleepFn?: (ms: number) => Promise<void>;
  nowMs?: () => number;
  timeoutMs?: number;
  batchSize?: number;
}

const DEFAULT_BATCH = 200;

export async function runOpenCatalog(args: OpenCatalogRunArgs, deps: OpenCatalogDeps = {}): Promise<number> {
  const log = createLogger(deps.log ?? (() => undefined));
  if (args.fresh) clearEnrichment(args.checkpointDir);
  let dump: DumpHandle;
  try {
    dump = openDump(args.dumpPath);
  } catch (err) {
    log(err instanceof DumpError && err.kind === "schema" ? "Dump is missing a required column." : "Dump read failed.");
    return 1;
  }
  try {
    const nowSeconds = Math.floor(args.now.getTime() / 1000);
    const nowIso = args.now.toISOString();
    let counts;
    try {
      counts = dump.count(nowSeconds);
    } catch (err) {
      log(err instanceof DumpError && err.kind === "schema" ? "Dump is missing a required column." : "Dump read failed.");
      return 1;
    }
    for (const line of formatCounts(counts)) log(line);
    if (args.commit && args.confirm == null) {
      log("Refusing to write without --confirm.");
      return 1;
    }
    if (args.commit && args.confirm !== counts.kept) {
      log(`Refusing to write. --confirm must equal the kept count (${counts.kept}).`);
      return 1;
    }

    let rss = readRss(args.checkpointDir);
    let apple = readApple(args.checkpointDir);
    if (args.rss) rss = await enrichRss(dump, rss, args, deps, nowSeconds, nowIso, log);
    if (args.apple) apple = await enrichApple(dump, apple, args, deps, nowSeconds, nowIso, log);
    if (!args.commit) return 0;

    const db = deps.db ?? (deps.openDb ? await deps.openDb() : null);
    if (!db) {
      log("Refusing to write. Database is not configured.");
      return 1;
    }
    const wrote = await writeRows(dump, db, rss, apple, nowSeconds, nowIso, deps.batchSize ?? DEFAULT_BATCH, log);
    return wrote ? 0 : 1;
  } finally {
    dump.close();
  }
}

async function enrichRss(
  dump: DumpHandle,
  existing: Map<number, RssRecord>,
  args: OpenCatalogRunArgs,
  deps: OpenCatalogDeps,
  nowSeconds: number,
  nowIso: string,
  log: (line: string) => void
): Promise<Map<number, RssRecord>> {
  const pending: DumpShow[] = [];
  for (const show of dump.kept(nowSeconds)) {
    if (!existing.has(show.id)) pending.push(show);
  }
  let fetched = 0;
  let failed = 0;
  let owners = 0;
  let chain = Promise.resolve();
  await mapPool(pending, RSS_CONCURRENCY, async (show) => {
    const result = show.feedUrl
      ? await fetchFeed(show.feedUrl, {
          fetchImpl: deps.fetchImpl,
          lookup: deps.lookup,
          timeoutMs: deps.timeoutMs,
          nowMs: args.now.getTime(),
        })
      : ({ status: "skip", ownerEmail: null, episodesPerWeek: null, recentEpisodes: [] } satisfies FeedFetch);
    if (result.status === "retry") {
      failed += 1;
      return;
    }
    const record: RssRecord = {
      id: show.id,
      ownerEmail: result.ownerEmail,
      episodesPerWeek: result.episodesPerWeek,
      recentEpisodes: result.recentEpisodes,
      fetchedAt: nowIso,
      ok: result.status === "ok",
    };
    existing.set(show.id, record);
    chain = chain.then(() => {
      appendRss(args.checkpointDir, record);
    });
    if (record.ok) fetched += 1;
    else failed += 1;
    if (record.ownerEmail) owners += 1;
  });
  await chain;
  log(`RSS fetched: ${fetched}`);
  log(`RSS failed: ${failed}`);
  log(`RSS owner stored: ${owners}`);
  return existing;
}

async function enrichApple(
  dump: DumpHandle,
  existing: Map<number, AppleRecord>,
  args: OpenCatalogRunArgs,
  deps: OpenCatalogDeps,
  nowSeconds: number,
  nowIso: string,
  log: (line: string) => void
): Promise<Map<number, AppleRecord>> {
  const showsByApple = new Map<string, number[]>();
  const pending: string[] = [];
  let skipped = 0;
  for (const show of dump.kept(nowSeconds)) {
    if (show.itunesId == null) {
      skipped += 1;
      continue;
    }
    if (existing.has(show.id)) continue;
    const appleId = String(show.itunesId);
    const list = showsByApple.get(appleId) ?? [];
    if (list.length === 0) pending.push(appleId);
    list.push(show.id);
    showsByApple.set(appleId, list);
  }
  const limiter = new MinuteLimiter(APPLE_PER_MINUTE, deps.nowMs ?? (() => Date.now()), deps.sleepFn);
  const lookup = await lookupAppleIds(pending, {
    fetchImpl: deps.fetchImpl,
    limiter,
    sleepFn: deps.sleepFn,
  });
  let matched = 0;
  let missed = 0;
  for (const [appleId, feedUrl] of lookup.feeds) {
    for (const id of showsByApple.get(appleId) ?? []) {
      const record: AppleRecord = { id, feedUrl, fetchedAt: nowIso };
      existing.set(id, record);
      appendApple(args.checkpointDir, record);
      if (feedUrl) matched += 1;
      else missed += 1;
    }
  }
  log(`Apple requests: ${lookup.requests}`);
  log(`Apple matched: ${matched}`);
  log(`Apple missed: ${missed}`);
  log(`Apple skipped: ${skipped}`);
  return existing;
}

async function writeRows(
  dump: DumpHandle,
  db: CatalogDb,
  rss: Map<number, RssRecord>,
  apple: Map<number, AppleRecord>,
  nowSeconds: number,
  nowIso: string,
  batchSize: number,
  log: (line: string) => void
): Promise<boolean> {
  let batch: Array<Record<string, unknown>> = [];
  let upserted = 0;
  const flush = async (): Promise<boolean> => {
    if (batch.length === 0) return true;
    const result = await db.upsertOpenCatalog(batch);
    if (result.error) {
      log("Upsert failed.");
      return false;
    }
    upserted += batch.length;
    batch = [];
    return true;
  };
  for (const show of dump.kept(nowSeconds)) {
    batch.push(catalogRow(show, rss.get(show.id), apple.get(show.id), nowIso));
    if (batch.length >= batchSize) {
      const ok = await flush();
      if (!ok) return false;
    }
  }
  if (!(await flush())) return false;
  log(`Upserted: ${upserted}`);
  return true;
}
