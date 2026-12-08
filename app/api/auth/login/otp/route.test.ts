import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";
import {
  applyLoginOtpRpc,
  type LoginOtpBucket,
  type LoginOtpRpcArgs,
} from "@/lib/auth/login-otp-limit";

const { generateLink, deleteUser, createUser, sendEmail, from, rpc, verifyOutreachToken, getOutreachById, eq, ilike, listUsers, authUsers } =
  vi.hoisted(() => ({
    generateLink: vi.fn(),
    deleteUser: vi.fn(),
    createUser: vi.fn(),
    sendEmail: vi.fn(),
    from: vi.fn(),
    rpc: vi.fn(),
    verifyOutreachToken: vi.fn(),
    getOutreachById: vi.fn(),
    eq: vi.fn(),
    ilike: vi.fn(),
    listUsers: vi.fn(),
    authUsers: { current: [{ id: "show-1", email: "host@example.com" }] as { id: string; email: string }[] },
  }));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    auth: { admin: { generateLink, deleteUser, createUser, listUsers } },
    from,
    rpc,
  },
}));
vi.mock("@/lib/email/send", () => ({
  sendEmail: (...args: unknown[]) => sendEmail(...args),
}));
vi.mock("@/lib/io/tokens", () => ({
  verifyOutreachToken: (...args: unknown[]) => verifyOutreachToken(...args),
}));
vi.mock("@/lib/data/queries", () => ({
  getOutreachById: (...args: unknown[]) => getOutreachById(...args),
}));

import { POST } from "./route";

const store = new Map<string, LoginOtpBucket>();
let profile: { id: string; role: string } | null = { id: "show-1", role: "show" };
let lookupError: { message: string } | null = null;

function profileChain() {
  const chain = {
    select: vi.fn(() => chain),
    ilike: vi.fn((...args: unknown[]) => {
      ilike(...args);
      return chain;
    }),
    eq: vi.fn((...args: unknown[]) => {
      eq(...args);
      return chain;
    }),
    maybeSingle: vi.fn(async () => ({ data: profile, error: lookupError })),
    insert: vi.fn(async () => ({ error: null })),
  };
  return chain;
}

