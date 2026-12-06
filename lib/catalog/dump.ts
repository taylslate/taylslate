import { DatabaseSync, type StatementSync } from "node:sqlite";
import { execFile } from "node:child_process";
import { createWriteStream } from "node:fs";
import { mkdir, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { CATALOG_USER_AGENT, PODCAST_INDEX_DUMP_URL } from "./credit";
import {
  ACTIVE_WINDOW_SECONDS,
  MIN_EPISODE_COUNT,
  type DumpShow,
  type FilterCounts,
} from "./filter";
import { cleanText } from "./text";
import { cleanHttpUrl } from "./url";

const REQUIRED = [
  "id",
  "url",
  "title",
  "language",
  "dead",
  "episodeCount",
  "newestItemPubdate",
  "oldestItemPubdate",
  "itunesId",
  "itunesAuthor",
  "duplicateOf",
] as const;

const CATEGORIES = [
  "category1",
  "category2",
  "category3",
  "category4",
  "category5",
  "category6",
  "category7",
  "category8",
  "category9",
  "category10",
] as const;

type RequiredName = (typeof REQUIRED)[number];

interface ResolvedColumns {
  table: string;
  names: Record<RequiredName, string>;
  categories: string[];
}

export class DumpError extends Error {
  readonly kind: "read" | "schema";

  constructor(kind: "read" | "schema") {
    super(kind);
    this.name = "DumpError";
    this.kind = kind;
  }
}

function quoteIdent(name: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new DumpError("schema");
  return `"${name}"`;
}

function pick(names: readonly string[], wanted: string): string | null {
  const target = wanted.toLowerCase();
  return names.find((name) => name.toLowerCase() === target) ?? null;
}

function asInt(value: unknown): number | null {
  if (typeof value === "bigint") {
    if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) return null;
    return Number(value);
  }
  if (typeof value === "number" && Number.isFinite(value)) return Math.trunc(value);
  if (typeof value === "string" && /^-?\d+$/.test(value)) {
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) ? parsed : null;
  }
  return null;
}

function asCount(value: unknown): number {
  const parsed = asInt(value);
  return parsed == null || parsed < 0 ? 0 : parsed;
}

function asText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "bigint") return String(value);
  return "";
}

function resolveColumns(db: DatabaseSync): ResolvedColumns {
  let tables: Array<Record<string, unknown>>;
  try {
    tables = db.prepare("select name from sqlite_master where type = 'table'").all() as Array<Record<string, unknown>>;
  } catch {
    throw new DumpError("read");
  }
  const table = tables.map((row) => asText(row.name)).find((name) => name.toLowerCase() === "podcasts");
  if (!table || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(table)) throw new DumpError("schema");
  let info: Array<Record<string, unknown>>;
  try {
    info = db.prepare(`select name from pragma_table_info('${table}')`).all() as Array<Record<string, unknown>>;
  } catch {
    throw new DumpError("schema");
  }
  const available = info.map((row) => asText(row.name)).filter(Boolean);
  const names = {} as Record<RequiredName, string>;
  for (const required of REQUIRED) {
    const found = pick(available, required);
    if (!found) throw new DumpError("schema");
    names[required] = found;
  }
  const categories: string[] = [];
  for (const category of CATEGORIES) {
    const found = pick(available, category);
    if (!found) throw new DumpError("schema");
    categories.push(found);
  }
  return { table, names, categories };
}

interface Predicates {
  sql: string;
  params: number[];
}

