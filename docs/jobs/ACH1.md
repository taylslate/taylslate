# ACH1: US bank transfers on the deal payment surface

Migration `supabase/migrations/110_ach_bank_transfers.sql` is written and not applied. Nothing was applied on `ldtmhafewfifdizgfrnn`. No Stripe dashboard change. No live Stripe call. No Vercel env change.

A signed brand can save one US bank account on a deal, next to the card form. A delivered episode is charged off-session at the plan's bank fee. The host is paid only after `charge.succeeded`.

## Gates

Bank setup (`POST /api/deals/[id]/setup-intent` with `{ method: "us_bank_account" }`), in order:

1. `rejectSwitchedViewMoneyAction`
2. 401 if signed out
3. 404 if the deal is missing
4. 403 if the caller is not the brand
5. 409 if `brand_signed_at` is null
6. `already_saved` if `deals.payment_method_id` is set (one method per deal)
7. 409 `Bank transfer isn't available yet.` if the ACH columns are missing
8. `enforceDealBankSetup`: 10 per hour per user, fail closed
9. Stripe

A missing body or `{ method: "card" }` stays on the card path. That path does not use the bank limiter and still writes `setup_intent_id` plus the card client secret. The bank client secret is not stored.

`chargeForEpisode` keeps the delivery, ownership, and existing-payment checks. After that, `deals.payment_method_type` is read. Null or `card`, or a missing column, is the card charge. `us_bank_account` uses `getPlan(plan).bankFeePercentage` (Free 7%, Starter 5%, Operator 3%), requires `payment_method_id` and `mandate_id`, and does not fall back to the customer default.

`transferPayoutForPayment` returns null for a bank payment unless `settled_at` is set, status is `succeeded`, and `returned_at` is null. It does not insert a held row in that case. `transferEarlyPayoutForPayment` throws `PayoutNotClearedError`, which the early route maps to 409 `This payment hasn't cleared yet.`

## Events

`HANDLED_STRIPE_EVENTS` adds `payment_intent.processing`, `charge.failed`, and `setup_intent.requires_action`. Signature verification still runs before any database write.

`stripe_webhook_events` dedupes by event id. A row already `handled` or `ignored` does not run the handler. A row in `received` or `error`, or a missing table, fails open and runs the handler. Handlers stay idempotent.

Bank branches key off `payments.payment_method_type = us_bank_account` or SetupIntent `metadata.payment_method_kind`.

- `setup_intent.succeeded`: writes `payment_method_id`, `payment_method_type`, `mandate_id`, and `card_on_file_at` only when the deal has no method or already has this one. A different method logs `deal.payment_method_conflict` and writes nothing.
- `setup_intent.requires_action`: logs `deal.bank_verification_pending`. No write.
- `payment_intent.processing`: `pending` → `processing`. Logs `payment.processing`.
- `payment_intent.succeeded`: status `succeeded`. Does not set `settled_at` and does not transfer.
- `charge.succeeded`: status `succeeded`, `stripe_charge_id`, `settled_at`, then `transferPayoutForPayment`. This is the only place `settled_at` is written.
- `payment_intent.payment_failed` and `charge.failed`: one failure. Before settle, status `failed` and `failure_code`, no transfer. After settle, status `failed`, `returned_at` set, `settled_at` kept.
- A failed, disputed, or returned row is not moved back to `succeeded`.
- `charge.dispute.created`: the existing disputed write stays. A transferred bank payout also logs `payout.at_risk_return` with reason `dispute`.

## Statuses

Payments already allow `pending`, `processing`, `succeeded`, `failed`, `disputed`. ACH uses `processing` until the charge succeeds.

Brand copy: processing is "Processing. Your bank payment clears in about 4 business days." Succeeded is "Paid". Failed with no `returned_at` is "Payment failed. Contact support to update your payment method." `returned_at` is "Returned by your bank".

Host copy: processing is "Brand paid by bank transfer. Your payout goes out once it clears, about 4 business days." Succeeded is "Cleared". Failed or returned is "Brand payment didn't clear. No payout yet." The host does not see the bank account, the mandate, or the fee.

The list renders only when the deal has a payment. Card rows stay "Paid", "Pending", or "Failed".

## Idempotency keys

- Card PaymentIntent: `pi:v3:{dealId}:{ioLineItemId}`. Unchanged.
- Bank PaymentIntent: `pi-bank:v1:{dealId}:{ioLineItemId}`.
- Transfer: `transfer:v2:{paymentId}`. Unchanged. `source_transaction` is the charge.
- Early transfer: `transfer-early:v2:{paymentId}`. Unchanged.
- Webhook ledger: primary key `event_id`.

## Late return

A bank can pull a cleared ACH payment back after the host was paid. This job does not reverse the transfer and does not deduct from the host. The payment is marked failed, `returned_at` is set, `settled_at` stays for the audit, and if a payout row already has `stripe_transfer_id` the handler logs `payout.at_risk_return` (`payment_id`, `deal_id`, `amount_cents`) and `console.error("ach_return_after_transfer")` for Sentry. Ops handles it by hand.

If the return lands before the transfer, including a held payout whose owner is not verified yet, the payout gate refuses and no transfer is created.

## Open questions (locked 2026-12-12)

1. Late return after the host was paid: no automatic clawback. Flag the payout at risk.
2. Stripe's ACH cost (0.8%, $5 cap) stays inside the platform fee. No new line item.
3. A failed bank charge is not retried and does not send a new email.
4. One saved payment method per deal. Switching is out of scope.

## Not in this job

No edit to `lib/billing/plans.ts`. No card SetupIntent or PaymentIntent param change. No `transfer_data`. No Financial Connections balances, ownership, or transactions. No Instant Bank Payments, Link, Tax, escrow, new cron, or retry. Settings card manager stays card-only. Migration 110 is not applied.
