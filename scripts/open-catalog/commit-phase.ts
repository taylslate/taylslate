import { chmodSync, createReadStream, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
import { readApple, ensureCheckpointDir, type RssRecord } from "../../lib/catalog/checkpoint";
import type { DumpHandle } from "../../lib/catalog/dump";
import { catalogRow } from "../../lib/catalog/rows";
import type { RecentEpisode } from "../../lib/catalog/rss";
import { cleanText, normalizeEmail } from "../../lib/catalog/text";
import { loadCounts, logged, openLoggedDump, refuseConfirm } from "./dump-log";

const BATCH = 200;

export interface CatalogWriteDb {
  upsertOpenCatalog(rows: Record<string, unknown>[]): Promise<{ error: { code?: string } | null }>;
}

export interface CommitPhaseArgs {
  dumpPath: string;
  checkpointDir: string;
  now: Date;
  confirm: number | null;
  printCounts?: boolean;
  checkConfirm?: boolean;
}

export interface CommitPhaseDeps {
  log?: (line: string) => void;
  db?: CatalogWriteDb | null;
  openDb?: () => Promise<CatalogWriteDb | null>;
  batchSize?: number;
}

export async function runCommitPhase(args: CommitPhaseArgs, deps: CommitPhaseDeps = {}): Promise<number> {
  const log = logged(deps.log);
  const dump = openLoggedDump(args.dumpPath, log);
  if (!dump) return 1;
  const indexPath = join(args.checkpointDir, "rss-index.sqlite");
  try {
    const counts = loadCounts(dump, args.now, log, args.printCounts !== false);
    if (!counts) return 1;
    if (args.checkConfirm !== false && refuseConfirm(args.confirm, counts.kept, log)) return 1;
    const db = deps.db !== undefined ? deps.db : deps.openDb ? await deps.openDb() : null;
    if (!db) {
      log("Refusing to write. Database is not configured.");
      return 1;
    }
    try {
      const wrote = await writeStreaming(dump, db, args.checkpointDir, indexPath, args.now, deps.batchSize ?? BATCH, log);
      return wrote ? 0 : 1;
    } catch {
      log("Dump read failed.");
      return 1;
    }
  } finally {
    dump.close();
    rmSync(indexPath, { force: true });
  }
}

async function writeStreaming(
  dump: DumpHandle,
  db: CatalogWriteDb,
  checkpointDir: string,
  indexPath: string,
  now: Date,
  batchSize: number,
  log: (line: string) => void
): Promise<boolean> {
  const nowSeconds = Math.floor(now.getTime() / 1000);
  const nowIso = now.toISOString();
  const index = openIndex(indexPath);
  try {
    await indexJsonl(join(checkpointDir, "rss.jsonl"), index);
    const select = index.prepare(
      "select owner_email, episodes_per_week, recent_episodes, fetched_at, ok from rss where id = ?"
    );
    const apple = readApple(checkpointDir);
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
      batch.push(catalogRow(show, readIndexed(select, show.id), apple.get(show.id), nowIso));
      if (batch.length >= batchSize) {
        const ok = await flush();
        if (!ok) return false;
      }
    }
    if (!(await flush())) return false;
    log(`Upserted: ${upserted}`);
    return true;
  } finally {
    index.close();
  }
}

function openIndex(path: string): DatabaseSync {
  ensureCheckpointDir(join(path, ".."));
  const db = new DatabaseSync(path);
  chmodSync(path, 0o600);
  db.exec(`
    create table if not exists rss (
      id integer primary key,
      owner_email text,
      episodes_per_week real,
      recent_episodes text,
      fetched_at text,
      ok integer not null
    )
  `);
  return db;
}

async function indexJsonl(path: string, db: DatabaseSync): Promise<void> {
  if (!existsSync(path)) return;
  const insert = db.prepare(
    "insert or replace into rss (id, owner_email, episodes_per_week, recent_episodes, fetched_at, ok) values (?, ?, ?, ?, ?, ?)"
  );
  const input = createReadStream(path, { encoding: "utf8" });
  const lines = createInterface({ input, crlfDelay: Infinity });
  db.exec("begin");
  let pending = 0;
  try {
    for await (const line of lines) {
      const record = parseRssLine(line);
      if (!record) continue;
      insert.run(
        record.id,
        record.ownerEmail,
        record.episodesPerWeek,
        JSON.stringify(record.recentEpisodes),
        record.fetchedAt,
        record.ok ? 1 : 0
      );
      pending += 1;
      if (pending >= 1000) {
        db.exec("commit");
        db.exec("begin");
        pending = 0;
      }
    }
    db.exec("commit");
  } catch (err) {
    try {
      db.exec("rollback");
    } catch {
      // The index is rebuilt on the next commit.
    }
    throw err;
  }
}

function readIndexed(select: ReturnType<DatabaseSync["prepare"]>, id: number): RssRecord | undefined {
  const row = select.get(id) as
    | {
        owner_email: string | null;
        episodes_per_week: number | null;
        recent_episodes: string | null;
        fetched_at: string | null;
        ok: number | bigint | null;
      }
    | undefined;
  if (!row) return undefined;
  let episodes: RecentEpisode[] = [];
  if (typeof row.recent_episodes === "string" && row.recent_episodes) {
    try {
      const parsed = JSON.parse(row.recent_episodes) as unknown;
      if (Array.isArray(parsed)) {
        episodes = parsed.slice(0, 20).map(parseEpisode).filter((episode): episode is RecentEpisode => episode != null);
      }
    } catch {
      episodes = [];
    }
  }
  const cadence = typeof row.episodes_per_week === "number" && Number.isFinite(row.episodes_per_week) && row.episodes_per_week >= 0
    ? Math.round(row.episodes_per_week * 100) / 100
    : null;
  return {
    id,
    ownerEmail: normalizeEmail(row.owner_email),
    episodesPerWeek: cadence,
    recentEpisodes: episodes,
    fetchedAt: typeof row.fetched_at === "string" ? row.fetched_at : new Date(0).toISOString(),
    ok: Number(row.ok) === 1,
  };
}

function parseRssLine(line: string): RssRecord | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let value: unknown;
  try {
    value = JSON.parse(trimmed) as unknown;
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = positiveId(row.id);
  if (id == null) return null;
  const episodes = Array.isArray(row.recentEpisodes)
    ? row.recentEpisodes.slice(0, 20).map(parseEpisode).filter((episode): episode is RecentEpisode => episode != null)
    : [];
  const cadence = typeof row.episodesPerWeek === "number" && Number.isFinite(row.episodesPerWeek) && row.episodesPerWeek >= 0
    ? Math.round(row.episodesPerWeek * 100) / 100
    : null;
  return {
    id,
    ownerEmail: normalizeEmail(typeof row.ownerEmail === "string" ? row.ownerEmail : null),
    episodesPerWeek: cadence,
    recentEpisodes: episodes,
    fetchedAt: typeof row.fetchedAt === "string" ? row.fetchedAt : new Date(0).toISOString(),
    ok: row.ok === true,
  };
}

function parseEpisode(value: unknown): RecentEpisode | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  return {
    title: cleanText(typeof row.title === "string" ? row.title : "", 180),
    description: cleanText(typeof row.description === "string" ? row.description : "", 400),
    publishedAt: typeof row.publishedAt === "string" ? row.publishedAt : null,
  };
}

function positiveId(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) return null;
  return value;
}
