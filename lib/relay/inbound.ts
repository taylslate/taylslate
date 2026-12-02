// Inbound relay for reply.taylslate.com. Verifies the Resend/Svix
// webhook, claims the svix-id, and forwards a new message. The original
// sender address is never copied onto From, Reply-To, Sender, Return-Path,
// or Subject. Resend's receiving.forward is not used: its passthrough and
// wrapped modes both resend the original body, and the wrapped mode
// attaches the raw message.

import { createHmac, timingSafeEqual } from "node:crypto";
import { Resend } from "resend";
import { viaTaylslateFrom } from "@/lib/email/addresses";
import { parseRelayAddress, relayAddress } from "@/lib/relay/address";
import { stripContactDetails } from "@/lib/relay/strip-contacts";
import { findThreadByToken, type RelayThread } from "@/lib/relay/threads";
import { isRelayUnlocked } from "@/lib/relay/unlock";
import { supabaseAdmin } from "@/lib/supabase/admin";

export const RELAY_SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

const BODY_LIMIT = 20000;
const SUBJECT_LIMIT = 200;

export type InboundStatus = 200 | 400 | 500 | 503;

export interface RelayEnvelope {
  from: string;
  to: string;
  replyTo: string;
  sender: string;
  returnPath: string;
  subject: string;
  text: string;
  html: string;
  removed: boolean;
}

interface InboundEvent {
  type: string;
  emailId: string;
  from: string;
  recipients: string[];
  subject: string;
  text: string | null;
  html: string | null;
  attachments: number;
}

interface Parties {
  brandEmail: string | null;
  showEmail: string | null;
}

type Claim = "claimed" | "duplicate" | "error";

