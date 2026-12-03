import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const tables: Record<string, Row[]> = {};
let insertError: { code: string; message: string } | null = null;
let failSelectTable: string | null = null;

const { resendSend, receivingGet, receivingForward } = vi.hoisted(() => ({
  resendSend: vi.fn(),
  receivingGet: vi.fn(),
  receivingForward: vi.fn(),
}));

function from(table: string) {
  const state: { op: "select" | "insert" | "delete"; values: Row; filters: Array<[string, unknown]> } = {
    op: "select",
    values: {},
    filters: [],
  };
  const execute = () => {
    const rows = tables[table] ?? [];
    if (state.op === "insert") {
      if (insertError) return { data: null, error: insertError };
      if (
        table === "relay_inbound_events" &&
        rows.some((row) => row.provider_event_id === state.values.provider_event_id)
      ) {
        return {
          data: null,
          error: {
            code: "23505",
            message: "duplicate key host@secret.example 11111111-1111-4111-8111-111111111111",
          },
        };
      }
      rows.push({ ...state.values });
      tables[table] = rows;
      return { data: state.values, error: null };
    }
    if (state.op === "delete") {
      tables[table] = rows.filter((row) => !state.filters.every(([column, value]) => row[column] === value));
      return { data: null, error: null };
    }
    const matched = rows.filter((row) => state.filters.every(([column, value]) => row[column] === value));
    return { data: matched, error: null };
  };
  const api = {
    insert(values: Row) {
      state.op = "insert";
      state.values = values;
      return api;
    },
    delete() {
      state.op = "delete";
      return api;
    },
    select() {
      return api;
    },
    eq(column: string, value: unknown) {
      state.filters.push([column, value]);
      return api;
    },
    maybeSingle: async () => {
      if (failSelectTable === table) {
        return {
          data: null,
          error: {
            code: "XX000",
            message: "relation failed host@secret.example 11111111-1111-4111-8111-111111111111",
          },
        };
      }
      const result = execute();
      if (result.error) return { data: null, error: result.error };
      const rows = (result.data as Row[]) ?? [];
      return { data: rows[0] ?? null, error: null };
    },
    then(resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) {
      return Promise.resolve().then(execute).then(resolve, reject);
    },
  };
  return api;
}

vi.mock("resend", () => ({
  Resend: class {
    emails = {
      send: resendSend,
      receiving: { get: receivingGet, forward: receivingForward },
    };
  },
}));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: { from: (table: string) => from(table) },
}));

import { buildRelayEnvelope, handleVerifiedInbound, verifyResendWebhookSignature } from "./inbound";

const TOKEN = "abcdefghijklmnopqrstuvwxyz";
const SENDER = "brand@secret.example";
const SHOW = "host@secret.example";
const RELAY = `r-${TOKEN}@reply.taylslate.com`;
const SECRET = "whsec_ABEiM0RVZneImaq7zN3u/wARIjNEVWZ3iJmquw==";
const KEY = Buffer.from("ABEiM0RVZneImaq7zN3u/wARIjNEVWZ3iJmquw==", "base64");
const FIXTURE_ID = "msg_2LkTestRelayInbound";
const FIXTURE_TS = "1764720000";
const FIXTURE_BODY = '{"type":"email.received","data":{"from":"brand@secret.example"}}';
const FIXTURE_SIG = "v1,r4YQItjnaXaPNCA3b1CxlMjtBEoJyvjcDQ5S9hAlLp0=";
const FIXTURE_NOW = Number(FIXTURE_TS) * 1000;

const THREAD = {
  id: "thread-1",
  outreach_id: "11111111-1111-4111-8111-111111111111",
  deal_id: null,
  brand_user_id: "22222222-2222-4222-8222-222222222222",
  brand_profile_id: "33333333-3333-4333-8333-333333333333",
  address_token: TOKEN,
  brand_display_name: "Aurora",
  show_display_name: "Daily",
  created_at: "2026-11-24T00:00:00.000Z",
};