function req(body: unknown, headers?: Record<string, string>): NextRequest {
  return new NextRequest("https://www.taylslate.com/api/auth/login/otp", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
}

beforeEach(() => {
  generateLink.mockReset();
  deleteUser.mockReset();
  createUser.mockReset();
  sendEmail.mockReset();
  from.mockReset();
  rpc.mockReset();
  verifyOutreachToken.mockReset();
  getOutreachById.mockReset();
  eq.mockReset();
  ilike.mockReset();
  listUsers.mockReset();
  store.clear();
  profile = { id: "show-1", role: "show" };
  authUsers.current = [{ id: "show-1", email: "host@example.com" }];
  listUsers.mockImplementation(async () => ({ data: { users: authUsers.current }, error: null }));
  lookupError = null;
  from.mockImplementation(() => profileChain());
  rpc.mockImplementation(async (name: string, args: LoginOtpRpcArgs & { lookup?: string }) => {
    if (name === "rate_limit_hit") return { data: true, error: null };
    if (name === "auth_user_ids_for_email") {
      const lookup = String(args.lookup ?? "").toLowerCase();
      return {
        data: authUsers.current
          .filter((user) => user.email.toLowerCase() === lookup)
          .map((user) => user.id),
        error: null,
      };
    }
    return {
      data: applyLoginOtpRpc(store, args, Date.now()),
      error: null,
    };
  });
  generateLink.mockResolvedValue({
    data: {
      user: { id: "show-1" },
      properties: {
        hashed_token: "tok-hash",
        email_otp: "482913",
        verification_type: "magiclink",
      },
    },
    error: null,
  });
  deleteUser.mockResolvedValue({ data: {}, error: null });
  createUser.mockResolvedValue({ data: { user: { id: "new-show" } }, error: null });
  sendEmail.mockResolvedValue({ ok: true, id: "msg_1" });
  delete process.env.NEXT_PUBLIC_SITE_URL;
});

describe("POST /api/auth/login/otp", () => {
  it("emails a 6-digit code for an existing show", async () => {
    const res = await POST(
      req(
        { email: "Host@Example.com" },
        {
          "x-vercel-forwarded-for": "198.51.100.20",
          "x-forwarded-for": "203.0.113.5, 10.0.0.1",
        },
      ),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(from).not.toHaveBeenCalled();
    expect(ilike).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith("auth_user_ids_for_email", { lookup: "host@example.com" });
    expect(rpc).toHaveBeenCalledWith(
      "login_otp_consume",
      expect.objectContaining({
        p_action: "send",
        p_email: "host@example.com",
        p_ip: "198.51.100.20",
        p_clear_pending: true,
      }),
    );
    expect(generateLink).toHaveBeenCalledWith({
      type: "magiclink",
      email: "host@example.com",
      options: {
        redirectTo: "https://www.taylslate.com/callback?next=%2Fdashboard",
        shouldCreateUser: false,
      },
    });
    expect(createUser).not.toHaveBeenCalled();
    expect(deleteUser).not.toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const sent = sendEmail.mock.calls[0][0];
    expect(sent.to).toBe("host@example.com");
    expect(sent.subject).toBe("Your Taylslate sign-in code");
    expect(sent.from).toBe("Taylslate <auth@taylslate.com>");
    expect(sent.bypassManagedReroute).toBe(true);
    expect(sent.html).toContain("482913");
    expect(sent.html).not.toContain("token_hash=");
    expect(sent.text).toContain("482913");
  });

  it("matches a wildcard email exactly", async () => {
    authUsers.current = [{ id: "wild-1", email: "a%@b_c.com" }];
    const res = await POST(req({ email: "a%@b_c.com" }));
    expect(res.status).toBe(200);
    expect(from).not.toHaveBeenCalled();
    expect(ilike).not.toHaveBeenCalled();
    expect(generateLink).toHaveBeenCalledWith(
      expect.objectContaining({ email: "a%@b_c.com" }),
    );
  });

  it("rejects an empty email", async () => {
    const res = await POST(req({ email: "   " }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "email required" });
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("emails a 6-digit code for an existing brand", async () => {
    profile = { id: "brand-1", role: "brand" };
    authUsers.current = [{ id: "brand-1", email: "brand@example.com" }];
    const res = await POST(req({ email: "brand@example.com" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(generateLink).toHaveBeenCalledWith(
      expect.objectContaining({ email: "brand@example.com", type: "magiclink" }),
    );
    expect(createUser).not.toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].to).toBe("brand@example.com");
    expect(sendEmail.mock.calls[0][0].html).toContain("482913");
  });

  it("returns ok for an unknown email and does not create a user or send mail", async () => {
    profile = null;
    authUsers.current = [];
    const res = await POST(req({ email: "nobody@example.com" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(generateLink).not.toHaveBeenCalled();
    expect(createUser).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith(
      "login_otp_consume",
      expect.objectContaining({
        p_email: "nobody@example.com",
        p_pending_hash: null,
        p_clear_pending: false,
      }),
    );
  });

  it("rolls back a GoTrue signup conversion and still answers ok", async () => {
    generateLink.mockResolvedValue({
      data: {
        user: { id: "created-user" },
        properties: { hashed_token: "tok", email_otp: "482913", verification_type: "signup" },
      },
      error: null,
    });
    const res = await POST(req({ email: "host@example.com" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(deleteUser).toHaveBeenCalledWith("created-user");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("answers ok when generateLink reports an unknown user", async () => {
    generateLink.mockResolvedValue({
      data: { user: null, properties: {} },
      error: { message: "User with this email not found", code: "user_not_found" },
    });
    const res = await POST(req({ email: "host@example.com" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(deleteUser).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("waits 60 seconds before another code can be sent", async () => {
    const first = await POST(req({ email: "host@example.com" }));
    expect(first.status).toBe(200);
    const second = await POST(req({ email: "host@example.com" }));
    expect(second.status).toBe(429);
    const body = await second.json();
    expect(body.error).toBe("resend_wait");
    expect(body.retry_after_sec).toBeGreaterThan(0);
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it("does not treat a spoofed profiles.email as an existing login", async () => {
    authUsers.current = [];
    profile = { id: "attacker-1", role: "show" };
    const res = await POST(req({ email: "victim@example.com" }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(from).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("emails a pitch code without creating the show account yet", async () => {
    profile = null;
    authUsers.current = [];
    verifyOutreachToken.mockReturnValue({ outreach_id: "out-1", iat: 1, v: 1 });
    getOutreachById.mockResolvedValue({
      id: "out-1",
      show_name: "Daily",
      sent_to_email: " New@Example.com ",
    });
    const res = await POST(
      req({ email: "new@example.com", outreach_token: "pitch-token" }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(createUser).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const sent = sendEmail.mock.calls[0][0];
    expect(sent.to).toBe("new@example.com");
    expect(sent.text).toMatch(/\b\d{6}\b/);
    expect(rpc).toHaveBeenCalledWith(
      "login_otp_consume",
      expect.objectContaining({
        p_action: "send",
        p_email: "new@example.com",
        p_pending_outreach: "out-1",
        p_pending_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    );
    const pendingExpires = Date.parse(
      rpc.mock.calls.at(-1)?.[1]?.p_pending_expires as string,
    );
    const remaining = pendingExpires - Date.now();
    expect(remaining).toBeGreaterThan(10 * 60 * 1000 - 5_000);
    expect(remaining).toBeLessThanOrEqual(10 * 60 * 1000);
  });

  it("returns ok when the outreach contact email does not match", async () => {
    profile = null;
    authUsers.current = [];
    verifyOutreachToken.mockReturnValue({ outreach_id: "out-1", iat: 1, v: 1 });
    getOutreachById.mockResolvedValue({
      id: "out-1",
      show_name: "Daily",
      sent_to_email: "host@example.com",
    });
    const res = await POST(
      req({ email: "other@example.com", outreach_token: "pitch-token" }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(createUser).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith(
      "login_otp_consume",
      expect.objectContaining({ p_email: "other@example.com", p_pending_hash: null }),
    );
  });

  it("keeps an invalid outreach token as 401", async () => {
    verifyOutreachToken.mockReturnValue(null);
    const res = await POST(
      req({ email: "new@example.com", outreach_token: "bad-token" }),
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Invalid outreach token" });
    expect(rpc).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("keeps a missing outreach as 404", async () => {
    verifyOutreachToken.mockReturnValue({ outreach_id: "gone", iat: 1, v: 1 });
    getOutreachById.mockResolvedValue(null);
    const res = await POST(
      req({ email: "new@example.com", outreach_token: "pitch-token" }),
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Outreach not found" });
    expect(rpc).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("fails closed when the limiter is unavailable", async () => {
    rpc.mockResolvedValue({
      data: null,
      error: { message: "function login_otp_consume does not exist" },
    });
    const res = await POST(req({ email: "host@example.com" }));
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "unavailable" });
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("keeps /deals/1 on the generateLink redirect", async () => {
    const res = await POST(req({ email: "host@example.com", next: "/deals/1" }));
    expect(res.status).toBe(200);
    expect(generateLink).toHaveBeenCalledWith(
      expect.objectContaining({
        options: expect.objectContaining({
          redirectTo: "https://www.taylslate.com/callback?next=%2Fdeals%2F1",
        }),
      }),
    );
  });

  it.each(["//evil.example", "/..//evil.example"])(
    "encodes /dashboard on generateLink when next is %j",
    async (next) => {
      store.clear();
      const res = await POST(req({ email: "host@example.com", next }));
      expect(res.status).toBe(200);
      expect(generateLink).toHaveBeenCalledWith(
        expect.objectContaining({
          options: expect.objectContaining({
            redirectTo: "https://www.taylslate.com/callback?next=%2Fdashboard",
          }),
        }),
      );
    },
  );
});

describe("POST /api/auth/login/otp show sign-up", () => {
  /** rate_limit_hit answers per bucket; every other RPC keeps the default. */
  function limitBuckets(buckets: Record<string, boolean | "error">) {
    rpc.mockImplementation(
      async (
        name: string,
        args: LoginOtpRpcArgs & { lookup?: string; p_bucket?: string },
      ) => {
        if (name === "rate_limit_hit") {
          const answer = buckets[args.p_bucket ?? ""] ?? true;
          if (answer === "error") {
            return { data: null, error: { message: "secret-db-text" } };
          }
          return { data: answer, error: null };
        }
        if (name === "auth_user_ids_for_email") {
          const lookup = String(args.lookup ?? "").toLowerCase();
          return {
            data: authUsers.current
              .filter((user) => user.email.toLowerCase() === lookup)
              .map((user) => user.id),
            error: null,
          };
        }
        return { data: applyLoginOtpRpc(store, args, Date.now()), error: null };
      },
    );
  }

  it("mints a sign-up code for an unknown address with intent show_signup", async () => {
    authUsers.current = [];
    const res = await POST(
      req({ email: "new@example.com", intent: "show_signup" }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    expect(createUser).not.toHaveBeenCalled();
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).toHaveBeenCalledTimes(1);
    const sent = sendEmail.mock.calls[0][0];
    expect(sent.to).toBe("new@example.com");
    expect(sent.text).toMatch(/\b\d{6}\b/);
    expect(rpc).toHaveBeenCalledWith(
      "login_otp_consume",
      expect.objectContaining({
        p_action: "send",
        p_email: "new@example.com",
        p_pending_outreach: "show_signup",
        p_pending_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
      }),
    );
    const pendingExpires = Date.parse(
      rpc.mock.calls.at(-1)?.[1]?.p_pending_expires as string,
    );
    const remaining = pendingExpires - Date.now();
    expect(remaining).toBeGreaterThan(10 * 60 * 1000 - 5_000);
    expect(remaining).toBeLessThanOrEqual(10 * 60 * 1000);
  });

  it("gives an existing user a normal login code and writes no profile", async () => {
    const res = await POST(
      req({ email: "host@example.com", intent: "show_signup" }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(generateLink).toHaveBeenCalledWith(
      expect.objectContaining({ email: "host@example.com", type: "magiclink" }),
    );
    expect(createUser).not.toHaveBeenCalled();
    expect(from).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith(
      "login_otp_consume",
      expect.objectContaining({
        p_email: "host@example.com",
        p_pending_outreach: "show_signup",
        p_pending_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
        p_clear_pending: false,
      }),
    );
    const pendingExpires = Date.parse(
      rpc.mock.calls.find((call) => call[0] === "login_otp_consume")?.[1]
        ?.p_pending_expires as string,
    );
    const remaining = pendingExpires - Date.now();
    expect(remaining).toBeGreaterThan(10 * 60 * 1000 - 5_000);
    expect(remaining).toBeLessThanOrEqual(10 * 60 * 1000);
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail.mock.calls[0][0].html).toContain("482913");
  });

  it("keys show_signup_ip_day with the platform client IP", async () => {
    authUsers.current = [];
    const res = await POST(
      req(
        { email: "new@example.com", intent: "show_signup" },
        {
          "x-vercel-forwarded-for": "198.51.100.20",
          "x-forwarded-for": "203.0.113.5, 10.0.0.1",
        },
      ),
    );
    expect(res.status).toBe(200);
    const dayHits = rpc.mock.calls.filter(
      (call) =>
        call[0] === "rate_limit_hit" &&
        (call[1] as { p_bucket?: string }).p_bucket === "show_signup_ip_day",
    );
    expect(dayHits).toHaveLength(1);
    expect(dayHits[0]?.[1]).toEqual(
      expect.objectContaining({ p_key: "198.51.100.20" }),
    );
  });

  it("answers the same body for an existing and an unknown address", async () => {
    const existing = await POST(
      req({ email: "host@example.com", intent: "show_signup" }, { "x-forwarded-for": "203.0.113.1" }),
    );
    authUsers.current = [];
    const unknown = await POST(
      req({ email: "new@example.com", intent: "show_signup" }, { "x-forwarded-for": "203.0.113.2" }),
    );
    expect(existing.status).toBe(200);
    expect(unknown.status).toBe(200);
    expect(await existing.json()).toEqual(await unknown.json());
    expect(existing.headers.get("Cache-Control")).toBe("no-store");
    expect(unknown.headers.get("Cache-Control")).toBe("no-store");
  });

  it("ignores any other intent value and any role field", async () => {
    authUsers.current = [];
    const res = await POST(
      req({ email: "new@example.com", intent: "admin", role: "admin", tier: "operator" }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(sendEmail).not.toHaveBeenCalled();
    expect(createUser).not.toHaveBeenCalled();
    expect(rpc).toHaveBeenCalledWith(
      "login_otp_consume",
      expect.objectContaining({ p_email: "new@example.com", p_pending_hash: null }),
    );
  });

  it("does not let a role field change the sign-up marker", async () => {
    authUsers.current = [];
    const res = await POST(
      req({ email: "new@example.com", intent: "show_signup", role: "admin" }),
    );
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith(
      "login_otp_consume",
      expect.objectContaining({ p_pending_outreach: "show_signup" }),
    );
  });

  it("keeps the outreach path ahead of the sign-up intent", async () => {
    authUsers.current = [];
    verifyOutreachToken.mockReturnValue({ outreach_id: "out-1", iat: 1, v: 1 });
    getOutreachById.mockResolvedValue({
      id: "out-1",
      sent_to_email: "new@example.com",
    });
    const res = await POST(
      req({
        email: "new@example.com",
        outreach_token: "pitch-token",
        intent: "show_signup",
      }),
    );
    expect(res.status).toBe(200);
    expect(rpc).toHaveBeenCalledWith(
      "login_otp_consume",
      expect.objectContaining({ p_pending_outreach: "out-1" }),
    );
  });

  it("rate limits show sign-up per IP per day and fails closed", async () => {
    authUsers.current = [];
    limitBuckets({ show_signup_ip_day: false });
    const limited = await POST(
      req({ email: "new@example.com", intent: "show_signup" }),
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Cache-Control")).toBe("no-store");
    expect(limited.headers.get("Retry-After")).toBeTruthy();
    expect(sendEmail).not.toHaveBeenCalled();

    limitBuckets({ show_signup_ip_day: "error" });
    const closed = await POST(
      req({ email: "new2@example.com", intent: "show_signup" }),
    );
    expect(closed.status).toBe(503);
    expect(await closed.json()).toEqual({ error: "unavailable" });
    expect(closed.headers.get("Cache-Control")).toBe("no-store");
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("spends the sign-up budget for an existing address too", async () => {
    limitBuckets({ show_signup_ip_day: false });
    const res = await POST(
      req({ email: "host@example.com", intent: "show_signup" }),
    );
    expect(res.status).toBe(429);
    expect(generateLink).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("does not spend the sign-up budget without the intent", async () => {
    const res = await POST(req({ email: "host@example.com" }));
    expect(res.status).toBe(200);
    const buckets = rpc.mock.calls
      .filter((call) => call[0] === "rate_limit_hit")
      .map((call) => (call[1] as { p_bucket?: string }).p_bucket);
    expect(buckets).not.toContain("show_signup_ip_day");
  });

  it("keeps the generic send limiter in front (429 and closed failure)", async () => {
    limitBuckets({ login_code_send_email: false });
    const limited = await POST(
      req({ email: "new@example.com", intent: "show_signup" }),
    );
    expect(limited.status).toBe(429);
    expect(limited.headers.get("Cache-Control")).toBe("no-store");

    limitBuckets({ login_code_send_email: "error" });
    const closed = await POST(
      req({ email: "new3@example.com", intent: "show_signup" }),
    );
    expect(closed.status).toBe(503);
    expect(closed.headers.get("Cache-Control")).toBe("no-store");
  });

  it("sets Cache-Control no-store on every response", async () => {
    const ok = await POST(req({ email: "host@example.com" }));
    expect(ok.headers.get("Cache-Control")).toBe("no-store");

    const bad = await POST(req({ email: "   " }));
    expect(bad.headers.get("Cache-Control")).toBe("no-store");

    rpc.mockResolvedValue({ data: null, error: { message: "secret-db-text" } });
    const unavailableRes = await POST(req({ email: "other@example.com" }));
    expect(unavailableRes.status).toBe(503);
    expect(unavailableRes.headers.get("Cache-Control")).toBe("no-store");
  });

  it("never returns DB text from any failing dependency", async () => {
    authUsers.current = [];
    sendEmail.mockResolvedValue({
      ok: false,
      reason: "secret-db-text",
      error: new Error("secret-db-text"),
    });
    const sendFail = await POST(
      req({ email: "new@example.com", intent: "show_signup" }),
    );
    expect(sendFail.status).toBe(500);
    expect(JSON.stringify(await sendFail.json())).not.toContain("secret-db-text");

    rpc.mockResolvedValue({ data: null, error: { message: "secret-db-text" } });
    const rpcFail = await POST(
      req({ email: "new2@example.com", intent: "show_signup" }),
    );
    expect(JSON.stringify(await rpcFail.json())).not.toContain("secret-db-text");

    authUsers.current = [{ id: "show-1", email: "host@example.com" }];
    limitBuckets({});
    generateLink.mockResolvedValue({
      data: { user: null, properties: {} },
      error: { message: "secret-db-text" },
    });
    const linkFail = await POST(req({ email: "host@example.com" }));
    expect(JSON.stringify(await linkFail.json())).not.toContain("secret-db-text");
  });
});