export function verifyResendWebhookSignature(input: {
  rawBody: string;
  svixId: string | null;
  svixTimestamp: string | null;
  svixSignature: string | null;
  secret: string | undefined;
  nowMs?: number;
}): boolean {
  const secret = input.secret?.trim() ?? "";
  const id = input.svixId?.trim() ?? "";
  const timestampHeader = input.svixTimestamp?.trim() ?? "";
  const signatureHeader = input.svixSignature?.trim() ?? "";
  if (!secret || !id || !timestampHeader || !signatureHeader) return false;
  if (id.length > 256 || /\s/.test(id)) return false;

  const key = decodeWebhookSecret(secret);
  if (!key) return false;
  if (!/^\d{1,12}$/.test(timestampHeader)) return false;

  const timestamp = Number(timestampHeader);
  const now = Math.floor((input.nowMs ?? Date.now()) / 1000);
  if (now - timestamp > RELAY_SIGNATURE_TOLERANCE_SECONDS) return false;
  if (timestamp > now + RELAY_SIGNATURE_TOLERANCE_SECONDS) return false;

  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${input.rawBody}`)
    .digest("base64");
  return signaturesMatch(expected, signatureHeader);
}

export function buildRelayEnvelope(input: {
  displayName: string;
  token: string;
  recipient: string;
  subject: string;
  text: string;
  unlocked: boolean;
}): RelayEnvelope | null {
  if (!/^[a-z2-7]{26}$/.test(input.token)) return null;
  const recipient = normalizeMailbox(input.recipient);
  const mailbox = relayAddress(input.token);
  if (!recipient || recipient === mailbox) return null;

  const name = stripContactDetails(input.displayName, { unlocked: false });
  const displayName = name.removed ? "" : input.displayName;
  const subject = cleanSubject(input.subject);
  const stripped = stripContactDetails(input.text, { unlocked: input.unlocked });
  const text = stripped.text.slice(0, BODY_LIMIT);
  if (!text.trim()) return null;

  return {
    from: viaTaylslateFrom(displayName, mailbox),
    to: recipient,
    replyTo: mailbox,
    sender: mailbox,
    returnPath: mailbox,
    subject,
    text,
    html: textToHtml(text),
    removed: stripped.removed || name.removed,
  };
}

export async function handleVerifiedInbound(rawBody: string, svixId: string): Promise<InboundStatus> {
  if (process.env.RELAY_INBOUND_ENABLED !== "true") return 503;

  const payload = readPayload(rawBody);
  if (!payload.ok) return 400;
  const id = svixId.trim();
  if (!id || id.length > 256 || /\s/.test(id)) return 400;

  const claim = await claimEvent(id);
  if (claim === "duplicate") return 200;
  if (claim === "error") return 500;

  try {
    const event = normalizeEvent(payload.value);
    if (event.type !== "email.received") return 200;

    const tokens = relayTokens(event.recipients);
    if (tokens.length !== 1) return 200;
    const token = tokens[0];
    const thread = await findThreadByToken(token);
    if (!thread) return 200;

    const parties = await loadParties(thread);
    if (!parties) {
      await releaseEvent(id);
      return 500;
    }
    const routed = routeReply(event.from, parties, thread);
    if (!routed) return 200;

    const content = await resolveContent(event);
    if (!content) {
      await releaseEvent(id);
      return 500;
    }

    const envelope = buildRelayEnvelope({
      displayName: routed.displayName,
      token,
      recipient: routed.recipient,
      subject: event.subject,
      text: content.text,
      unlocked: await loadUnlocked(thread),
    });
    if (!envelope) return 200;

    const sent = await sendForward(envelope);
    if (!sent) {
      await releaseEvent(id);
      return 500;
    }
    await recordMessage({
      threadId: thread.id,
      direction: routed.direction,
      body: envelope.text,
      removed: envelope.removed,
      attachments: Math.max(event.attachments, content.attachments),
    });
    return 200;
  } catch {
    logRelay("inbound failed", "throw");
    await releaseEvent(id);
    return 500;
  }
}

function decodeWebhookSecret(secret: string): Buffer | null {
  const encoded = secret.startsWith("whsec_") ? secret.slice("whsec_".length) : secret;
  if (!encoded || !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded)) return null;
  const key = Buffer.from(encoded, "base64");
  if (key.length === 0) return null;
  const roundTrip = key.toString("base64").replace(/=+$/, "");
  if (roundTrip !== encoded.replace(/=+$/, "")) return null;
  return key;
}

function signaturesMatch(expected: string, header: string): boolean {
  const expectedBytes = Buffer.from(expected);
  let matched = false;
  for (const part of header.split(" ")) {
    const comma = part.indexOf(",");
    if (comma < 1) continue;
    if (part.slice(0, comma) !== "v1") continue;
    const provided = Buffer.from(part.slice(comma + 1));
    if (provided.length !== expectedBytes.length) {
      timingSafeEqual(expectedBytes, expectedBytes);
      continue;
    }
    if (timingSafeEqual(provided, expectedBytes)) matched = true;
  }
  if (!matched) timingSafeEqual(expectedBytes, expectedBytes);
  return matched;
}

function cleanSubject(subject: string): string {
  const flat = subject.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  const stripped = stripContactDetails(flat, { unlocked: false });
  const text = stripped.text.trim();
  return (text || "Message via Taylslate").slice(0, SUBJECT_LIMIT);
}

function textToHtml(text: string): string {
  const escaped = text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<div>${escaped.replace(/\r\n|\r|\n/g, "<br>")}</div>`;
}

function readPayload(rawBody: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(rawBody) as unknown };
  } catch {
    return { ok: false };
  }
}

