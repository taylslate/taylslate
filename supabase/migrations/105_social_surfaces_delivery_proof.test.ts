import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const sql = readFileSync(join(__dirname, "105_social_surfaces_delivery_proof.sql"), "utf8");
const statements = sql
  .split("\n")
  .filter((line) => !line.trim().startsWith("--"))
  .join("\n");

const ORIGINAL_TYPES = [
  "newsletter",
  "instagram",
  "tiktok",
  "reels",
  "shorts",
  "x",
  "linkedin",
  "patreon",
  "discord",
  "community",
  "live_event",
  "bonus_episode",
];

function grantColumns(): string[] {
  const match = statements.match(
    /grant select\s*\(([^)]*)\)\s*on public\.show_surfaces to authenticated/i
  );
  if (!match) return [];
  return match[1]
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

describe("migration 105 social surfaces and delivery proof", () => {
  it("adds the four columns", () => {
    expect(statements).toMatch(
      /alter table public\.show_surfaces add column if not exists handle text;/i
    );
    expect(statements).toMatch(
      /alter table public\.show_surfaces add column if not exists profile_url text;/i
    );
    expect(statements).toMatch(
      /alter table public\.io_line_items add column if not exists delivery_proof_url text;/i
    );
    expect(statements).toMatch(
      /alter table public\.io_line_items add column if not exists delivery_proof_submitted_at timestamptz;/i
    );
  });

  it("adds facebook and keeps the 044 surface types", () => {
    expect(statements).toMatch(/show_surfaces_type_check/);
    for (const type of [...ORIGINAL_TYPES, "facebook"]) {
      expect(statements).toContain(`'${type}'`);
    }
  });

  it("checks both urls as https", () => {
    expect(statements).toMatch(/show_surfaces_profile_url_check/);
    expect(statements).toMatch(/io_line_items_delivery_proof_url_check/);
    expect(statements).toMatch(/show_surfaces_handle_check/);
    expect(statements.match(/\^https:\/\//g)?.length).toBeGreaterThanOrEqual(2);
  });

  it("revokes anon and does not grant anon", () => {
    expect(statements).toMatch(
      /revoke all privileges on table public\.show_surfaces from anon;/i
    );
    expect(statements).toMatch(
      /revoke all privileges on table public\.show_surfaces from public;/i
    );
    expect(statements).not.toMatch(/grant\s+[a-z,\s]+\s+on\s+(?:table\s+)?public\.show_surfaces\s+to\s+anon/i);
    expect(statements).not.toMatch(/grant\s+[a-z,\s]+\s+on\s+(?:table\s+)?public\.io_line_items\s+to\s+anon/i);
  });

  it("revokes table select from authenticated and grants the other columns", () => {
    expect(statements).toMatch(
      /revoke select on table public\.show_surfaces from authenticated;/i
    );
    const columns = grantColumns();
    expect(columns).toContain("published");
    expect(columns).toContain("owner_user_id");
    expect(columns).toContain("show_id");
    expect(columns).toContain("price");
    expect(columns).not.toContain("handle");
    expect(columns).not.toContain("profile_url");
    expect(statements).toMatch(/alter table public\.show_surfaces enable row level security;/i);
  });

  it("does not grant authenticated an update on the proof columns", () => {
    expect(statements).not.toMatch(
      /grant\s+update\s*\([^)]*delivery_proof[^)]*\)\s*on\s+(?:table\s+)?public\.io_line_items\s+to\s+authenticated/i
    );
    expect(statements).toMatch(
      /grant select, insert, update, delete on public\.io_line_items to service_role;/i
    );
    expect(statements).toMatch(
      /grant select, insert, update, delete on public\.show_surfaces to service_role;/i
    );
  });

  it("strips proof writes with an invoker function and a trigger", () => {
    expect(statements).toMatch(
      /create or replace function private\.io_line_items_strip_delivery_proof\(\)/i
    );
    expect(statements).toMatch(/security invoker/i);
    expect(statements).toMatch(/set search_path = ''/i);
    expect(statements).toMatch(
      /revoke all on function private\.io_line_items_strip_delivery_proof\(\) from public;/i
    );
    expect(statements).toMatch(
      /revoke all on function private\.io_line_items_strip_delivery_proof\(\) from anon;/i
    );
    expect(statements).toMatch(
      /revoke all on function private\.io_line_items_strip_delivery_proof\(\) from authenticated;/i
    );
    expect(statements).toMatch(
      /drop trigger if exists io_line_items_strip_delivery_proof on public\.io_line_items;/i
    );
    expect(statements).toMatch(
      /create trigger io_line_items_strip_delivery_proof/i
    );
    expect(statements).toMatch(
      /execute function private\.io_line_items_strip_delivery_proof\(\);/i
    );
  });

  it("is idempotent", () => {
    expect(statements).toMatch(/add column if not exists/i);
    expect(statements).toMatch(/drop constraint if exists/i);
    expect(statements).toMatch(/create schema if not exists private;/i);
    expect(statements).toMatch(/create or replace function/i);
    expect(statements).toMatch(/drop trigger if exists/i);
  });
});
