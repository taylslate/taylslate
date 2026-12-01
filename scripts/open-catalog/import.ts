// Local open-catalog import. Dry run is the default.
// Writes require --commit and --confirm equal to the kept count.
// This file does not call the Podcast Index API.

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { parseArgs } from "../../lib/catalog/args";
import { DumpError, downloadDump } from "../../lib/catalog/dump";
import { OPEN_CATALOG_TABLE } from "../../lib/catalog/rows";
import { runOpenCatalog, type CatalogDb } from "../../lib/catalog/run";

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

function adapt(client: SupabaseClient): CatalogDb {
  return {
    async upsertOpenCatalog(rows) {
      const { error } = await client.from(OPEN_CATALOG_TABLE).upsert(rows, { onConflict: "podcast_index_id" });
      return { error: error ? { code: error.code } : null };
    },
  };
}

async function maybeDb(): Promise<CatalogDb | null> {
  loadEnv();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) return null;
  const client = createClient(url, serviceKey, { auth: { persistSession: false } });
  return adapt(client);
}

function isDirect(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("open-catalog/import.ts") || entry.endsWith("open-catalog/import.js");
}

async function main(): Promise<void> {
  let code = 1;
  try {
    const cli = parseArgs(process.argv.slice(2));
    const checkpointDir = resolve(process.cwd(), cli.checkpointDir ?? ".open-catalog");
    const dumpPath = cli.dumpPath
      ? resolve(process.cwd(), cli.dumpPath)
      : existsSync(resolve(checkpointDir, "podcastindex_feeds.db"))
        ? resolve(checkpointDir, "podcastindex_feeds.db")
        : await downloadDump(checkpointDir);
    code = await runOpenCatalog(
      {
        dumpPath,
        checkpointDir,
        commit: cli.commit,
        confirm: cli.confirm,
        rss: cli.rss,
        apple: cli.apple,
        fresh: cli.fresh,
        now: new Date(),
      },
      {
        log: (line) => console.log(line),
        openDb: cli.commit ? maybeDb : undefined,
      }
    );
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
