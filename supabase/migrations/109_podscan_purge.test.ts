// Migration 109. Runs in PGlite. Never uses a hosted database.
// Not applied. Apply only after the code PR is merged and deployed, and only when Chris names 109.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

const sql = readFileSync(join(__dirname, "109_podscan_purge.sql"), "utf8");

const SEED = "11111111-1111-4111-8111-111111111111";
const DISCOVERY = "22222222-2222-4222-8222-222222222222";
const BOTH = "33333333-3333-4333-8333-333333333333";
const CLAIMED = "44444444-4444-4444-8444-444444444444";
const OWNER = "55555555-5555-4555-8555-555555555555";
const FLAT = "66666666-6666-4666-8666-666666666666";
const YT = "77777777-7777-4777-8777-777777777777";
const OUTREACH = "88888888-8888-4888-8888-888888888888";
const CAMP = "99999999-9999-4999-8999-999999999999";

const prelude = `
create schema if not exists public;
create schema if not exists auth;
create schema if not exists private;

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

grant usage on schema public to anon, authenticated, service_role;

create table if not exists auth.users (
  id uuid primary key,
  email text,
  email_confirmed_at timestamptz
);

create or replace function auth.uid()
returns uuid
language sql
stable
as $$ select null::uuid $$;

create table public.shows (
  id uuid primary key,
  name text,
  slug text,
  contact_email text,
  data_sources text[] not null default '{}',
  audience_size numeric,
  audience_purchase_power numeric,
  rate_card jsonb not null default '{}'::jsonb,
  price_type text,
  is_claimed boolean,
  ownership_status text,
  min_buy numeric,
  podscan_id text
);

create table public.show_profiles (
  id uuid primary key,
  user_id uuid,
  podscan_id text
);

create table public.outreaches (
  id uuid primary key,
  campaign_id uuid,
  show_id uuid,
  podscan_id text,
  response_status text,
  sent_to_email text,
  show_signed_at timestamptz,
  constraint outreaches_unique_per_campaign_show unique (campaign_id, show_id, podscan_id)
);

create table public.deals (
  id uuid primary key,
  show_id uuid,
  show_profile_id uuid,
  outreach_id uuid,
  status text,
  show_signed_at timestamptz
);

create table public.show_ownership_proofs (
  show_id uuid,
  user_id uuid,
  status text
);

create table public.domain_events (
  actor_id uuid,
  entity_type text,
  entity_id uuid,
  event_type text
);

create table public.podscan_catalog (
  podscan_id text primary key
);

create table public.show_contacts (
  show_id uuid,
  podscan_id text not null references public.podscan_catalog (podscan_id) on delete cascade,
  source text not null,
  email text not null,
  constraint show_contacts_source_check check (source in ('podscan', 'apple_rss')),
  constraint show_contacts_podscan_id_source_email_key unique (podscan_id, source, email)
);

create or replace function private.show_profiles_guard_podscan_id()
returns trigger
language plpgsql
as $$
begin
  return new;
end;
$$;

create trigger show_profiles_guard_podscan_id
  before insert or update on public.show_profiles
  for each row execute function private.show_profiles_guard_podscan_id();

create or replace function private.show_edit_grant(target_show uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select false;
$$;

revoke all on function private.show_edit_grant(uuid) from public;
revoke all on function private.show_edit_grant(uuid) from anon;
revoke all on function private.show_edit_grant(uuid) from authenticated;
grant execute on function private.show_edit_grant(uuid) to authenticated;
grant execute on function private.show_edit_grant(uuid) to service_role;

create or replace function public.cleanup_test_data()
returns void
language sql
as $$ select null::void $$;

comment on function public.cleanup_test_data() is 'Podscan rows are left for a later cleanup.';

grant select, insert, update, delete on public.podscan_catalog to service_role;
grant select on public.shows to authenticated;
`;

type Priv = { grantee: string; object: string; privilege: string };

