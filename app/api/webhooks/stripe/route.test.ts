import { describe, it, expect, vi, beforeEach } from "vitest";

const { verifyAndHandleStripeEvent } = vi.hoisted(() => ({
  verifyAndHandleStripeEvent: vi.fn(),
}));

vi.mock("@/lib/stripe/webhook", () => ({
  verifyAndHandleStripeEvent: (...a: unknown[]) =>
    verifyAndHandleStripeEvent(...a),
}));

import { POST } from "./route";

function makeReq(headers: Record<string, string>, body: string): Request {
  return new Request("http://x/api/webhooks/stripe", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/webhooks/stripe", () => {
  it("returns 200 with event metadata on a verified event", async () => {
    verifyAndHandleStripeEvent.mockResolvedValueOnce({
      eventId: "evt_1",
      eventType: "charge.succeeded",
      handled: true,
    });

    const res = await POST(
      makeReq({ "stripe-signature": "t=1,v1=abc" }, '{"id":"evt_1"}') as never
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toMatchObject({
      ok: true,
      eventId: "evt_1",
      eventType: "charge.succeeded",
      handled: true,
    });
  });

  it("returns 400 when verification throws (bad signature)", async () => {
    const leak = "Invalid Stripe signature: No signatures found matching the expected signature";
    verifyAndHandleStripeEvent.mockRejectedValueOnce(new Error(leak));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(makeReq({ "stripe-signature": "wrong" }, "{}") as never);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body).toEqual({ error: "Webhook rejected" });
      expect(JSON.stringify(body)).not.toContain(leak);
      expect(errorSpy).toHaveBeenCalledWith("[stripe webhook]", leak);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns 400 Webhook rejected when verification throws a non-Error", async () => {
    const leak = 'relation "payments" does not exist';
    verifyAndHandleStripeEvent.mockRejectedValueOnce({ message: leak, code: "42P01" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(makeReq({}, "{}") as never);
      expect(res.status).toBe(400);
      const body = await res.json();
      expect(body).toEqual({ error: "Webhook rejected" });
      expect(JSON.stringify(body)).not.toContain(leak);
      expect(JSON.stringify(body)).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith("[stripe webhook]", "Unknown error");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("forwards the raw body bytes (not re-serialised JSON) to the verifier", async () => {
    verifyAndHandleStripeEvent.mockResolvedValueOnce({
      eventId: "evt_2",
      eventType: "payment_intent.succeeded",
      handled: true,
    });
    const raw = '{"id":"evt_2","spaces":  "preserved"}';
    await POST(makeReq({ "stripe-signature": "sig" }, raw) as never);
    const args = verifyAndHandleStripeEvent.mock.calls[0][0];
    expect(args.rawBody).toBe(raw);
    expect(args.signatureHeader).toBe("sig");
  });
});
