-- Migration 110 — US bank transfers (ACH Direct Debit) on the deal payment surface.
-- Not applied. Apply only after the code PR is merged and deployed, and only when Chris names 110.
--
-- Idempotent. Safe to paste again after a partial run.
-- Does not change payments_status_check. 'processing' is already allowed.
-- Null deals.payment_method_type means card (every existing row).

alter table public.deals add column if not exists payment_method_type text;
alter table public.deals add column if not exists bank_setup_intent_id text;
alter table public.deals add column if not exists mandate_id text;

alter table public.deals drop constraint if exists deals_payment_method_type_check;
alter table public.deals
  add constraint deals_payment_method_type_check
  check (
    payment_method_type is null
    or payment_method_type in ('card', 'us_bank_account')
  );

create index if not exists deals_bank_setup_intent_id_idx
  on public.deals (bank_setup_intent_id)
  where bank_setup_intent_id is not null;

alter table public.payments add column if not exists payment_method_type text not null default 'card';
alter table public.payments alter column payment_method_type set default 'card';

alter table public.payments drop constraint if exists payments_payment_method_type_check;
alter table public.payments
  add constraint payments_payment_method_type_check
  check (payment_method_type in ('card', 'us_bank_account'));

alter table public.payments add column if not exists stripe_charge_id text;
alter table public.payments add column if not exists returned_at timestamptz;
alter table public.payments add column if not exists failure_code text;

create table if not exists public.stripe_webhook_events (
  event_id text primary key,
  event_type text not null,
  received_at timestamptz not null default now(),
  outcome text not null default 'received'
);

alter table public.stripe_webhook_events drop constraint if exists stripe_webhook_events_outcome_check;
alter table public.stripe_webhook_events
  add constraint stripe_webhook_events_outcome_check
  check (outcome in ('received', 'handled', 'ignored', 'error'));

alter table public.stripe_webhook_events enable row level security;

revoke all on public.stripe_webhook_events from anon, authenticated;
grant select, insert, update on public.stripe_webhook_events to service_role;