function normalizeEvent(value: unknown): InboundEvent {
  const root = asRecord(value);
  const data = asRecord(root?.data);
  return {
    type: typeof root?.type === "string" ? root.type : "",
    emailId: typeof data?.email_id === "string" ? data.email_id : "",
    from: typeof data?.from === "string" ? data.from : "",
    recipients: collectRecipients(data),
    subject: typeof data?.subject === "string" ? data.subject : "",
    text: typeof data?.text === "string" ? data.text : null,
    html: typeof data?.html === "string" ? data.html : null,
    attachments: countAttachments(data?.attachments),
  };
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function collectRecipients(data: Record<string, unknown> | null): string[] {
  if (!data) return [];
  const out: string[] = [];
  for (const key of ["to", "cc", "bcc", "received_for"]) {
    const value = data[key];
    if (typeof value === "string") out.push(value);
    else if (Array.isArray(value)) {
      for (const item of value) {
        if (typeof item === "string") out.push(item);
      }
    }
  }
  return out;
}

function countAttachments(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

function relayTokens(recipients: string[]): string[] {
  const tokens = new Set<string>();
  for (const recipient of recipients) {
    const token = parseRelayAddress(recipient);
    if (token) tokens.add(token);
  }
  return [...tokens];
}

function normalizeMailbox(value: string): string | null {
  const trimmed = value.trim();
  const angle = trimmed.match(/<([^<>\s]+)>/);
  const email = (angle ? angle[1] : trimmed).trim().toLowerCase();
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(email)) return null;
  return email;
}

function routeReply(
  from: string,
  parties: Parties,
  thread: RelayThread
): { direction: "brand_to_show" | "show_to_brand"; recipient: string; displayName: string } | null {
  const sender = normalizeMailbox(from);
  if (!sender || !parties.brandEmail || !parties.showEmail) return null;
  if (parties.brandEmail === parties.showEmail) return null;
  if (sender === parties.brandEmail) {
    return {
      direction: "brand_to_show",
      recipient: parties.showEmail,
      displayName: thread.brand_display_name,
    };
  }
  if (sender === parties.showEmail) {
    return {
      direction: "show_to_brand",
      recipient: parties.brandEmail,
      displayName: thread.show_display_name,
    };
  }
  return null;
}

async function loadParties(thread: RelayThread): Promise<Parties | null> {
  try {
    const brand = await supabaseAdmin
      .from("profiles")
      .select("email")
      .eq("id", thread.brand_user_id)
      .maybeSingle();
    if (brand.error) {
      logRelay("brand lookup failed", brand.error.code ?? "unknown");
      return null;
    }
    const show = await supabaseAdmin
      .from("outreaches")
      .select("sent_to_email")
      .eq("id", thread.outreach_id)
      .maybeSingle();
    if (show.error) {
      logRelay("show lookup failed", show.error.code ?? "unknown");
      return null;
    }
    const brandRow = brand.data as { email?: unknown } | null;
    const showRow = show.data as { sent_to_email?: unknown } | null;
    return {
      brandEmail: typeof brandRow?.email === "string" ? normalizeMailbox(brandRow.email) : null,
      showEmail: typeof showRow?.sent_to_email === "string" ? normalizeMailbox(showRow.sent_to_email) : null,
    };
  } catch {
    logRelay("party lookup failed", "throw");
    return null;
  }
}

async function loadUnlocked(thread: RelayThread): Promise<boolean> {
  if (!thread.deal_id) return false;
  try {
    const { data, error } = await supabaseAdmin
      .from("deals")
      .select("show_signed_at, brand_signed_at, status")
      .eq("id", thread.deal_id)
      .maybeSingle();
    if (error) {
      logRelay("deal lookup failed", error.code ?? "unknown");
      return false;
    }
    return isRelayUnlocked(data as { show_signed_at?: string | null; brand_signed_at?: string | null; status?: string | null } | null);
  } catch {
    logRelay("deal lookup failed", "throw");
    return false;
  }
}

async function resolveContent(
  event: InboundEvent
): Promise<{ text: string; attachments: number } | null> {
  if (event.text !== null || event.html !== null) {
    return { text: plainText(event.text, event.html), attachments: event.attachments };
  }
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(event.emailId)) {
    logRelay("inbound body unavailable", "bad_email_id");
    return null;
  }
  const fetched = await fetchReceived(event.emailId);
  if (!fetched) return null;
  return {
    text: plainText(fetched.text, fetched.html),
    attachments: Math.max(event.attachments, fetched.attachments),
  };
}

function plainText(text: string | null, html: string | null): string {
  if (text && text.trim()) return text;
  if (html && html.trim()) return htmlToText(unwrapHtml(html));
  return "";
}

