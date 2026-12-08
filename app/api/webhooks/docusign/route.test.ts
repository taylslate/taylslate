import { describe, it, expect, vi, beforeEach } from "vitest";
import { createHmac } from "node:crypto";

const { adminBuilder, supabaseAdmin, storageBuilder } = vi.hoisted(() => {
  const builder = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    single: vi.fn(),
    update: vi.fn().mockReturnThis(),
  };
  const storage = {
    upload: vi.fn().mockResolvedValue({ error: null }),
  };
  return {
    adminBuilder: builder,
    storageBuilder: storage,
    supabaseAdmin: {
      from: vi.fn(() => builder),
      storage: { from: vi.fn(() => storage) },
    },
  };
});

const getOutreachById = vi.fn();
const getWave12DealByEnvelopeId = vi.fn();
const updateWave12Deal = vi.fn();
const logEvent = vi.fn().mockResolvedValue(null);
const downloadCompletedDocument = vi.fn();
const downloadCertificate = vi.fn();
const sendEmail = vi.fn().mockResolvedValue({ ok: true });
const createSetupIntentForBrand = vi.fn();
const saveDealSetupSecret = vi.fn();
const recordBookedDeal = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({ supabaseAdmin }));
vi.mock("@/lib/deal-records", () => ({
  recordBookedDeal: (...a: unknown[]) => recordBookedDeal(...a),
}));
vi.mock("@/lib/data/queries", () => ({
  getOutreachById: (...a: unknown[]) => getOutreachById(...a),
  getWave12DealByEnvelopeId: (...a: unknown[]) => getWave12DealByEnvelopeId(...a),
  updateWave12Deal: (...a: unknown[]) => updateWave12Deal(...a),
}));
vi.mock("@/lib/data/events", () => ({
  logEvent: (...a: unknown[]) => logEvent(...a),
}));
vi.mock("@/lib/docusign/envelope", () => ({
  downloadCompletedDocument: (...a: unknown[]) => downloadCompletedDocument(...a),
  downloadCertificate: (...a: unknown[]) => downloadCertificate(...a),
  voidEnvelope: vi.fn().mockResolvedValue({ ok: true }),
}));
vi.mock("@/lib/email/send", () => ({
  sendEmail: (...a: unknown[]) => sendEmail(...a),
}));
vi.mock("@/lib/stripe/setup-intent", () => ({
  createSetupIntentForBrand: (...a: unknown[]) => createSetupIntentForBrand(...a),
}));
vi.mock("@/lib/deals/payment-secrets", () => ({
  saveDealSetupSecret: (...a: unknown[]) => saveDealSetupSecret(...a),
}));

import { POST } from "./route";

const SECRET = "test_docusign_webhook_secret";

function signedRequest(body: object): Request {
  const raw = JSON.stringify(body);
  const sig = createHmac("sha256", SECRET).update(raw).digest("base64");
  return new Request("http://x/api/webhooks/docusign", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-DocuSign-Signature-1": sig,
    },
    body: raw,
  });
}

const baseDeal = {
  id: "deal-1",
  outreach_id: "out-1",
  brand_profile_id: "bp1",
  show_profile_id: "sp1",
  status: "planning",
  agreed_cpm: 28,
  agreed_episode_count: 4,
  agreed_placement: "mid-roll",
  agreed_flight_start: "2026-05-01",
  agreed_flight_end: "2026-05-31",
  docusign_envelope_id: "env-1",
  brand_signed_at: null,
  show_signed_at: null,
  created_at: "2026-04-23T00:00:00Z",
  updated_at: "2026-04-23T00:00:00Z",
};

