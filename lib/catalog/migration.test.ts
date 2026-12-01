import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PODCAST_INDEX_CREDIT } from "./credit";

const sql = readFileSync(join(__dirname, "../../supabase/migrations/104_open_catalog.sql"), "utf8");
const statements = sql
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");

describe("migration 104 open catalog", () => {
  it("creates one service-only table and does not mark itself applied", () => {
    expect(sql).toContain("NOT APPLIED");
    expect(sql).toContain(PODCAST_INDEX_CREDIT);
    expect(sql).not.toContain("by apply_migration");
    expect(statements).toContain("create table if not exists public.open_catalog");
    expect(statements).toContain("podcast_index_id bigint primary key");
    expect(statements).toContain("alter table public.open_catalog enable row level security");
    expect(statements).toContain("revoke all on table public.open_catalog from public");
    expect(statements).toContain("revoke all on table public.open_catalog from anon");
    expect(statements).toContain("revoke all on table public.open_catalog from authenticated");
    expect(statements).toContain(
      "grant select, insert, update, delete on table public.open_catalog to service_role"
    );
    expect(statements).toContain("check (source = 'podcast_index')");
    expect(statements).toContain("audience_confidence in ('low', 'medium', 'high')");
    expect(statements).toContain("jsonb_array_length(recent_episodes) <= 20");
    expect(statements).not.toMatch(/create policy/i);
    expect(statements).not.toMatch(/create\s+(or\s+replace\s+)?function/i);
    expect(statements).not.toMatch(/create\s+(or\s+replace\s+)?view/i);
    expect(statements).not.toMatch(/grant\s+[a-z_,\s]+\son\s+table\s+public\.open_catalog\s+to\s+anon\b/i);
    expect(statements).not.toMatch(
      /grant\s+[a-z_,\s]+\son\s+table\s+public\.open_catalog\s+to\s+authenticated\b/i
    );
  });
});
