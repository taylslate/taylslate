// Migration 107. Runs in PGlite against a minimal io_line_items table
// that already has the 085 column grants, including verified.
// Never uses a hosted database.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

const sql = readFileSync(join(__dirname, "107_lock_io_line_verified.sql"), "utf8");
const LINE = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1";

const prelude = `
create schema if not exists public;
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then
    create role anon nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then
    create role authenticated nologin;
  end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then
    create role service_role nologin bypassrls;
  end if;
end $$;
grant usage on schema public to authenticated, anon, service_role;

create table public.io_line_items (
  id uuid primary key,
  io_id uuid not null,
  format text not null,
  spot_format text,
  show_surface_id uuid,
  post_date date not null,
  guaranteed_downloads int not null,
  show_name text not null,
  placement text not null,
  is_scripted boolean not null default false,
  is_personal_experience boolean not null default false,
  reader_type text not null default 'host_read',
  content_type text not null default 'evergreen',
  pixel_required boolean not null default false,
  gross_rate numeric not null,
  gross_cpm numeric not null,
  price_type text not null,
  net_due numeric not null,
  actual_post_date date,
  actual_downloads int,
  episode_url text,
  ad_timestamp text,
  verified boolean not null default false,
  make_good_triggered boolean not null default false,
  make_good_reason text
);

grant select, insert on table public.io_line_items to authenticated;
revoke update, delete on table public.io_line_items from authenticated, anon, public;
grant update (
  format,
  spot_format,
  show_surface_id,
  post_date,
  guaranteed_downloads,
  show_name,
  placement,
  is_scripted,
  is_personal_experience,
  reader_type,
  content_type,
  pixel_required,
  gross_rate,
  gross_cpm,
  price_type,
  net_due,
  actual_post_date,
  actual_downloads,
  episode_url,
  ad_timestamp,
  verified,
  make_good_triggered,
  make_good_reason
) on table public.io_line_items to authenticated;
`;

const insertColumns = `
  id, io_id, format, post_date, guaranteed_downloads, show_name, placement,
  gross_rate, gross_cpm, price_type, net_due
`;

describe("migration 107 lock verified", () => {
  const db = new PGlite();

  async function rollback() {
    try {
      await db.exec("rollback");
    } catch {
      // No open transaction.
    }
  }

  async function asRole(role: "authenticated" | "service_role" | "postgres", statement: string) {
    try {
      await db.exec(`
        begin;
        set local role ${role};
        ${statement};
        commit;
      `);
    } catch (err) {
      await rollback();
      throw err;
    }
  }

  beforeAll(async () => {
    await db.exec(prelude);
    await db.exec(`
      do $$
      begin
        if not exists (select 1 from pg_roles where rolname = 'postgres') then
          create role postgres nologin;
        end if;
      end $$;
      grant select, insert, update, delete on table public.io_line_items to postgres;
    `);
    await db.exec(sql);
    await db.exec(`
      insert into public.io_line_items (
        ${insertColumns}
      ) values (
        '${LINE}', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
        'podcast', '2026-12-01', 1000, 'SEC3 Show', 'mid-roll',
        25, 25, 'cpm', 25
      );
    `);
  });

  it("documents that it was applied on 2026-12-05 and that 085 must not be re-run after", () => {
    expect(sql).toContain("Applied to production on 2026-12-05.");
    expect(sql).not.toContain("NOT applied.");
    expect(sql).toMatch(/\nbegin;\n/);
    expect(sql.trimEnd().endsWith("commit;")).toBe(true);
    expect(sql).toContain("Do not re-apply 085 after this file.");
    expect(sql).toContain("revoke update (verified)");
    const grant = sql.slice(sql.indexOf("grant update ("), sql.indexOf(") on table public.io_line_items to authenticated"));
    expect(grant).not.toMatch(/\bverified\b/);
  });

  it("lets an authenticated user update a non-verified column and keeps verified false", async () => {
    await asRole(
      "authenticated",
      `update public.io_line_items set gross_rate = 30 where id = '${LINE}'`
    );
    const row = await db.query<{ verified: boolean; gross_rate: string }>(
      `select verified, gross_rate::text from public.io_line_items where id = '${LINE}'`
    );
    expect(row.rows[0].verified).toBe(false);
    expect(Number(row.rows[0].gross_rate)).toBe(30);
  });

  it("rejects an authenticated update of verified", async () => {
    await expect(
      asRole(
        "authenticated",
        `update public.io_line_items set verified = true where id = '${LINE}'`
      )
    ).rejects.toThrow(/42501|permission denied/i);
    const row = await db.query<{ verified: boolean }>(
      `select verified from public.io_line_items where id = '${LINE}'`
    );
    expect(row.rows[0].verified).toBe(false);
  });

  it("rejects an authenticated insert that sets verified true", async () => {
    await expect(
      asRole(
        "authenticated",
        `
          insert into public.io_line_items (
            ${insertColumns}, verified
          ) values (
            'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2',
            'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
            'podcast', '2026-12-08', 1000, 'SEC3 Show', 'mid-roll',
            25, 25, 'cpm', 25, true
          )
        `
      )
    ).rejects.toThrow(/42501|verified insert rejected/i);
    const count = await db.query<{ n: string }>(
      `select count(*)::text as n from public.io_line_items where id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2'`
    );
    expect(count.rows[0].n).toBe("0");
  });

  it("stores false when an authenticated insert omits verified or sends false", async () => {
    await asRole(
      "authenticated",
      `
        insert into public.io_line_items (
          ${insertColumns}
        ) values (
          'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3',
          'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          'podcast', '2026-12-15', 1000, 'SEC3 Show', 'mid-roll',
          25, 25, 'cpm', 25
        );
        insert into public.io_line_items (
          ${insertColumns}, verified
        ) values (
          'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4',
          'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
          'podcast', '2026-12-22', 1000, 'SEC3 Show', 'mid-roll',
          25, 25, 'cpm', 25, false
        );
      `
    );
    const rows = await db.query<{ id: string; verified: boolean }>(
      `select id::text, verified from public.io_line_items
        where id in (
          'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3',
          'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4'
        )
        order by id`
    );
    expect(rows.rows).toEqual([
      { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3", verified: false },
      { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4", verified: false },
    ]);
  });

  it("lets service_role set verified true", async () => {
    await asRole(
      "service_role",
      `update public.io_line_items set verified = true where id = '${LINE}'`
    );
    const row = await db.query<{ verified: boolean }>(
      `select verified from public.io_line_items where id = '${LINE}'`
    );
    expect(row.rows[0].verified).toBe(true);
  });

  it("keeps the stored verified value when an authenticated update sets verified false", async () => {
    await db.exec(
      "grant update (verified) on table public.io_line_items to authenticated"
    );
    try {
      await asRole(
        "authenticated",
        `update public.io_line_items set verified = false where id = '${LINE}'`
      );
      const row = await db.query<{ verified: boolean }>(
        `select verified from public.io_line_items where id = '${LINE}'`
      );
      expect(row.rows[0].verified).toBe(true);
    } finally {
      await db.exec(
        "revoke update (verified) on table public.io_line_items from authenticated"
      );
    }
  });

  it("lets the postgres role change verified", async () => {
    await asRole(
      "postgres",
      `update public.io_line_items set verified = false where id = '${LINE}'`
    );
    const row = await db.query<{ verified: boolean }>(
      `select verified from public.io_line_items where id = '${LINE}'`
    );
    expect(row.rows[0].verified).toBe(false);
  });
});
