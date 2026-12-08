import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  getAuthenticatedUser,
  getBrandProfileByUserId,
  getWave12DealById,
  chargeForEpisode,
  ChargeAdTypeNotEnabledError,
  ChargeNotDeliveredError,
  ChargeOwnershipError,
} = vi.hoisted(() => {
  class ChargeOwnershipError extends Error {
    constructor() {
      super("IO line item does not belong to this deal.");
      this.name = "ChargeOwnershipError";
    }
  }
  class ChargeNotDeliveredError extends Error {
    constructor() {
      super("IO line item has not been delivered.");
      this.name = "ChargeNotDeliveredError";
    }
  }
  class ChargeAdTypeNotEnabledError extends Error {
    constructor() {
      super("This ad type is not available.");
      this.name = "ChargeAdTypeNotEnabledError";
    }
  }
  return {
    getAuthenticatedUser: vi.fn(),
    getBrandProfileByUserId: vi.fn(),
    getWave12DealById: vi.fn(),
    chargeForEpisode: vi.fn(),
    ChargeAdTypeNotEnabledError,
    ChargeNotDeliveredError,
    ChargeOwnershipError,
  };
});

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...a: unknown[]) => getAuthenticatedUser(...a),
  getBrandProfileByUserId: (...a: unknown[]) => getBrandProfileByUserId(...a),
  getWave12DealById: (...a: unknown[]) => getWave12DealById(...a),
}));
vi.mock("@/lib/stripe/payment-intent", () => ({
  chargeForEpisode: (...a: unknown[]) => chargeForEpisode(...a),
  ChargeAdTypeNotEnabledError,
  ChargeNotDeliveredError,
  ChargeOwnershipError,
}));

import { POST } from "./route";