describe("POST /api/webhooks/docusign", () => {
  beforeEach(() => {
    process.env.DOCUSIGN_WEBHOOK_SECRET = SECRET;
    vi.clearAllMocks();
    getWave12DealByEnvelopeId.mockResolvedValue(baseDeal);
    updateWave12Deal.mockImplementation(async (id: string, patch: object) => ({
      ...baseDeal,
      ...patch,
      id,
    }));
    downloadCompletedDocument.mockResolvedValue(Buffer.from("signedpdfbytes"));
    downloadCertificate.mockResolvedValue(Buffer.from("certificatebytes"));
    // Mocks for sub-queries used by the email helpers
    adminBuilder.single.mockResolvedValue({ data: null, error: null });
    getOutreachById.mockResolvedValue({ show_name: "Daily Briefing" });
    createSetupIntentForBrand.mockResolvedValue({
      setupIntentId: "si_test",
      clientSecret: "si_test_secret",
      stripeCustomerId: "cus_test",
    });
    saveDealSetupSecret.mockResolvedValue(true);
    recordBookedDeal.mockResolvedValue(undefined);
  });

  it("rejects requests with a bad signature", async () => {
    const req = new Request("http://x/api/webhooks/docusign", {
      method: "POST",
      headers: { "X-DocuSign-Signature-1": "wrong" },
      body: "{}",
    });
    const res = await POST(req as never);
    expect(res.status).toBe(401);
  });

  it("ignores when no matching deal", async () => {
    getWave12DealByEnvelopeId.mockResolvedValueOnce(null);
    const res = await POST(
      signedRequest({
        event: "envelope-completed",
        data: {
          envelopeId: "missing",
          envelopeSummary: { status: "completed", recipients: { signers: [] } },
        },
      }) as never
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ignored).toBe("no_matching_deal");
  });

  it("records brand_signed event", async () => {
    const res = await POST(
      signedRequest({
        event: "recipient-completed",
        data: {
          envelopeId: "env-1",
          envelopeSummary: {
            status: "sent",
            recipients: {
              signers: [
                { recipientId: "1", signedDateTime: "2026-04-23T12:00:00Z" },
              ],
            },
          },
        },
      }) as never
    );
    expect(res.status).toBe(200);
    expect(updateWave12Deal).toHaveBeenCalledWith(
      "deal-1",
      expect.objectContaining({ status: "brand_signed" })
    );
    expect(logEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "io.brand_signed" })
    );
    expect(recordBookedDeal).not.toHaveBeenCalled();
  });

  it("records io.webhook_ignored when a delivered event carries no usable recipient data", async () => {
    // Mirrors the production failure: Connect delivers + HMAC passes, but the
    // configuration omits envelopeSummary/recipients ("Include Data" gap), so
    // there is no status or signedDateTime to classify on. Must NOT transition,
    // and must leave a queryable trail instead of a silent 200.
    const res = await POST(
      signedRequest({
        event: "recipient-completed",
        data: { envelopeId: "env-1" },
      }) as never
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.ignored).toBe("ignored");
    expect(updateWave12Deal).not.toHaveBeenCalled();
    const types = logEvent.mock.calls.map((c) => c[0].eventType);
    expect(types).toContain("io.webhook_ignored");
  });

  it("uploads PDFs and fires io.completed on full signature", async () => {
    const res = await POST(
      signedRequest({
        event: "envelope-completed",
        data: {
          envelopeId: "env-1",
          envelopeSummary: {
            status: "completed",
            recipients: {
              signers: [
                { recipientId: "1", signedDateTime: "2026-04-23T12:00:00Z" },
                { recipientId: "2", signedDateTime: "2026-04-24T08:00:00Z" },
              ],
            },
          },
        },
      }) as never
    );
    expect(res.status).toBe(200);
    expect(storageBuilder.upload).toHaveBeenCalledTimes(2);
    const types = logEvent.mock.calls.map((c) => c[0].eventType);
    expect(types).toContain("io.show_signed");
    expect(types).toContain("io.completed");
    expect(recordBookedDeal).toHaveBeenCalledWith("deal-1");
  });

  it("marks the persisted IO record signed on show signature", async () => {
    const res = await POST(
      signedRequest({
        event: "envelope-completed",
        data: {
          envelopeId: "env-1",
          envelopeSummary: {
            status: "completed",
            recipients: {
              signers: [
                { recipientId: "1", signedDateTime: "2026-04-23T12:00:00Z" },
                { recipientId: "2", signedDateTime: "2026-04-24T08:00:00Z" },
              ],
            },
          },
        },
      }) as never
    );
    expect(res.status).toBe(200);
    expect(supabaseAdmin.from).toHaveBeenCalledWith("insertion_orders");
    expect(adminBuilder.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "signed", signed_at: "2026-04-24T08:00:00Z" })
    );
    // Matched on the deal-derived io_number so a legacy IO-{year}-NNNN row on
    // the same deal is never touched.
    expect(adminBuilder.eq).toHaveBeenCalledWith("io_number", "IO-DEAL-1");
    expect(adminBuilder.eq).toHaveBeenCalledWith("deal_id", "deal-1");
  });

  it("completes a legacy package and marks the persisted IO signed", async () => {
    getWave12DealByEnvelopeId.mockResolvedValueOnce({
      ...baseDeal,
      outreach_id: null,
      brand_profile_id: null,
      show_profile_id: null,
      ad_type: "package",
    });
    const res = await POST(
      signedRequest({
        event: "envelope-completed",
        data: {
          envelopeId: "env-1",
          envelopeSummary: {
            status: "completed",
            recipients: {
              signers: [
                { recipientId: "1", signedDateTime: "2026-04-23T12:00:00Z" },
                { recipientId: "2", signedDateTime: "2026-04-24T08:00:00Z" },
              ],
            },
          },
        },
      }) as never
    );
    expect(res.status).toBe(200);
    expect(updateWave12Deal).toHaveBeenCalledWith(
      "deal-1",
      expect.objectContaining({ status: "show_signed" })
    );
    expect(adminBuilder.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "signed" })
    );
    expect(adminBuilder.eq).toHaveBeenCalledWith("io_number", "IO-DEAL-1");
  });

  it("still updates the IO record on an idempotent replay (retry heals a failed update)", async () => {
    getWave12DealByEnvelopeId.mockResolvedValueOnce({
      ...baseDeal,
      brand_signed_at: "2026-04-23T12:00:00Z",
      show_signed_at: "2026-04-24T08:00:00Z",
      signed_io_pdf_url: "deals/deal-1/signed-io.pdf",
    });
    const res = await POST(
      signedRequest({
        event: "envelope-completed",
        data: {
          envelopeId: "env-1",
          envelopeSummary: {
            status: "completed",
            recipients: {
              signers: [
                { recipientId: "1", signedDateTime: "2026-04-23T12:00:00Z" },
                { recipientId: "2", signedDateTime: "2026-04-24T08:00:00Z" },
              ],
            },
          },
        },
      }) as never
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.idempotent).toBe(true);
    expect(recordBookedDeal).toHaveBeenCalledWith("deal-1");
    // The IO-status update sits BEFORE the early-return, so replays heal it.
    expect(adminBuilder.update).toHaveBeenCalledWith(
      expect.objectContaining({ status: "signed" })
    );
    // ...but the heavy work stays skipped.
    expect(storageBuilder.upload).not.toHaveBeenCalled();
  });

  it("back-fills brand_signed + provisions SetupIntent on a one-shot envelope-completed", async () => {
    // Production case (envelope a6bc2e98…): this account's Connect emits
    // envelope-level events only, so a fully executed brand→show envelope arrives
    // as `completed` on a still-planning deal that never passed through a discrete
    // brand_signed. The deal must record the brand signature AND provision the
    // SetupIntent (so the card-capture form is reachable), then record completion.
    adminBuilder.single
      // The completed branch does NOT notify the show, so the provisioner's
      // brand_profiles lookup is the first single() call.
      .mockResolvedValueOnce({
        data: { id: "bp1", user_id: "u_brand", brand_identity: "Acme Co." },
        error: null,
      })
      // provisioner: profiles
      .mockResolvedValueOnce({
        data: {
          id: "u_brand",
          email: "brand@example.com",
          full_name: "Brand Owner",
          company_name: null,
          stripe_customer_id: null,
        },
        error: null,
      })
      .mockResolvedValue({ data: null, error: null });

    const res = await POST(
      signedRequest({
        event: "envelope-completed",
        data: {
          envelopeId: "env-1",
          envelopeSummary: {
            status: "completed",
            recipients: {
              signers: [
                { recipientId: "1", signedDateTime: "2026-04-23T12:00:00Z" },
                { recipientId: "2", signedDateTime: "2026-04-24T08:00:00Z" },
              ],
            },
          },
        },
      }) as never
    );
    expect(res.status).toBe(200);
    // Brand handoff ran: brand_signed_at recorded from recipient 1, card provisioned.
    expect(updateWave12Deal).toHaveBeenCalledWith(
      "deal-1",
      expect.objectContaining({ brand_signed_at: "2026-04-23T12:00:00Z" })
    );
    expect(createSetupIntentForBrand).toHaveBeenCalledWith(
      expect.objectContaining({ dealId: "deal-1" })
    );
    // Completion still recorded (both timestamps, PDFs, terminal status).
    expect(updateWave12Deal).toHaveBeenCalledWith(
      "deal-1",
      expect.objectContaining({ status: "show_signed" })
    );
    const types = logEvent.mock.calls.map((c) => c[0].eventType);
    expect(types).toContain("io.brand_signed");
    expect(types).toContain("deal.setup_intent_created");
    expect(types).toContain("io.show_signed");
    expect(types).toContain("io.completed");
  });

  it("does not double-provision when the deal already went through brand_signed", async () => {
    // A recipient-events-working deal (brand_signed_at already set) that then
    // completes must NOT re-run the brand handoff.
    getWave12DealByEnvelopeId.mockResolvedValueOnce({
      ...baseDeal,
      brand_signed_at: "2026-04-23T12:00:00Z",
    });
    const res = await POST(
      signedRequest({
        event: "envelope-completed",
        data: {
          envelopeId: "env-1",
          envelopeSummary: {
            status: "completed",
            recipients: {
              signers: [
                { recipientId: "1", signedDateTime: "2026-04-23T12:00:00Z" },
                { recipientId: "2", signedDateTime: "2026-04-24T08:00:00Z" },
              ],
            },
          },
        },
      }) as never
    );
    expect(res.status).toBe(200);
    expect(createSetupIntentForBrand).not.toHaveBeenCalled();
    const types = logEvent.mock.calls.map((c) => c[0].eventType);
    expect(types).not.toContain("io.brand_signed");
    expect(types).toContain("io.completed");
  });

  it("voids and cancels on declined", async () => {
    const res = await POST(
      signedRequest({
        event: "envelope-declined",
        data: {
          envelopeId: "env-1",
          envelopeSummary: {
            status: "declined",
            voidedReason: "not interested",
            recipients: { signers: [] },
          },
        },
      }) as never
    );
    expect(res.status).toBe(200);
    expect(updateWave12Deal).toHaveBeenCalledWith(
      "deal-1",
      expect.objectContaining({ status: "cancelled", cancellation_reason: "not interested" })
    );
    const types = logEvent.mock.calls.map((c) => c[0].eventType);
    expect(types).toContain("io.declined");
  });

  it("provisions a Stripe SetupIntent on brand_signed", async () => {
    // The route runs notifyShowOfBrandSignature() then
    // provisionBrandSetupIntent() against the same shared adminBuilder.
    // notifyShowOfBrandSignature short-circuits when its show_profiles
    // lookup returns null, but only after calling .single() three times
    // (deal → brand_profiles → show_profiles). We queue those nulls,
    // then supply real data for the provisioner's two lookups
    // (brand_profiles → profiles).
    adminBuilder.single
      // notify: deal lookup returns null → notify exits immediately
      .mockResolvedValueOnce({ data: null, error: null })
      // provisioner: brand_profiles
      .mockResolvedValueOnce({
        data: { id: "bp1", user_id: "u_brand", brand_identity: "Acme Co." },
        error: null,
      })
      // provisioner: profiles
      .mockResolvedValueOnce({
        data: {
          id: "u_brand",
          email: "brand@example.com",
          full_name: "Brand Owner",
          company_name: null,
          stripe_customer_id: null,
        },
        error: null,
      })
      // The deals UPDATE that persists setup_intent_id chains .eq() not
      // .single(); but if anything else falls through, default to null.
      .mockResolvedValue({ data: null, error: null });

    const res = await POST(
      signedRequest({
        event: "recipient-completed",
        data: {
          envelopeId: "env-1",
          envelopeSummary: {
            status: "sent",
            recipients: {
              signers: [
                { recipientId: "1", signedDateTime: "2026-04-23T12:00:00Z" },
              ],
            },
          },
        },
      }) as never
    );
    expect(res.status).toBe(200);
    expect(createSetupIntentForBrand).toHaveBeenCalledWith(
      expect.objectContaining({ dealId: "deal-1" })
    );
    expect(adminBuilder.update).toHaveBeenCalledWith({ setup_intent_id: "si_test" });
    expect(saveDealSetupSecret).toHaveBeenCalledWith("deal-1", "si_test_secret");
    const dealPayloads = adminBuilder.update.mock.calls.map((call) => call[0]);
    expect(JSON.stringify(dealPayloads)).not.toContain("si_test_secret");
    const types = logEvent.mock.calls.map((c) => c[0].eventType);
    expect(types).toContain("io.brand_signed");
    expect(types).toContain("deal.setup_intent_created");
    const setupEvent = logEvent.mock.calls
      .map((c) => c[0])
      .find((event) => event.eventType === "deal.setup_intent_created");
    expect(JSON.stringify(setupEvent)).not.toContain("si_test_secret");
  });

  it("is idempotent — replayed brand_signed is a no-op", async () => {
    getWave12DealByEnvelopeId.mockResolvedValueOnce({
      ...baseDeal,
      brand_signed_at: "2026-04-23T12:00:00Z",
    });
    const res = await POST(
      signedRequest({
        event: "recipient-completed",
        data: {
          envelopeId: "env-1",
          envelopeSummary: {
            status: "sent",
            recipients: {
              signers: [{ recipientId: "1", signedDateTime: "2026-04-23T12:00:00Z" }],
            },
          },
        },
      }) as never
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.idempotent).toBe(true);
    expect(updateWave12Deal).not.toHaveBeenCalled();
    expect(recordBookedDeal).not.toHaveBeenCalled();
  });

  it("still returns 200 when the price record write fails", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    recordBookedDeal.mockRejectedValueOnce(new Error("secret@example.com duplicate key"));
    const res = await POST(
      signedRequest({
        event: "envelope-completed",
        data: {
          envelopeId: "env-1",
          envelopeSummary: {
            status: "completed",
            recipients: {
              signers: [
                { recipientId: "1", signedDateTime: "2026-04-23T12:00:00Z" },
                { recipientId: "2", signedDateTime: "2026-04-24T08:00:00Z" },
              ],
            },
          },
        },
      }) as never
    );
    expect(res.status).toBe(200);
    expect(updateWave12Deal).toHaveBeenCalledWith(
      "deal-1",
      expect.objectContaining({ status: "show_signed" })
    );
    const text = logged.mock.calls.map((call) => call.map(String).join(" ")).join("\n");
    expect(text).not.toMatch(/secret@example.com|duplicate key/);
    logged.mockRestore();
  });
});
