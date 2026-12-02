# RELAY2: Resend inbound relay

Replies to a per-outreach address at `reply.taylslate.com` are verified, deduplicated, stripped, and forwarded. The route stays fail-closed until Chris turns it on. This job does not apply migration 094, does not change Vercel env vars, and does not send mail.

## What shipped

- `POST /api/webhooks/resend`
- `lib/relay/inbound.ts` — Svix signature check, svix-id claim, party routing, header replacement, contact stripping, and the forward send

`/api/*` is already public in `proxy.ts`. This route authenticates the caller with the webhook signature. There is no session.

## Behavior

1. `RELAY_INBOUND_ENABLED` must be the string `true`. Anything else, including unset, returns 503 `{ error: "Relay inbound disabled" }` and does not read the database or send mail.
2. The raw body is verified with `svix-id`, `svix-timestamp`, and `svix-signature`. The HMAC key is `RESEND_WEBHOOK_SECRET` after a `whsec_` prefix is removed and the rest is base64-decoded. The signed string is `{id}.{timestamp}.{rawBody}`. A missing secret, a bad signature, or a timestamp more than 5 minutes off returns 401 `{ error: "Invalid signature" }`.
3. `svix-id` is inserted into `relay_inbound_events.provider_event_id`. A duplicate delivery returns 200 and does not forward again. A failed send deletes that row so Resend can retry.
4. The relay token is read from `to`, `cc`, `bcc`, or `received_for` with `parseRelayAddress`. Zero matches or two different tokens do not forward. The thread comes from `findThreadByToken`. An unknown address returns 200 `{ ok: true }` and does not send.
5. The sender must be the brand profile email or the outreach `sent_to_email`. The other address is the recipient. A stranger, or both parties sharing one address, does not forward.
6. The webhook has no body. The text is loaded with `emails.receiving.get`. Inbound headers are discarded. `emails.receiving.forward` is not used, because that path resends the original body and can attach the raw message.
7. The new message sets `From` to `{Name} via Taylslate <r-token@reply.taylslate.com>`, and `Reply-To`, `Sender`, and `Return-Path` to the bare relay address. A display name that itself contains an email is dropped. The original sender address is stripped from the subject, including a subject that tries to inject another header. The body goes through `stripContactDetails`. Contacts stay stripped until both sides have signed and the deal is not cancelled. No deal stays locked. Attachments are counted on `relay_messages.attachments_dropped` and are not forwarded.
8. The forwarded row is stored on `relay_messages` (`brand_to_show` or `show_to_brand`). HTTP responses are `{ ok: true }`, `{ error: "Invalid signature" }`, `{ error: "Invalid payload" }`, `{ error: "Relay inbound failed" }`, or `{ error: "Relay inbound disabled" }`. They do not include database text, row ids, or email addresses. Logs use the error code only.

`sendEmail` is not used. Its managed-account path puts the real address in the subject, and it cannot set `Sender` or `Return-Path`. A managed brand is not rerouted to `MANAGED_ACCOUNT_INBOX`. The forward goes to that brand's own address.

## Env

| Name | Purpose |
| --- | --- |
| `RELAY_INBOUND_ENABLED` | Exact string `true` enables the route. Leave it unset until the steps below are done. |
| `RESEND_WEBHOOK_SECRET` | Signing secret from the Resend webhook page. It starts with `whsec_`. |
| `RESEND_API_KEY` | Already used for outbound mail. Also used here to read the received body and to send the forward. |

Do not commit either secret.

## Needs Chris

Do these in order. Copy DNS values from the Resend domain page. The MX host shown there is the one that counts (`receive.forge.rmta.net`, a regional variant, or `inbound-smtp.<region>.amazonaws.com`).

1. Apply migration `094_outreach_relay.sql` on the project only when you name 094. Run the introspection block in that file. `service_role` needs select, insert, update, and delete on `relay_threads`, `relay_messages`, and `relay_inbound_events`. This job does not apply it. If the flag is on before the tables exist, the route returns 500 and does not forward.
2. In Resend, add the domain `reply.taylslate.com` with sending on (the forward's `From` is that domain) and receiving on.
3. Publish the DNS records Resend shows for that domain. Put the receiving MX on `reply` only. Do not add it to `taylslate.com`. It has to be the lowest priority number on `reply.taylslate.com`, or mail will not arrive. Leave the existing MX for `taylslate.com` alone.
4. Wait until Resend shows sending and receiving verified for `reply.taylslate.com`.
5. Create a webhook endpoint `https://www.taylslate.com/api/webhooks/resend` for the `email.received` event. Put its signing secret in Vercel as `RESEND_WEBHOOK_SECRET` for Production.
6. With `RELAY_INBOUND_ENABLED` still unset, send a message to a real relay address. The route should answer 503 and must not forward. That only proves the webhook is reaching the app.
7. Set `RELAY_INBOUND_ENABLED` to `true`. Reply from the show address that outreach was sent to, and from the brand account address. Each side should see `From`, `Reply-To`, and `Sender` as `r-<token>@reply.taylslate.com`, and should not see the other side's address in those headers or in the subject. A locked thread should show `[contact removed]` where an email, phone, or contact link was.
8. Resend's servers may replace `Return-Path` with their own bounce address after they accept the send. This code still sets `Return-Path` to the relay address on the API request. Check a delivered message. `From`, `Reply-To`, and `Sender` still have to be the relay address.

Outbound `Reply-To` stays `outreach@taylslate.com` until step 7. Turning the flag on earlier points replies at a domain that cannot receive them.

## Left alone

No new migration. No edits to `plans.ts`, Stripe, payouts, billing, airchecks, outreach, campaigns, deals, shows, YouTube, or discovery. No live database write and no live send in this job.