describe("migration 109", () => {
  const db = new PGlite();

  beforeAll(async () => {
    await db.exec(prelude);
  });

  it("is written only and names the apply rule", () => {
    expect(sql).toContain("Not applied. Apply only after the code PR is merged and deployed, and only when Chris names 109. Do not re-apply 085.");
    expect(sql).toContain("No new public table is added; no GRANT or RLS change; anon holds nothing in public and still holds nothing.");
    expect(sql).toContain("sc.source = 'apple_rss'");
    expect(sql).not.toContain("sc.source in ('podscan', 'apple_rss')");
  });

  it("clears derived numbers once, keeps show-owned rows, and is a no-op the second time", async () => {
    await db.exec(`
      insert into public.podscan_catalog (podscan_id) values ('pd_both'), ('pd_contact');
      insert into public.shows (
        id, name, data_sources, audience_size, audience_purchase_power, rate_card, price_type,
        is_claimed, ownership_status, min_buy, podscan_id
      ) values
        ('${SEED}', '[SEED] One', array['seed'], 25000, 10, '{}'::jsonb, 'cpm', false, 'unclaimed', null, null),
        ('${DISCOVERY}', 'Discovery Only', array['discovery'], 40000, 20, '{"midroll_cpm":22,"preroll_cpm":15}'::jsonb, 'cpm', false, 'unclaimed', null, null),
        ('${BOTH}', 'Both Sources', array['discovery','podscan'], 80000, 30, '{"midroll_cpm":28}'::jsonb, 'cpm', false, 'unclaimed', null, 'pd_both'),
        ('${CLAIMED}', 'Claimed', array['discovery'], 12000, 5, '{"midroll_cpm":18}'::jsonb, 'cpm', true, 'unclaimed', null, 'pd_claimed'),
        ('${OWNER}', 'Owner Source', array['discovery','show_owner'], 9000, 4, '{"midroll_cpm":18}'::jsonb, 'cpm', false, 'unclaimed', null, null),
        ('${FLAT}', 'Flat And Cpm', array['discovery'], null, null, '{"flat_rate":5000,"midroll_cpm":25}'::jsonb, 'cpm', false, 'unclaimed', null, null),
        ('${YT}', 'YouTube Flat', array['discovery'], null, null, '{"flat_rate":2000}'::jsonb, 'flat_rate', false, 'unclaimed', null, null);
      insert into public.outreaches (id, campaign_id, show_id, podscan_id)
      values ('${OUTREACH}', '${CAMP}', null, 'pd_both');
      insert into public.show_contacts (show_id, podscan_id, source, email)
      values
        ('${BOTH}', 'pd_both', 'apple_rss', 'host@show.test'),
        (null, 'pd_contact', 'podscan', 'old@show.test');
    `);

    const grantsBefore = await privilegeRows(db);
    const executeBefore = await executeGrants(db);

    await db.exec(sql);

    const outreach = await db.query<{ show_id: string }>(
      `select show_id::text from public.outreaches where id = '${OUTREACH}'`
    );
    expect(outreach.rows[0].show_id).toBe(BOTH);

    const seed = await db.query<{ audience_size: string; rate_card: { midroll_cpm?: number } }>(
      `select audience_size::text, rate_card from public.shows where id = '${SEED}'`
    );
    expect(seed.rows[0].audience_size).toBe("25000");
    expect(seed.rows[0].rate_card).toEqual({});

    const cleared = await db.query<{ id: string; audience_size: string | null; power: string | null; rate_card: Record<string, number>; sources: string[] }>(
      `select id::text, audience_size::text, audience_purchase_power::text as power, rate_card, data_sources as sources
       from public.shows where id in ('${DISCOVERY}', '${BOTH}', '${FLAT}') order by id`
    );
    for (const row of cleared.rows) {
      expect(row.audience_size).toBeNull();
      expect(row.power).toBeNull();
      expect(row.rate_card.midroll_cpm).toBeUndefined();
      expect(row.sources).not.toContain("podscan");
    }
    const flat = cleared.rows.find((row) => row.id === FLAT);
    expect(flat?.rate_card).toEqual({ flat_rate: 5000 });

    const kept = await db.query<{ id: string; audience_size: string; rate_card: { midroll_cpm?: number } }>(
      `select id::text, audience_size::text, rate_card from public.shows where id in ('${CLAIMED}', '${OWNER}') order by id`
    );
    expect(kept.rows.every((row) => row.audience_size != null && row.rate_card.midroll_cpm != null)).toBe(true);

    const youtube = await db.query<{ rate_card: { flat_rate: number } }>(
      `select rate_card from public.shows where id = '${YT}'`
    );
    expect(youtube.rows[0].rate_card).toEqual({ flat_rate: 2000 });

    const contacts = await db.query<{ source: string }>(`select source from public.show_contacts`);
    expect(contacts.rows).toEqual([{ source: "apple_rss" }]);

    const catalog = await db.query<{ name: string }>(
      `select table_name as name from information_schema.tables where table_schema = 'public' and table_name = 'podscan_catalog'`
    );
    expect(catalog.rows).toEqual([]);

    const columns = await db.query<{ column_name: string }>(
      `select column_name from information_schema.columns
       where table_schema = 'public' and column_name ilike '%podscan%'`
    );
    expect(columns.rows).toEqual([]);

    const routines = await db.query<{ routine_name: string }>(
      `select routine_name from information_schema.routines where routine_name ilike '%podscan%'`
    );
    expect(routines.rows).toEqual([]);

    const guard = await db.query<{ tgname: string }>(
      `select tgname from pg_trigger where tgname = 'show_profiles_guard_podscan_id'`
    );
    expect(guard.rows).toEqual([]);

    const body = await db.query<{ def: string }>(
      `select pg_get_functiondef('private.show_edit_grant(uuid)'::regprocedure) as def`
    );
    expect(body.rows[0].def).toContain("sc.source = 'apple_rss'");
    expect(body.rows[0].def).not.toContain("podscan");
    expect(body.rows[0].def.toLowerCase()).toContain("security definer");
    expect(body.rows[0].def.toLowerCase()).toMatch(/search_path/);

    const comment = await db.query<{ description: string }>(
      `select obj_description('public.cleanup_test_data()'::regprocedure) as description`
    );
    expect(comment.rows[0].description).toMatch(/Podscan/);

    const grantsAfter = await privilegeRows(db);
    const executeAfter = await executeGrants(db);
    expect(executeAfter).toEqual(executeBefore);
    expect(extraPrivileges(grantsBefore, grantsAfter)).toEqual([]);

    const fingerprint = await snapshotShows(db);
    await db.exec(sql);
    expect(await snapshotShows(db)).toEqual(fingerprint);
    const outreachAgain = await db.query<{ show_id: string }>(
      `select show_id::text from public.shows s join public.outreaches o on o.show_id = s.id where o.id = '${OUTREACH}'`
    );
    expect(outreachAgain.rows[0].show_id).toBe(BOTH);
  });
});