function unwrapHtml(html: string): string {
  if (!html.startsWith("data:")) return html;
  const comma = html.indexOf(",");
  if (comma < 0) return html;
  const meta = html.slice(0, comma);
  const data = html.slice(comma + 1);
  if (/;base64/i.test(meta)) return Buffer.from(data, "base64").toString("utf8");
  try {
    return decodeURIComponent(data);
  } catch {
    return data;
  }
}

function htmlToText(html: string): string {
  const withoutNoise = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ");
  const withBreaks = withoutNoise
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decodeEntities(withBreaks).replace(/[ \t]+\n/g, "\n").replace(/[ \t]{2,}/g, " ").trim();
}

function decodeEntities(value: string): string {
  return value
    .replace(/&#(\d{1,7});/g, (match, digits: string) => fromCodePoint(Number(digits), match))
    .replace(/&#x([0-9a-f]{1,6});/gi, (match, hex: string) => fromCodePoint(Number.parseInt(hex, 16), match))
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, "\"")
    .replace(/&#39;|&apos;/gi, "'");
}

function fromCodePoint(code: number, fallback: string): string {
  if (!Number.isInteger(code) || code < 0 || code > 0x10ffff) return fallback;
  try {
    return String.fromCodePoint(code);
  } catch {
    return fallback;
  }
}

async function fetchReceived(
  emailId: string
): Promise<{ text: string | null; html: string | null; attachments: number } | null> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    logRelay("inbound body unavailable", "no_api_key");
    return null;
  }
  try {
    const client = new Resend(apiKey);
    const { data, error } = await client.emails.receiving.get(emailId);
    if (error || !data) {
      logRelay("inbound body fetch failed", error?.name ?? "unknown");
      return null;
    }
    return {
      text: data.text,
      html: data.html,
      attachments: Array.isArray(data.attachments) ? data.attachments.length : 0,
    };
  } catch {
    logRelay("inbound body fetch failed", "throw");
    return null;
  }
}

async function sendForward(envelope: RelayEnvelope): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    logRelay("forward skipped", "no_api_key");
    return false;
  }
  try {
    // sendEmail rewrites a managed recipient's subject to include the real
    // address, and it cannot set Sender or Return-Path. This send builds
    // the four relay headers itself and does not copy inbound headers.
    const client = new Resend(apiKey);
    const { error } = await client.emails.send({
      from: envelope.from,
      to: envelope.to,
      subject: envelope.subject,
      text: envelope.text,
      html: envelope.html,
      replyTo: envelope.replyTo,
      headers: {
        Sender: envelope.sender,
        "Return-Path": envelope.returnPath,
      },
    });
    if (error) {
      logRelay("forward failed", error.name ?? "send_failed");
      return false;
    }
    return true;
  } catch {
    logRelay("forward failed", "throw");
    return false;
  }
}

async function claimEvent(id: string): Promise<Claim> {
  try {
    const { error } = await supabaseAdmin.from("relay_inbound_events").insert({ provider_event_id: id });
    if (!error) return "claimed";
    if (error.code === "23505") return "duplicate";
    logRelay("inbound claim failed", error.code ?? "unknown");
    return "error";
  } catch {
    logRelay("inbound claim failed", "throw");
    return "error";
  }
}

async function releaseEvent(id: string): Promise<void> {
  try {
    const { error } = await supabaseAdmin.from("relay_inbound_events").delete().eq("provider_event_id", id);
    if (error) logRelay("inbound claim release failed", error.code ?? "unknown");
  } catch {
    logRelay("inbound claim release failed", "throw");
  }
}

async function recordMessage(input: {
  threadId: string;
  direction: "brand_to_show" | "show_to_brand";
  body: string;
  removed: boolean;
  attachments: number;
}): Promise<void> {
  try {
    const { error } = await supabaseAdmin.from("relay_messages").insert({
      thread_id: input.threadId,
      direction: input.direction,
      body_text: input.body,
      contact_details_removed: input.removed,
      attachments_dropped: input.attachments,
    });
    if (error) logRelay("message record failed", error.code ?? "unknown");
  } catch {
    logRelay("message record failed", "throw");
  }
}

function logRelay(event: string, code: string): void {
  console.warn("[relay]", event, code);
}