function eventBody(data: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: "email.received",
    data: {
      email_id: "56761188-7520-42d8-8898-ff6fc54ce618",
      from: SENDER,
      to: [RELAY],
      subject: `Hello ${SENDER}`,
      text: `Please write ${SENDER} or ${SHOW}. Call 415-555-0199. https://linkedin.com/in/ada`,
      attachments: [{ id: "a1" }, { id: "a2" }],
      ...data,
    },
  });
}

describe("verifyResendWebhookSignature", () => {
  it("accepts a Svix signature for the whsec secret", () => {
    expect(
      verifyResendWebhookSignature({
        rawBody: FIXTURE_BODY,
        svixId: FIXTURE_ID,
        svixTimestamp: FIXTURE_TS,
        svixSignature: FIXTURE_SIG,
        secret: SECRET,
        nowMs: FIXTURE_NOW,
      })
    ).toBe(true);
  });

  it("accepts the same key without the whsec prefix and a second v1 signature", () => {
    const raw = FIXTURE_BODY;
    const digest = createHmac("sha256", KEY).update(`${FIXTURE_ID}.${FIXTURE_TS}.${raw}`).digest("base64");
    expect(
      verifyResendWebhookSignature({
        rawBody: raw,
        svixId: FIXTURE_ID,
        svixTimestamp: FIXTURE_TS,
        svixSignature: `v1,${"a".repeat(digest.length)} v1,${digest}`,
        secret: SECRET.slice("whsec_".length),
        nowMs: FIXTURE_NOW,
      })
    ).toBe(true);
  });

  it("rejects a missing secret, a missing header, a bad signature, and a stale timestamp", () => {
    const base = {
      rawBody: FIXTURE_BODY,
      svixId: FIXTURE_ID,
      svixTimestamp: FIXTURE_TS,
      svixSignature: FIXTURE_SIG,
      secret: SECRET,
      nowMs: FIXTURE_NOW,
    };
    expect(verifyResendWebhookSignature({ ...base, secret: undefined })).toBe(false);
    expect(verifyResendWebhookSignature({ ...base, secret: "" })).toBe(false);
    expect(verifyResendWebhookSignature({ ...base, svixId: null })).toBe(false);
    expect(verifyResendWebhookSignature({ ...base, svixTimestamp: null })).toBe(false);
    expect(verifyResendWebhookSignature({ ...base, svixSignature: null })).toBe(false);
    expect(verifyResendWebhookSignature({ ...base, svixSignature: "v1,not-the-signature" })).toBe(false);
    expect(verifyResendWebhookSignature({ ...base, svixSignature: "v0,r4YQItjnaXaPNCA3b1CxlMjtBEoJyvjcDQ5S9hAlLp0=" })).toBe(false);
    expect(verifyResendWebhookSignature({ ...base, nowMs: FIXTURE_NOW + 301_000 })).toBe(false);
    expect(verifyResendWebhookSignature({ ...base, nowMs: FIXTURE_NOW - 301_000 })).toBe(false);
    expect(verifyResendWebhookSignature({ ...base, nowMs: FIXTURE_NOW + 300_000 })).toBe(true);
    expect(verifyResendWebhookSignature({ ...base, nowMs: FIXTURE_NOW - 300_000 })).toBe(true);
    expect(verifyResendWebhookSignature({ ...base, rawBody: `${FIXTURE_BODY} ` })).toBe(false);
  });
});