function makeReq(body: object): Request {
  return new Request("http://x/api/deals/d1/charge-episode", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

const params = Promise.resolve({ id: "d1" });

beforeEach(() => {
  vi.clearAllMocks();
  process.env.INTERNAL_ADMIN_EMAILS = "ops@taylslate.com";
});

describe("POST /api/deals/[id]/charge-episode", () => {
  it("rejects unauthenticated callers", async () => {
    getAuthenticatedUser.mockResolvedValueOnce(null);
    const res = await POST(makeReq({ ioLineItemId: "li_1" }) as never, { params });
    expect(res.status).toBe(401);
  });

  it("rejects when ioLineItemId missing", async () => {
    getAuthenticatedUser.mockResolvedValueOnce({ id: "u1", email: "brand@x.com" });
    const res = await POST(makeReq({}) as never, { params });
    expect(res.status).toBe(400);
  });

  it("returns 404 when deal does not exist", async () => {
    getAuthenticatedUser.mockResolvedValueOnce({ id: "u1", email: "brand@x.com" });
    getWave12DealById.mockResolvedValueOnce(null);
    const res = await POST(
      makeReq({ ioLineItemId: "li_1" }) as never,
      { params }
    );
    expect(res.status).toBe(404);
  });

  it("forbids non-admin user not owning the deal's brand profile", async () => {
    getAuthenticatedUser.mockResolvedValueOnce({ id: "u_other", email: "other@x.com" });
    getWave12DealById.mockResolvedValueOnce({
      id: "d1",
      brand_profile_id: "bp_owner",
    });
    getBrandProfileByUserId.mockResolvedValueOnce({ id: "bp_other" });
    const res = await POST(
      makeReq({ ioLineItemId: "li_1" }) as never,
      { params }
    );
    expect(res.status).toBe(403);
    expect(chargeForEpisode).not.toHaveBeenCalled();
  });

  it("succeeds for the owning brand", async () => {
    getAuthenticatedUser.mockResolvedValueOnce({ id: "u_owner", email: "brand@x.com" });
    getWave12DealById.mockResolvedValueOnce({
      id: "d1",
      brand_profile_id: "bp_owner",
    });
    getBrandProfileByUserId.mockResolvedValueOnce({ id: "bp_owner" });
    chargeForEpisode.mockResolvedValueOnce({
      paymentId: "pay_x",
      stripePaymentIntentId: "pi_x",
      amountChargedCents: 25000,
      applicationFeeAmountCents: 2500,
      platformFeePercentageAtCharge: 0.10,
      status: "succeeded",
    });
    const res = await POST(
      makeReq({ ioLineItemId: "li_1" }) as never,
      { params }
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.paymentId).toBe("pay_x");
    expect(chargeForEpisode).toHaveBeenCalledWith({
      dealId: "d1",
      ioLineItemId: "li_1",
    });
  });

  it("allows internal admin caller without brand profile match", async () => {
    getAuthenticatedUser.mockResolvedValueOnce({ id: "u_admin", email: "ops@taylslate.com" });
    getWave12DealById.mockResolvedValueOnce({ id: "d1", brand_profile_id: "bp_owner" });
    chargeForEpisode.mockResolvedValueOnce({
      paymentId: "pay_y",
      stripePaymentIntentId: "pi_y",
      amountChargedCents: 10000,
      applicationFeeAmountCents: 1000,
      platformFeePercentageAtCharge: 0.10,
      status: "succeeded",
    });
    const res = await POST(
      makeReq({ ioLineItemId: "li_1" }) as never,
      { params }
    );
    expect(res.status).toBe(200);
    expect(getBrandProfileByUserId).not.toHaveBeenCalled();
  });

  it("returns 409 when the line has not been delivered", async () => {
    getAuthenticatedUser.mockResolvedValueOnce({ id: "u_owner", email: "brand@x.com" });
    getWave12DealById.mockResolvedValueOnce({
      id: "d1",
      brand_profile_id: "bp_owner",
    });
    getBrandProfileByUserId.mockResolvedValueOnce({ id: "bp_owner" });
    chargeForEpisode.mockRejectedValueOnce(new ChargeNotDeliveredError());
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(
        makeReq({ ioLineItemId: "li_1" }) as never,
        { params }
      );
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body).toEqual({ error: "This line has not been delivered." });
      expect(JSON.stringify(body)).not.toMatch(/amount|\$|gross|250/i);
      expect(errorSpy).toHaveBeenCalledWith(
        "[charge-episode] deal d1 line li_1: line has not been delivered"
      );
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns 409 when the ad type is not enabled", async () => {
    getAuthenticatedUser.mockResolvedValueOnce({ id: "u_owner", email: "brand@x.com" });
    getWave12DealById.mockResolvedValueOnce({ id: "d1", brand_profile_id: "bp_owner" });
    getBrandProfileByUserId.mockResolvedValueOnce({ id: "bp_owner" });
    chargeForEpisode.mockRejectedValueOnce(new ChargeAdTypeNotEnabledError());
    const res = await POST(makeReq({ ioLineItemId: "li_1" }) as never, { params });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "This ad type is not available." });
  });

  it("returns 404 with no amount when the line does not belong to the deal", async () => {
    getAuthenticatedUser.mockResolvedValueOnce({ id: "u_owner", email: "brand@x.com" });
    getWave12DealById.mockResolvedValueOnce({ id: "d1", brand_profile_id: "bp_owner" });
    getBrandProfileByUserId.mockResolvedValueOnce({ id: "bp_owner" });
    chargeForEpisode.mockRejectedValueOnce(new ChargeOwnershipError());
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await POST(
      makeReq({ ioLineItemId: "li_foreign" }) as never,
      { params }
    );
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "IO line item not found" });
    expect(errorSpy).toHaveBeenCalledTimes(1);
    expect(errorSpy.mock.calls[0].join(" ")).not.toMatch(/amount|\$|gross/i);
    errorSpy.mockRestore();
  });

  it("returns 502 Charge failed with no database text and no line id", async () => {
    const leak = 'relation "payments" does not exist';
    getAuthenticatedUser.mockResolvedValueOnce({ id: "u_owner", email: "brand@x.com" });
    getWave12DealById.mockResolvedValueOnce({ id: "d1", brand_profile_id: "bp_owner" });
    getBrandProfileByUserId.mockResolvedValueOnce({ id: "bp_owner" });
    chargeForEpisode.mockRejectedValueOnce(new Error(leak));
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(
        makeReq({ ioLineItemId: "io_foreign_9f3a" }) as never,
        { params }
      );
      expect(res.status).toBe(502);
      const body = await res.json();
      expect(body).toEqual({ error: "Charge failed." });
      const serialized = JSON.stringify(body);
      expect(serialized).not.toContain(leak);
      expect(serialized).not.toContain("io_foreign_9f3a");
      expect(errorSpy).toHaveBeenCalledWith(
        "[charge-episode] deal d1 line io_foreign_9f3a:",
        leak
      );
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("returns 502 Charge failed when the throw is not an Error", async () => {
    const leak = 'duplicate key value violates unique constraint "payments_pkey"';
    getAuthenticatedUser.mockResolvedValueOnce({ id: "u_owner", email: "brand@x.com" });
    getWave12DealById.mockResolvedValueOnce({ id: "d1", brand_profile_id: "bp_owner" });
    getBrandProfileByUserId.mockResolvedValueOnce({ id: "bp_owner" });
    chargeForEpisode.mockRejectedValueOnce({ message: leak, code: "23505" });
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const res = await POST(
        makeReq({ ioLineItemId: "li_1" }) as never,
        { params }
      );
      expect(res.status).toBe(502);
      const body = await res.json();
      expect(body).toEqual({ error: "Charge failed." });
      expect(JSON.stringify(body)).not.toContain(leak);
      expect(JSON.stringify(body)).not.toContain("23505");
      expect(errorSpy).toHaveBeenCalledWith(
        "[charge-episode] deal d1 line li_1:",
        "Unknown error"
      );
    } finally {
      errorSpy.mockRestore();
    }
  });
});
