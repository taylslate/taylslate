import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = Record<string, unknown>;

const tables: Record<string, Row[]> = {};
let insertError: { code: string; message: string } | "throw" | null = null;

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
    if (state.op === "insert" && insertError === "throw") {
      throw new Error("insert failed host@secret.example 11111111-1111-4111-8111-111111111111");
    }
    const rows = tables[table] ?? [];
    if (state.op === "insert") {
      if (insertError) return { data: null, error: insertError };
      if (
        table === "relay_inbound_events" &&
        rows.some((row) => row.provider_event_id === state.values.provider_event_id)
      ) {
        return { data: null, error: { code: "23505", message: "duplicate key" } };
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

import { POST } from "./route";

const TOKEN = "abcdefghijklmnopqrstuvwxyz";
const SENDER = "brand@secret.example";
const SHOW = "host@secret.example";
const RELAY = `r-${TOKEN}@reply.taylslate.com`;
const SECRET = "whsec_ABEiM0RVZneImaq7zN3u/wARIjNEVWZ3iJmquw==";
const KEY = Buffer.from("ABEiM0RVZneImaq7zN3u/wARIjNEVWZ3iJmquw==", "base64");
const DB_LEAK = "relation relay_inbound_events does not exist host@secret.example 11111111-1111-4111-8111-111111111111";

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

function eventBody(): string {
  return JSON.stringify({
    type: "email.received",
    data: {
      email_id: "56761188-7520-42d8-8898-ff6fc54ce618",
      from: SENDER,
      to: [`Aurora <${RELAY}>`],
      cc: [],
      subject: `Please email ${SENDER}`,
      text: `Hello from ${SENDER}. The show can be reached at ${SHOW} or 415-555-0199.`,
      attachments: [{ id: "a1" }, { id: "a2" }],
    },
  });
}

function signedRequest(raw: string, opts?: { id?: string; timestamp?: number; signature?: string | null }): Request {
  const id = opts?.id ?? "msg_route_test";
  const timestamp = String(opts?.timestamp ?? Math.floor(Date.now() / 1000));
  const headers = new Headers({ "content-type": "application/json" });
  headers.set("svix-id", id);
  headers.set("svix-timestamp", timestamp);
  if (opts?.signature !== null) {
    const digest = createHmac("sha256", KEY).update(`${id}.${timestamp}.${raw}`).digest("base64");
    headers.set("svix-signature", opts?.signature ?? `v1,${digest}`);
  }
  return new Request("http://localhost/api/webhooks/resend", {
    method: "POST",
    headers,
    body: raw,
  });
}

async function bodyText(res: Response): Promise<string> {
  return await res.text();
}

describe("POST /api/webhooks/resend", () => {
  beforeEach(() => {
    for (const key of Object.keys(tables)) delete tables[key];
    tables.relay_threads = [{ ...THREAD }];
    tables.profiles = [{ id: THREAD.brand_user_id, email: `Brand <${SENDER}>` }];
    tables.outreaches = [{ id: THREAD.outreach_id, sent_to_email: SHOW }];
    tables.relay_inbound_events = [];
    tables.relay_messages = [];
    insertError = null;
    process.env.RELAY_INBOUND_ENABLED = "true";
    process.env.RESEND_WEBHOOK_SECRET = SECRET;
    process.env.RESEND_API_KEY = "re_test";
    resendSend.mockReset();
    receivingGet.mockReset();
    receivingForward.mockReset();
    resendSend.mockResolvedValue({ data: { id: "email_1" }, error: null });
  });

  it("returns 503 and does not touch the database or send when the flag is not exactly true", async () => {
    const raw = eventBody();
    for (const value of [undefined, "false", "TRUE", "1"]) {
      if (value === undefined) delete process.env.RELAY_INBOUND_ENABLED;
      else process.env.RELAY_INBOUND_ENABLED = value;
      const res = await POST(signedRequest(raw) as never);
      expect(res.status).toBe(503);
      expect(JSON.parse(await bodyText(res))).toEqual({ error: "Relay inbound disabled" });
    }
    expect(resendSend).not.toHaveBeenCalled();
    expect(receivingGet).not.toHaveBeenCalled();
    expect(tables.relay_inbound_events).toHaveLength(0);
    expect(tables.relay_messages).toHaveLength(0);
  });

  it("returns 401 for a missing secret, a missing signature, a bad signature, and an expired timestamp", async () => {
    const raw = eventBody();
    const now = Math.floor(Date.now() / 1000);
    delete process.env.RESEND_WEBHOOK_SECRET;
    const missingSecret = await POST(signedRequest(raw, { id: "msg_no_secret" }) as never);
    process.env.RESEND_WEBHOOK_SECRET = SECRET;
    const missingHeader = await POST(signedRequest(raw, { id: "msg_no_header", signature: null }) as never);
    const invalid = await POST(signedRequest(raw, { id: "msg_bad_sig", signature: "v1,aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa=" }) as never);
    const expired = await POST(signedRequest(raw, { id: "msg_expired", timestamp: now - 301 }) as never);

    for (const res of [missingSecret, missingHeader, invalid, expired]) {
      expect(res.status).toBe(401);
      const text = await bodyText(res);
      expect(JSON.parse(text)).toEqual({ error: "Invalid signature" });
      expect(text).not.toContain(SENDER);
      expect(text).not.toContain(SHOW);
      expect(text).not.toContain(SECRET);
    }
    expect(resendSend).not.toHaveBeenCalled();
    expect(tables.relay_inbound_events).toHaveLength(0);
  });

  it("forwards a verified message once and ignores the duplicate delivery", async () => {
    const raw = eventBody();
    const first = await POST(signedRequest(raw, { id: "msg_once" }) as never);
    const second = await POST(signedRequest(raw, { id: "msg_once" }) as never);
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(JSON.parse(await bodyText(first))).toEqual({ ok: true });
    expect(JSON.parse(await bodyText(second))).toEqual({ ok: true });
    expect(resendSend).toHaveBeenCalledTimes(1);
    expect(receivingForward).not.toHaveBeenCalled();
    expect(receivingGet).not.toHaveBeenCalled();

    const sent = resendSend.mock.calls[0][0] as {
      from: string;
      to: string;
      replyTo: string;
      subject: string;
      text: string;
      html: string;
      headers: Record<string, string>;
      cc?: string;
      bcc?: string;
      attachments?: unknown;
    };
    expect(sent.from).toBe(`Aurora via Taylslate <${RELAY}>`);
    expect(sent.replyTo).toBe(RELAY);
    expect(sent.headers.Sender).toBe(RELAY);
    expect(sent.headers["Return-Path"]).toBe(RELAY);
    expect(Object.keys(sent.headers).sort()).toEqual(["Return-Path", "Sender"]);
    expect(sent.to).toBe(SHOW);
    expect(sent.cc).toBeUndefined();
    expect(sent.bcc).toBeUndefined();
    expect(sent.attachments).toBeUndefined();
    expect(sent.subject).not.toContain(SENDER);
    expect(sent.subject).toContain("[contact removed]");
    expect(sent.text).not.toContain(SENDER);
    expect(sent.text).not.toContain(SHOW);
    expect(sent.text).not.toContain("415-555-0199");
    expect(sent.text).toContain("[contact removed]");
    expect(sent.html).not.toContain(SENDER);
    expect(sent.html).not.toContain(SHOW);
    expect(JSON.stringify(sent)).not.toContain(SENDER);
    expect(tables.relay_messages).toHaveLength(1);
    expect(tables.relay_messages[0]).toMatchObject({
      direction: "brand_to_show",
      contact_details_removed: true,
      attachments_dropped: 2,
    });
    expect(tables.relay_inbound_events).toEqual([{ provider_event_id: "msg_once" }]);
  });

  it("does not send for an unknown relay address and does not echo it", async () => {
    const raw = JSON.stringify({
      type: "email.received",
      data: {
        email_id: "56761188-7520-42d8-8898-ff6fc54ce618",
        from: SENDER,
        to: ["not-a-relay@reply.taylslate.com"],
        subject: "Hello",
        text: `secret ${SENDER}`,
      },
    });
    const res = await POST(signedRequest(raw, { id: "msg_unknown" }) as never);
    const text = await bodyText(res);
    expect(res.status).toBe(200);
    expect(JSON.parse(text)).toEqual({ ok: true });
    expect(text).not.toContain(SENDER);
    expect(text).not.toContain("not-a-relay");
    expect(text).not.toContain(THREAD.id);
    expect(resendSend).not.toHaveBeenCalled();
    expect(tables.relay_messages).toHaveLength(0);
  });

  it("does not return raw database errors, row ids, or addresses", async () => {
    insertError = { code: "42P01", message: DB_LEAK };
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const res = await POST(signedRequest(eventBody(), { id: "msg_db" }) as never);
    const text = await bodyText(res);
    expect(res.status).toBe(500);
    expect(JSON.parse(text)).toEqual({ error: "Relay inbound failed" });
    expect(text).not.toContain(SENDER);
    expect(text).not.toContain(SHOW);
    expect(text).not.toContain("11111111-1111-4111-8111-111111111111");
    expect(text).not.toContain("relay_inbound_events");
    expect(text).not.toContain("42P01");
    expect(resendSend).not.toHaveBeenCalled();
    expect(warn.mock.calls.flat().join(" ")).not.toContain(SENDER);
    expect(warn.mock.calls.flat().join(" ")).not.toContain("11111111-1111-4111-8111-111111111111");
    warn.mockRestore();

    insertError = "throw";
    const thrown = await POST(signedRequest(eventBody(), { id: "msg_throw" }) as never);
    const thrownText = await bodyText(thrown);
    expect(thrown.status).toBe(500);
    expect(JSON.parse(thrownText)).toEqual({ error: "Relay inbound failed" });
    expect(thrownText).not.toContain(SENDER);
    expect(thrownText).not.toContain("11111111-1111-4111-8111-111111111111");
  });
});