describe("buildRelayEnvelope", () => {
  it("replaces From, Reply-To, Sender, and Return-Path and strips the body", () => {
    const envelope = buildRelayEnvelope({
      displayName: "Aurora",
      token: TOKEN,
      recipient: SHOW,
      subject: `Read ${SENDER}`,
      text: `Write ${SENDER} or call 415-555-0199.\n--\nAda\n${SENDER}`,
      unlocked: false,
    });
    expect(envelope).not.toBeNull();
    const serialized = JSON.stringify(envelope);
    expect(envelope?.from).toBe(`Aurora via Taylslate <${RELAY}>`);
    expect(envelope?.replyTo).toBe(RELAY);
    expect(envelope?.sender).toBe(RELAY);
    expect(envelope?.returnPath).toBe(RELAY);
    expect(envelope?.to).toBe(SHOW);
    expect(serialized).not.toContain(SENDER);
    expect(envelope?.text).toContain("[contact removed]");
    expect(envelope?.text).not.toContain("415-555-0199");
    expect(envelope?.html).not.toContain(SENDER);
    expect(envelope?.subject).not.toContain(SENDER);
    expect(envelope?.removed).toBe(true);
  });

  it("keeps an unlocked body and still strips the subject", () => {
    const envelope = buildRelayEnvelope({
      displayName: "Daily",
      token: TOKEN,
      recipient: SENDER,
      subject: `Re: ${SHOW}`,
      text: `The address is ${SHOW}`,
      unlocked: true,
    });
    expect(envelope?.text).toContain(SHOW);
    expect(envelope?.subject).not.toContain(SHOW);
    expect(envelope?.from).toBe(`Daily via Taylslate <${RELAY}>`);
    expect(envelope?.sender).toBe(RELAY);
    expect(envelope?.removed).toBe(false);
  });

  it("drops a display name that contains an email and strips header injection from the subject", () => {
    const envelope = buildRelayEnvelope({
      displayName: "Ada ada@secret.example",
      token: TOKEN,
      recipient: SHOW,
      subject: "Hello\r\nBcc: ada@secret.example",
      text: "Hello there",
      unlocked: true,
    });
    expect(envelope?.from).toBe(`Taylslate <${RELAY}>`);
    expect(envelope?.subject).not.toContain("ada@secret.example");
    expect(envelope?.subject).not.toMatch(/[\r\n]/);
    expect(JSON.stringify(envelope)).not.toContain("ada@secret.example");
  });
});