function predicates(columns: ResolvedColumns, nowSeconds: number): Predicates {
  const q = (name: RequiredName) => quoteIdent(columns.names[name]);
  const categorySql = columns.categories
    .map((name) => `length(trim(COALESCE(${quoteIdent(name)}, ''))) > 0`)
    .join(" OR ");
  const language = `lower(trim(COALESCE(${q("language")}, '')))`;
  const sql = `
    WHEN (${q("duplicateOf")} IS NOT NULL AND CAST(${q("duplicateOf")} AS INTEGER) != 0) THEN 'duplicate'
    WHEN (${q("dead")} IS NULL OR CAST(${q("dead")} AS INTEGER) != 0) THEN 'dead'
    WHEN NOT (
      ${language} = 'en'
      OR ${language} LIKE 'en-%'
      OR ${language} LIKE 'en\\_%' ESCAPE '\\'
    ) THEN 'language'
    WHEN (CAST(${q("episodeCount")} AS INTEGER) IS NULL OR CAST(${q("episodeCount")} AS INTEGER) < ?) THEN 'episode_count'
    WHEN (CAST(${q("newestItemPubdate")} AS INTEGER) IS NULL OR CAST(${q("newestItemPubdate")} AS INTEGER) < ?) THEN 'stale'
    WHEN NOT (${categorySql}) THEN 'categories'
  `;
  return { sql, params: [MIN_EPISODE_COUNT, nowSeconds - ACTIVE_WINDOW_SECONDS] };
}

function keepWhere(columns: ResolvedColumns): string {
  const q = (name: RequiredName) => quoteIdent(columns.names[name]);
  const categorySql = columns.categories
    .map((name) => `length(trim(COALESCE(${quoteIdent(name)}, ''))) > 0`)
    .join(" OR ");
  const language = `lower(trim(COALESCE(${q("language")}, '')))`;
  return `
    NOT (${q("duplicateOf")} IS NOT NULL AND CAST(${q("duplicateOf")} AS INTEGER) != 0)
    AND NOT (${q("dead")} IS NULL OR CAST(${q("dead")} AS INTEGER) != 0)
    AND (
      ${language} = 'en'
      OR ${language} LIKE 'en-%'
      OR ${language} LIKE 'en\\_%' ESCAPE '\\'
    )
    AND CAST(${q("episodeCount")} AS INTEGER) IS NOT NULL
    AND CAST(${q("episodeCount")} AS INTEGER) >= ?
    AND CAST(${q("newestItemPubdate")} AS INTEGER) IS NOT NULL
    AND CAST(${q("newestItemPubdate")} AS INTEGER) >= ?
    AND (${categorySql})
  `;
}

function rowToShow(row: Record<string, unknown>, columns: ResolvedColumns): DumpShow {
  const categories: string[] = [];
  for (const name of columns.categories) {
    const text = cleanText(asText(row[name]), 80);
    if (text) categories.push(text);
  }
  return {
    id: asInt(row[columns.names.id]) ?? 0,
    feedUrl: cleanHttpUrl(asText(row[columns.names.url])),
    title: cleanText(asText(row[columns.names.title]), 500),
    author: cleanText(asText(row[columns.names.itunesAuthor]), 500),
    language: cleanText(asText(row[columns.names.language]), 35),
    dead: asInt(row[columns.names.dead]),
    episodeCount: asInt(row[columns.names.episodeCount]),
    newestItemPubdate: asInt(row[columns.names.newestItemPubdate]),
    oldestItemPubdate: asInt(row[columns.names.oldestItemPubdate]),
    itunesId: positiveId(asInt(row[columns.names.itunesId])),
    duplicateOf: asInt(row[columns.names.duplicateOf]),
    categories,
  };
}

function positiveId(value: number | null): number | null {
  if (value == null || value <= 0) return null;
  return value;
}

export interface DumpHandle {
  count(nowSeconds: number): FilterCounts;
  kept(nowSeconds: number): DumpShow[];
  close(): void;
}

