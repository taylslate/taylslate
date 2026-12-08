// Migration 108. Runs in PGlite. Never uses a hosted database.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

const sql = readFileSync(join(__dirname, "108_deals_ad_type.sql"), "utf8");
const DEAL = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1";
const PROFILE = "cccccccc-cccc-4ccc-8ccc-ccccccccccc1";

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

create table public.profiles (
  id uuid primary key
);

create table public.deals (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid,
  show_id uuid,
  brand_id uuid,
  agent_id uuid,
  agency_id uuid,
  status text not null default 'planning',
  num_episodes int,
  placement text,
  ad_format text,
  price_type text,
  cpm_rate numeric,
  gross_cpm numeric,
  guaranteed_downloads int,
  net_per_episode numeric,
  gross_per_episode numeric,
  total_net numeric,
  total_gross numeric,
  is_scripted boolean,
  is_personal_experience boolean,
  reader_type text,
  content_type text,
  pixel_required boolean,
  competitor_exclusion text[],
  exclusivity_days int,
  rofr_days int,
  flight_start date,
  flight_end date,
  notes text,
  docusign_envelope_id text
);

create table public.insertion_orders (
  id uuid primary key,
  deal_id uuid not null,
  sent_at timestamptz,
  status text not null default 'draft'
);

grant select on table public.deals to authenticated;
revoke update, delete on table public.deals from authenticated, anon, public;
revoke insert on table public.deals from authenticated, anon, public;
grant insert (
  campaign_id, show_id, brand_id, agent_id, agency_id, status, num_episodes,
  placement, ad_format, price_type, cpm_rate, gross_cpm, guaranteed_downloads,
  net_per_episode, gross_per_episode, total_net, total_gross, is_scripted,
  is_personal_experience, reader_type, content_type, pixel_required,
  competitor_exclusion, exclusivity_days, rofr_days, flight_start, flight_end, notes
) on table public.deals to authenticated;
grant select, insert, update, delete on table public.deals to service_role;
grant select, insert, update, delete on table public.profiles to authenticated, service_role;
grant select, insert, update, delete on table public.insertion_orders to service_role;
`;

describe("migration 108 deals ad type", () => {
  const db = new PGlite();

  async function rollback() {
    try {
      await db.exec("rollback");
    } catch {
      // No open transaction.
    }
  }

  async function asRole(role: "authenticated" | "service_role", statement: string) {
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
    await db.exec(sql);
    await db.exec(`
      insert into public.profiles (id) values ('${PROFILE}');
      insert into public.deals (id, brand_id, status, num_episodes, placement, ad_format, price_type, cpm_rate, guaranteed_downloads, net_per_episode, total_net, flight_start, flight_end)
      values ('${DEAL}', '${PROFILE}', 'planning', 1, 'mid-roll', 'host_read', 'cpm', 25, 1000, 25, 25, '2026-12-01', '2026-12-08');
    `);
  });

  it("is written and not applied, and does not re-grant client writes of ad_type", () => {
    expect(sql).toContain("NOT applied.");
    expect(sql).toContain("Do not re-apply 085");
    expect(sql).toContain("deals_ad_type_check");
    expect(sql).toContain("revoke insert (ad_type), update (ad_type)");
    expect(sql).toContain("grant select, insert, update, delete on table public.deals to service_role");
    expect(sql).not.toMatch(/grant insert \([\s\S]*ad_type/);
    expect(sql).toContain("deals_lock_ad_type");
    expect(sql).toContain("brand_statement_sends");
    expect(sql).toContain("brand_statement_opt_out_at");
  });

  it("rejects an authenticated insert or update that names ad_type", async () => {
    await expect(
      asRole(
        "authenticated",
        `insert into public.deals (brand_id, status, ad_type) values ('${PROFILE}', 'planning', 'package')`
      )
    ).rejects.toThrow(/42501|permission denied/i);
    await expect(
      asRole("authenticated", `update public.deals set ad_type = 'package' where id = '${DEAL}'`)
    ).rejects.toThrow(/42501|permission denied/i);
  });

  it("stores host_read when an authenticated insert omits ad_type", async () => {
    await asRole(
      "authenticated",
      `insert into public.deals (brand_id, status, num_episodes, placement, ad_format, price_type, cpm_rate, guaranteed_downloads, net_per_episode, total_net, flight_start, flight_end)
       values ('${PROFILE}', 'planning', 1, 'mid-roll', 'host_read', 'cpm', 25, 1000, 25, 25, '2026-12-01', '2026-12-08')`
    );
    const row = await db.query<{ ad_type: string }>(
      `select ad_type from public.deals where brand_id = '${PROFILE}' and id <> '${DEAL}'`
    );
    expect(row.rows[0].ad_type).toBe("host_read");
  });

  it("lets service_role set package while draft and raises after send", async () => {
    await asRole("service_role", `update public.deals set ad_type = 'package' where id = '${DEAL}'`);
    const draft = await db.query<{ ad_type: string }>(`select ad_type from public.deals where id = '${DEAL}'`);
    expect(draft.rows[0].ad_type).toBe("package");
    await db.exec(`
      insert into public.insertion_orders (id, deal_id, status, sent_at)
      values ('dddddddd-dddd-4ddd-8ddd-ddddddddddd1', '${DEAL}', 'sent', now());
    `);
    await expect(
      asRole("service_role", `update public.deals set ad_type = 'host_read' where id = '${DEAL}'`)
    ).rejects.toThrow(/check_violation|frozen/i);
    await db.exec(`
      update public.insertion_orders set sent_at = null, status = 'draft' where deal_id = '${DEAL}';
      update public.deals set docusign_envelope_id = 'env-1' where id = '${DEAL}';
    `);
    await expect(
      asRole("service_role", `update public.deals set ad_type = 'host_read' where id = '${DEAL}'`)
    ).rejects.toThrow(/check_violation|frozen/i);
  });

  it("keeps the statement opt-out column off the client write path", async () => {
    await asRole(
      "authenticated",
      `update public.profiles set brand_statement_opt_out_at = now() where id = '${PROFILE}'`
    );
    const row = await db.query<{ brand_statement_opt_out_at: string | null }>(
      `select brand_statement_opt_out_at::text from public.profiles where id = '${PROFILE}'`
    );
    expect(row.rows[0].brand_statement_opt_out_at).toBeNull();
  });
});