describe("handleVerifiedInbound", () => {
  beforeEach(() => {
    for (const key of Object.keys(tables)) delete tables[key];
    tables.relay_threads = [{ ...THREAD }];
    tables.profiles = [{ id: THREAD.brand_user_id, email: SENDER }];
    tables.outreaches = [{ id: THREAD.outreach_id, sent_to_email: SHOW }];
    tables.relay_inbound_events = [];
    tables.relay_messages = [];
    tables.deals = [];
    insertError = null;
    failSelectTable = null;
    process.env.RELAY_INBOUND_ENABLED = "true";
    process.env.RESEND_API_KEY = "re_test";
    resendSend.mockReset();
    receivingGet.mockReset();
    receivingForward.mockReset();
    resendSend.mockResolvedValue({ data: { id: "email_1" }, error: null });
    receivingGet.mockResolvedValue({ data: null, error: { name: "not_found", message: SENDER } });
  });

  it("forwards once and ignores a duplicate svix-id", async () => {
    const raw = eventBody();
    expect(await handleVerifiedInbound(raw, "msg_inbound_unit")).toBe(200);
    expect(await handleVerifiedInbound(raw, "msg_inbound_unit")).toBe(200);
    expect(resendSend).toHaveBeenCalledTimes(1);
    expect(receivingForward).not.toHaveBeenCalled();
    expect(tables.relay_messages).toHaveLength(1);
    expect(tables.relay_messages[0]).toMatchObject({
      thread_id: THREAD.id,
      direction: "brand_to_show",
      contact_details_removed: true,
      attachments_dropped: 2,
    });
    expect(String(tables.relay_messages[0].body_text)).not.toContain(SENDER);
    expect(String(tables.relay_messages[0].body_text)).not.toContain(SHOW);
    const sent = resendSend.mock.calls[0][0] as {
      from: string;
      to: string;
      replyTo: string;
      subject: string;
      text: string;
      html: string;
      headers: Record<string, string>;
    };
    expect(sent.from).toBe(`Aurora via Taylslate <${RELAY}>`);
    expect(sent.replyTo).toBe(RELAY);
    expect(sent.headers.Sender).toBe(RELAY);
    expect(sent.headers["Return-Path"]).toBe(RELAY);
    expect(sent.to).toBe(SHOW);
    expect(JSON.stringify(sent)).not.toContain(SENDER);
    expect(sent.text).not.toContain(SHOW);
    expect(sent.html).not.toContain(SHOW);
    expect(sent.subject).not.toContain(SENDER);
  });

  it("does not send when the relay address is unknown", async () => {
    const body = eventBody({ to: [`r-${"z".repeat(26)}@reply.taylslate.com`] });
    expect(await handleVerifiedInbound(body, "msg_unknown_address")).toBe(200);
    expect(resendSend).not.toHaveBeenCalled();
    expect(receivingGet).not.toHaveBeenCalled();
    expect(tables.relay_messages).toHaveLength(0);
  });

  it("does not send when the sender is not a party on the thread", async () => {
    const body = eventBody({ from: "stranger@secret.example" });
    expect(await handleVerifiedInbound(body, "msg_unknown_sender")).toBe(200);
    expect(resendSend).not.toHaveBeenCalled();
    expect(tables.relay_messages).toHaveLength(0);
  });

  it("fetches the body when the webhook has none and drops the original headers", async () => {
    receivingGet.mockResolvedValue({
      data: {
        text: null,
        html: `<p>Reach me at ${SENDER}</p><p>415-555-0199</p>`,
        headers: {
          from: `Aurora <${SENDER}>`,
          sender: SENDER,
          "reply-to": SENDER,
          "return-path": SENDER,
        },
        attachments: [{ id: "file-1" }],
      },
      error: null,
    });
    const body = eventBody({ text: undefined, html: undefined, attachments: [] });
    expect(await handleVerifiedInbound(body, "msg_fetch_body")).toBe(200);
    expect(receivingGet).toHaveBeenCalledWith("56761188-7520-42d8-8898-ff6fc54ce618");
    expect(receivingForward).not.toHaveBeenCalled();
    const sent = resendSend.mock.calls[0][0] as { headers: Record<string, string>; text: string; html: string };
    expect(Object.keys(sent.headers).sort()).toEqual(["Return-Path", "Sender"]);
    expect(JSON.stringify(sent.headers)).not.toContain(SENDER);
    expect(sent.text).not.toContain(SENDER);
    expect(sent.text).not.toContain("415-555-0199");
    expect(sent.html).not.toContain(SENDER);
    expect(tables.relay_messages[0].attachments_dropped).toBe(1);
  });

  it("relays a show reply to the brand with the show display name", async () => {
    const body = eventBody({
      from: `Daily Host <${SHOW}>`,
      text: `Thanks. My cell is 415-555-0199 and I am ${SHOW}.`,
    });
    expect(await handleVerifiedInbound(body, "msg_show_reply")).toBe(200);
    const sent = resendSend.mock.calls[0][0] as { from: string; to: string; text: string };
    expect(sent.from).toBe(`Daily via Taylslate <${RELAY}>`);
    expect(sent.to).toBe(SENDER);
    expect(sent.text).not.toContain(SHOW);
    expect(tables.relay_messages[0].direction).toBe("show_to_brand");
  });

  it("returns 500 without sending when the party lookup fails, and releases the claim", async () => {
    failSelectTable = "profiles";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await handleVerifiedInbound(eventBody(), "msg_db_error")).toBe(500);
    expect(resendSend).not.toHaveBeenCalled();
    expect(tables.relay_inbound_events).toHaveLength(0);
    expect(tables.relay_messages).toHaveLength(0);
    expect(warn.mock.calls.flat().join(" ")).not.toContain(SENDER);
    expect(warn.mock.calls.flat().join(" ")).not.toContain("11111111-1111-4111-8111-111111111111");
    expect(warn).toHaveBeenCalledWith("[relay]", "brand lookup failed", "XX000");
    warn.mockRestore();
  });

  it("does not touch the database when inbound is disabled", async () => {
    delete process.env.RELAY_INBOUND_ENABLED;
    expect(await handleVerifiedInbound(eventBody(), "msg_disabled")).toBe(503);
    expect(resendSend).not.toHaveBeenCalled();
    expect(tables.relay_inbound_events).toHaveLength(0);
  });

  it("returns 500 and does not keep the claim when the send fails", async () => {
    resendSend.mockResolvedValue({
      data: null,
      error: { name: "application_error", message: `rejected ${SHOW}` },
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(await handleVerifiedInbound(eventBody(), "msg_send_failed")).toBe(500);
    expect(tables.relay_inbound_events).toHaveLength(0);
    expect(tables.relay_messages).toHaveLength(0);
    expect(warn.mock.calls.flat().join(" ")).not.toContain(SHOW);
    warn.mockRestore();
  });
});