export function openDump(path: string): DumpHandle {
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(path, { readOnly: true });
  } catch {
    throw new DumpError("read");
  }
  const columns = resolveColumns(db);
  return {
    count(nowSeconds: number): FilterCounts {
      const { sql, params } = predicates(columns, nowSeconds);
      const query = `
        select
          count(*) as scanned,
          coalesce(sum(case when reason = 'duplicate' then 1 else 0 end), 0) as dropped_duplicate,
          coalesce(sum(case when reason = 'dead' then 1 else 0 end), 0) as dropped_dead,
          coalesce(sum(case when reason = 'language' then 1 else 0 end), 0) as dropped_language,
          coalesce(sum(case when reason = 'episode_count' then 1 else 0 end), 0) as dropped_episode_count,
          coalesce(sum(case when reason = 'stale' then 1 else 0 end), 0) as dropped_stale,
          coalesce(sum(case when reason = 'categories' then 1 else 0 end), 0) as dropped_categories,
          coalesce(sum(case when reason is null then 1 else 0 end), 0) as kept
        from (
          select case
            ${sql}
            else null
          end as reason
          from ${quoteIdent(columns.table)}
        )
      `;
      let row: Record<string, unknown> | undefined;
      try {
        row = statement(db, query).get(...params) as Record<string, unknown> | undefined;
      } catch (err) {
        if (err instanceof DumpError) throw err;
        throw new DumpError("read");
      }
      return {
        scanned: asCount(row?.scanned),
        kept: asCount(row?.kept),
        duplicate: asCount(row?.dropped_duplicate),
        dead: asCount(row?.dropped_dead),
        language: asCount(row?.dropped_language),
        episodeCount: asCount(row?.dropped_episode_count),
        stale: asCount(row?.dropped_stale),
        categories: asCount(row?.dropped_categories),
      };
    },
    kept(nowSeconds: number): DumpShow[] {
      const params = [MIN_EPISODE_COUNT, nowSeconds - ACTIVE_WINDOW_SECONDS];
      const query = `
        select * from ${quoteIdent(columns.table)}
        where ${keepWhere(columns)}
      `;
      let rows: Array<Record<string, unknown>>;
      try {
        rows = statement(db, query).all(...params) as Array<Record<string, unknown>>;
      } catch (err) {
        if (err instanceof DumpError) throw err;
        throw new DumpError("read");
      }
      return rows.map((row) => rowToShow(row, columns));
    },
    close(): void {
      db.close();
    },
  };
}

function statement(db: DatabaseSync, sql: string): StatementSync {
  return db.prepare(sql);
}

export async function downloadDump(
  destDir: string,
  deps: { fetchImpl?: typeof fetch } = {}
): Promise<string> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  await mkdir(destDir, { recursive: true, mode: 0o700 });
  const archive = join(destDir, "podcastindex_feeds.db.tgz");
  let response: Response;
  try {
    response = await fetchImpl(PODCAST_INDEX_DUMP_URL, {
      headers: { "User-Agent": CATALOG_USER_AGENT, Accept: "application/gzip, application/octet-stream" },
    });
  } catch {
    throw new DumpError("read");
  }
  if (!response.ok || !response.body) throw new DumpError("read");
  try {
    await pipeline(
      Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0]),
      createWriteStream(archive, { mode: 0o600 })
    );
    await extractArchive(archive, destDir);
  } catch (err) {
    if (err instanceof DumpError) throw err;
    throw new DumpError("read");
  }
  const found = await findDumpFile(destDir);
  if (!found) throw new DumpError("read");
  return found;
}

async function extractArchive(archive: string, destDir: string): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    execFile("tar", ["-xzf", archive, "-C", destDir], (err) => (err ? reject(err) : resolve()));
  });
}

async function findDumpFile(dir: string): Promise<string | null> {
  const direct = join(dir, "podcastindex_feeds.db");
  try {
    const info = await stat(direct);
    if (info.isFile()) return direct;
  } catch {
    // Look one level down. The tarball may wrap the file in a folder.
  }
  let names: string[];
  try {
    names = await readdir(dir);
  } catch {
    return null;
  }
  for (const name of names) {
    if (name === "podcastindex_feeds.db") return join(dir, name);
    const nested = join(dir, name, "podcastindex_feeds.db");
    try {
      const info = await stat(nested);
      if (info.isFile()) return nested;
    } catch {
      // Not this entry.
    }
  }
  return null;
}
