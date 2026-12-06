// Local open-catalog import. Dry run is the default.
// Writes require --commit and --confirm equal to the kept count.
// This file does not call the Podcast Index API.
// --rss reads each feed with a streaming size cap and a checkpoint, so a
// crash can resume. It does not call the in-memory feed runner.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { parseArgs } from "../../lib/catalog/args";
import { clearEnrichment } from "../../lib/catalog/checkpoint";
import { DumpError, downloadDump } from "../../lib/catalog/dump";
import { OPEN_CATALOG_TABLE } from "../../lib/catalog/rows";
import { runApplePhase } from "./apple-phase";
import { runCommitPhase, type CatalogWriteDb } from "./commit-phase";
import { loadCounts, logged, openLoggedDump } from "./dump-log";
import { runRssPhase, type FeedRequest } from "./rss-phase";

function loadEnv(): void {
  let envContent = "";
  try {
    envContent = readFileSync(resolve(process.cwd(), ".env.local"), "utf8");
  } catch {
    return;
  }
  for (const line of envContent.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx);
    const value = trimmed.slice(eqIdx + 1);
    if (!process.env[key]) process.env[key] = value;
  }
}

function adapt(client: SupabaseClient): CatalogWriteDb {
  return {
    async upsertOpenCatalog(rows) {
      const { error } = await client.from(OPEN_CATALOG_TABLE).upsert(rows, { onConflict: "podcast_index_id" });
      return { error: error ? { code: error.code } : null };
    },
  };
}

async function maybeDb(): Promise<CatalogWriteDb | null> {
  loadEnv();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  const client = createClient(url, serviceKey, { auth: { persistSession: false } });
  return adapt(client);
}

export interface ImportDeps {
  log?: (line: string) => void;
  fetchImpl?: FeedRequest;
  lookup?: (host: string) => Promise<string[]>;
  openDb?: () => Promise<CatalogWriteDb | null>;
  db?: CatalogWriteDb | null;
  timeoutMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  nowMs?: () => number;
  now?: Date;
  batchSize?: number;
}

export async function runImport(argv: string[], deps: ImportDeps = {}): Promise<number> {
  const cli = parseArgs(argv);
  const now = deps.now ?? new Date();
  const checkpointDir = resolve(process.cwd(), cli.checkpointDir ?? ".open-catalog");
  const dumpPath = cli.dumpPath
    ? resolve(process.cwd(), cli.dumpPath)
    : existsSync(resolve(checkpointDir, "podcastindex_feeds.db"))
      ? resolve(checkpointDir, "podcastindex_feeds.db")
      : await downloadDump(checkpointDir);
  const log = logged(deps.log);
  if (cli.fresh) clearEnrichment(checkpointDir);

  if (!cli.rss && !cli.apple && !cli.commit) {
    const counts = await counted(dumpPath, log, now);
    return counts ? 0 : 1;
  }

  if (cli.commit) {
    const counts = await counted(dumpPath, log, now);
    if (!counts) return 1;
    if (cli.confirm == null) {
      log("Refusing to write without --confirm.");
      return 1;
    }
    if (cli.confirm !== counts.kept) {
      log(`Refusing to write. --confirm must equal the kept count (${counts.kept}).`);
      return 1;
    }
    if (cli.rss) {
      const code = await runRssPhase(
        { dumpPath, checkpointDir, fresh: false, now, printCounts: false },
        { log: deps.log, fetchImpl: deps.fetchImpl, lookup: deps.lookup, timeoutMs: deps.timeoutMs }
      );
      if (code !== 0) return code;
    }
    if (cli.apple) {
      const code = await runApplePhase(
        { dumpPath, checkpointDir, now, printCounts: false },
        { log: deps.log, fetchImpl: deps.fetchImpl, sleepFn: deps.sleepFn, nowMs: deps.nowMs }
      );
      if (code !== 0) return code;
    }
    return runCommitPhase(
      { dumpPath, checkpointDir, now, confirm: cli.confirm, printCounts: false, checkConfirm: false },
      { log: deps.log, db: deps.db, openDb: deps.openDb, batchSize: deps.batchSize }
    );
  }

  if (cli.rss) {
    const code = await runRssPhase(
      { dumpPath, checkpointDir, fresh: false, now, printCounts: true },
      { log: deps.log, fetchImpl: deps.fetchImpl, lookup: deps.lookup, timeoutMs: deps.timeoutMs }
    );
    if (code !== 0) return code;
  }
  if (cli.apple) {
    return runApplePhase(
      { dumpPath, checkpointDir, now, printCounts: !cli.rss },
      { log: deps.log, fetchImpl: deps.fetchImpl, sleepFn: deps.sleepFn, nowMs: deps.nowMs }
    );
  }
  return 0;
}

async function counted(dumpPath: string, log: (line: string) => void, now: Date): Promise<{ kept: number } | null> {
  const dump = openLoggedDump(dumpPath, log);
  if (!dump) return null;
  try {
    return loadCounts(dump, now, log, true);
  } finally {
    dump.close();
  }
}

function isDirect(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("open-catalog/import.ts") || entry.endsWith("open-catalog/import.js");
}

async function main(): Promise<void> {
  let code = 1;
  try {
    code = await runImport(process.argv.slice(2), { log: (line) => console.log(line), openDb: maybeDb });
  } catch (err) {
    if (err instanceof DumpError) {
      console.error(err.kind === "schema" ? "Dump is missing a required column." : "Dump read failed.");
    } else if (err instanceof Error && (err.message === "Unknown flag." || err.message === "Missing a flag value." || err.message === "Bad number.")) {
      console.error(err.message);
    } else {
      console.error("Dump read failed.");
    }
    code = 1;
  }
  process.exit(code);
}

if (isDirect()) {
  void main();
}