async function privilegeRows(db: PGlite): Promise<Priv[]> {
  const tables = await db.query<Priv>(`
    select grantee, table_schema || '.' || table_name as object, privilege_type as privilege
    from information_schema.table_privileges
    where table_schema = 'public' and grantee in ('anon', 'authenticated')
  `);
  const columns = await db.query<Priv>(`
    select grantee, table_schema || '.' || table_name || '.' || column_name as object, privilege_type as privilege
    from information_schema.column_privileges
    where table_schema = 'public' and grantee in ('anon', 'authenticated')
  `);
  const routines = await db.query<Priv>(`
    select grantee, routine_schema || '.' || routine_name as object, privilege_type as privilege
    from information_schema.routine_privileges
    where grantee in ('anon', 'authenticated')
      and routine_schema in ('public', 'private')
  `);
  return [...tables.rows, ...columns.rows, ...routines.rows].sort(byPriv);
}

async function executeGrants(db: PGlite): Promise<Priv[]> {
  const rows = await db.query<Priv>(`
    select grantee, routine_schema || '.' || routine_name as object, privilege_type as privilege
    from information_schema.routine_privileges
    where routine_name = 'show_edit_grant'
    order by grantee, privilege_type
  `);
  return rows.rows;
}

function extraPrivileges(before: Priv[], after: Priv[]): Priv[] {
  const held = new Set(before.map(privKey));
  return after.filter((row) => !held.has(privKey(row)));
}

function privKey(row: Priv): string {
  return `${row.grantee}|${row.object}|${row.privilege}`;
}

function byPriv(a: Priv, b: Priv): number {
  return privKey(a).localeCompare(privKey(b));
}

async function snapshotShows(db: PGlite): Promise<unknown[]> {
  const rows = await db.query(
    `select id::text, audience_size::text, audience_purchase_power::text, rate_card, data_sources
     from public.shows order by id`
  );
  return rows.rows;
}
