// Migration 111. Runs in PGlite. Never uses a hosted database.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const sql072 = readFileSync(join(__dirname, "072_lock_money_columns.sql"), "utf8");
const sql111 = readFileSync(join(__dirname, "111_all_in_platform_fees.sql"), "utf8");

const FREE = "11111111-1111-4111-8111-111111111111";
const PILOT = "22222222-2222-4222-8222-222222222222";
const SCALE = "33333333-3333-4333-8333-333333333333";
const CUSTOM = "44444444-4444-4444-8444-444444444444";
const ENSURED = "55555555-5555-4555-8555-555555555555";

const fixture = `
create role authenticated nologin;
create role anon nologin;
create role service_role nologin bypassrls;

create schema if not exists auth;
create or replace function auth.role()
returns text
language sql
stable
as $$
  select case
    when nullif(current_setting('request.jwt.claims', true), '') is null then null
    else nullif(current_setting('request.jwt.claims', true), '')::json ->> 'role'
  end
$$;
grant usage on schema auth to authenticated, service_role;
grant execute on function auth.role() to authenticated, service_role;

create table public.profiles (
  id uuid primary key,
  email text not null,
  full_name text,
  role text not null,
  tier text not null default 'free',
  stripe_customer_id text,
  stripe_subscription_id text,
  stripe_connect_account_id text,
  campaigns_this_month integer not null default 0,
  plan text not null default 'pay_as_you_go',
  platform_fee_percentage numeric(5, 4) not null default 0.10,
  seat_count integer not null default 1,
  subscription_status text not null default 'none'
);

create table public.payments (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid,
  status text,
  stripe_payment_intent_id text
);

grant select, insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete, truncate, references, trigger on public.payments to authenticated;
grant select, insert, update, delete on public.profiles to service_role;
grant select, insert, update, delete on public.payments to service_role;

alter table public.profiles enable row level security;
alter table public.payments enable row level security;

create policy "Users insert own profile" on public.profiles
  for insert to authenticated with check (true);
`;

describe("migration 111", () => {
  const db = new PGlite();

  beforeAll(async () => {
    await db.exec(fixture);
    await db.exec(sql072);
    await db.exec(`
      insert into public.profiles (id, email, role, tier, plan, platform_fee_percentage)
      values
        ('${FREE}', 'free@example.com', 'brand', 'free', 'pay_as_you_go', 0.10),
        ('${PILOT}', 'pilot@example.com', 'brand', 'free', 'starter', 0.08),
        ('${SCALE}', 'scale@example.com', 'brand', 'free', 'operator', 0.06),
        ('${CUSTOM}', 'custom@example.com', 'brand', 'free', 'pay_as_you_go', 0.09);
    `);
    await db.exec(sql111);
    await db.exec(sql111);
  }, 30_000);

  afterAll(async () => {
    await db.close();
  });

  async function asRole(role: string, statement: string) {
    await db.exec(`set role ${role}`);
    try {
      return await db.query(statement);
    } finally {
      await db.exec("reset role");
    }
  }

  it("sets the column default to 0.07", async () => {
    const row = await db.query<{ column_default: string }>(`
      select column_default
        from information_schema.columns
       where table_schema = 'public'
         and table_name = 'profiles'
         and column_name = 'platform_fee_percentage'
    `);
    expect(row.rows[0]?.column_default).toMatch(/0\.07/);
  });

  it("backfills locked public-plan card rates and leaves a custom rate alone", async () => {
    const rows = await db.query<{ id: string; platform_fee_percentage: string }>(`
      select id::text, platform_fee_percentage::text
        from public.profiles
       order by email
    `);
    const byId = Object.fromEntries(
      rows.rows.map((row) => [row.id, Number(row.platform_fee_percentage)])
    );
    expect(byId[FREE]).toBeCloseTo(0.07);
    expect(byId[PILOT]).toBeCloseTo(0.05);
    expect(byId[SCALE]).toBeCloseTo(0.04);
    expect(byId[CUSTOM]).toBeCloseTo(0.09);
  });

  it("lets an ensureProfile insert land on the new 0.07 default", async () => {
    await asRole(
      "authenticated",
      `insert into public.profiles (id, email, full_name, role, tier)
       values ('${ENSURED}', 'ensured@example.com', '', 'brand', 'free')`
    );
    const row = await db.query<{ platform_fee_percentage: string }>(
      `select platform_fee_percentage::text from public.profiles where id = '${ENSURED}'`
    );
    expect(Number(row.rows[0]?.platform_fee_percentage)).toBeCloseTo(0.07);
  });
});
