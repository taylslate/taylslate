// Migration 110. Runs in PGlite. Never uses a hosted database.
// Not applied. Apply only after the code PR is merged and deployed, and only when Chris names 110.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { beforeAll, describe, expect, it } from "vitest";

const sql = readFileSync(join(__dirname, "110_ach_bank_transfers.sql"), "utf8");

const DEAL = "11111111-1111-4111-8111-111111111111";
const PAYMENT = "22222222-2222-4222-8222-222222222222";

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

grant usage on schema public to anon, authenticated, service_role;

create table public.deals (
  id uuid primary key,
  status text
);

create table public.payments (
  id uuid primary key,
  deal_id uuid,
  status text
);

insert into public.deals (id, status) values ('${DEAL}', 'brand_signed');
insert into public.payments (id, deal_id, status) values ('${PAYMENT}', '${DEAL}', 'succeeded');
`;

describe("migration 110", () => {
  const db = new PGlite();

  beforeAll(async () => {
    await db.exec(prelude);
  });

  it("names the apply rule and does not touch payments_status_check", () => {
    expect(sql).toContain(
      "Not applied. Apply only after the code PR is merged and deployed, and only when Chris names 110."
    );
    expect(sql).not.toMatch(/drop constraint if exists payments_status_check/i);
  });

  it("adds columns, defaults, checks, the ledger, and is safe to run twice", async () => {
    await db.exec(sql);

    const dealCols = await db.query<{ column_name: string; is_nullable: string }>(
      `select column_name, is_nullable
       from information_schema.columns
       where table_schema = 'public' and table_name = 'deals'
         and column_name in ('payment_method_type', 'bank_setup_intent_id', 'mandate_id')
       order by column_name`
    );
    expect(dealCols.rows.map((row) => row.column_name)).toEqual([
      "bank_setup_intent_id",
      "mandate_id",
      "payment_method_type",
    ]);

    const payCols = await db.query<{ column_name: string; column_default: string | null }>(
      `select column_name, column_default
       from information_schema.columns
       where table_schema = 'public' and table_name = 'payments'
         and column_name in ('payment_method_type', 'stripe_charge_id', 'returned_at', 'failure_code')
       order by column_name`
    );
    expect(payCols.rows.map((row) => row.column_name)).toEqual([
      "failure_code",
      "payment_method_type",
      "returned_at",
      "stripe_charge_id",
    ]);
    const typeDefault = payCols.rows.find((row) => row.column_name === "payment_method_type");
    expect(typeDefault?.column_default).toContain("card");

    const existingDeal = await db.query<{ payment_method_type: string | null }>(
      `select payment_method_type from public.deals where id = '${DEAL}'`
    );
    expect(existingDeal.rows[0].payment_method_type).toBeNull();

    const existingPayment = await db.query<{ payment_method_type: string }>(
      `select payment_method_type from public.payments where id = '${PAYMENT}'`
    );
    expect(existingPayment.rows[0].payment_method_type).toBe("card");

    await expect(
      db.exec(`update public.deals set payment_method_type = 'wire' where id = '${DEAL}'`)
    ).rejects.toThrow(/deals_payment_method_type_check/);
    await expect(
      db.exec(`update public.payments set payment_method_type = 'sepa_debit' where id = '${PAYMENT}'`)
    ).rejects.toThrow(/payments_payment_method_type_check/);

    const index = await db.query<{ indexdef: string }>(
      `select indexdef from pg_indexes where indexname = 'deals_bank_setup_intent_id_idx'`
    );
    expect(index.rows[0].indexdef.toLowerCase()).toContain("where");
    expect(index.rows[0].indexdef).toContain("bank_setup_intent_id");

    const rls = await db.query<{ relrowsecurity: boolean }>(
      `select relrowsecurity from pg_class
       where oid = 'public.stripe_webhook_events'::regclass`
    );
    expect(rls.rows[0].relrowsecurity).toBe(true);

    const policies = await db.query<{ polname: string }>(
      `select polname from pg_policy where polrelid = 'public.stripe_webhook_events'::regclass`
    );
    expect(policies.rows).toEqual([]);

    const grants = await db.query<{ grantee: string; privilege_type: string }>(
      `select grantee, privilege_type
       from information_schema.table_privileges
       where table_schema = 'public' and table_name = 'stripe_webhook_events'
         and grantee in ('anon', 'authenticated', 'service_role')
       order by grantee, privilege_type`
    );
    expect(grants.rows.filter((row) => row.grantee === "anon")).toEqual([]);
    expect(grants.rows.filter((row) => row.grantee === "authenticated")).toEqual([]);
    expect(grants.rows.filter((row) => row.grantee === "service_role").map((row) => row.privilege_type)).toEqual([
      "INSERT",
      "SELECT",
      "UPDATE",
    ]);

    await expect(asRole(db, "anon", `select * from public.stripe_webhook_events`)).rejects.toThrow(
      /permission denied/
    );
    await expect(
      asRole(
        db,
        "authenticated",
        `insert into public.stripe_webhook_events (event_id, event_type) values ('evt_no', 'charge.succeeded')`
      )
    ).rejects.toThrow(/permission denied/);

    const inserted = await asRole(
      db,
      "service_role",
      `insert into public.stripe_webhook_events (event_id, event_type)
       values ('evt_ok', 'charge.succeeded')
       returning event_id, outcome`
    );
    expect(inserted.rows[0]).toMatchObject({ event_id: "evt_ok", outcome: "received" });

    await expect(
      db.exec(
        `insert into public.stripe_webhook_events (event_id, event_type, outcome)
         values ('evt_bad', 'charge.succeeded', 'nope')`
      )
    ).rejects.toThrow(/stripe_webhook_events_outcome_check/);

    await db.exec(sql);
    const again = await db.query<{ payment_method_type: string }>(
      `select payment_method_type from public.payments where id = '${PAYMENT}'`
    );
    expect(again.rows[0].payment_method_type).toBe("card");
    const constraints = await db.query<{ conname: string }>(
      `select conname from pg_constraint
       where conname in (
         'deals_payment_method_type_check',
         'payments_payment_method_type_check',
         'stripe_webhook_events_outcome_check'
       )
       order by conname`
    );
    expect(constraints.rows.map((row) => row.conname)).toEqual([
      "deals_payment_method_type_check",
      "payments_payment_method_type_check",
      "stripe_webhook_events_outcome_check",
    ]);
  });
});

async function asRole(
  db: PGlite,
  role: string,
  statement: string
): Promise<{ rows: Array<Record<string, unknown>> }> {
  await db.exec(`set role ${role}`);
  try {
    return db.query(statement);
  } finally {
    await db.exec("reset role");
  }
}
