import { beforeEach, describe, expect, it, vi } from "vitest";
import { NO_VERIFIED_OWNER, cadenceSpacedPostDates } from "@/lib/deals/package-lines";
import { derivePostDates } from "@/lib/pdf/io-generator";

const {
  getAuthenticatedUser,
  enforceLegacyIoDocusign,
  from,
  getAuthEmail,
  generateIoPdfFromDeal,
  persistIoForDeal,
  createEnvelope,
  getBrandSigningUrl,
  updateWave12Deal,
} = vi.hoisted(() => ({
  getAuthenticatedUser: vi.fn(),
  enforceLegacyIoDocusign: vi.fn(),
  from: vi.fn(),
  getAuthEmail: vi.fn(),
  generateIoPdfFromDeal: vi.fn(),
  persistIoForDeal: vi.fn(),
  createEnvelope: vi.fn(),
  getBrandSigningUrl: vi.fn(),
  updateWave12Deal: vi.fn(),
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
  updateWave12Deal: (...args: unknown[]) => updateWave12Deal(...args),
}));
vi.mock("@/lib/security/rate-limit", () => ({
  enforceLegacyIoDocusign: (...args: unknown[]) => enforceLegacyIoDocusign(...args),
}));
vi.mock("@/lib/auth/auth-email", () => ({
  getAuthEmail: (...args: unknown[]) => getAuthEmail(...args),
}));
vi.mock("@/lib/pdf/io-generator", async () => {
  const actual = await vi.importActual<typeof import("@/lib/pdf/io-generator")>("@/lib/pdf/io-generator");
  return {
    ...actual,
    generateIoPdfFromDeal: (...args: unknown[]) => generateIoPdfFromDeal(...args),
  };
});
vi.mock("@/lib/io/persist-io", () => ({
  persistIoForDeal: (...args: unknown[]) => persistIoForDeal(...args),
}));
vi.mock("@/lib/docusign/envelope", () => ({
  createEnvelope: (...args: unknown[]) => createEnvelope(...args),
  getBrandSigningUrl: (...args: unknown[]) => getBrandSigningUrl(...args),
  verifyEnvelopeTabsPlaced: vi.fn(async () => ({ ok: true, missing: [] })),
}));
vi.mock("@/lib/data/events", () => ({ logEvent: vi.fn(async () => null) }));
vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: { from: (...args: unknown[]) => from(...args) },
}));
vi.mock("next/server", async () => {
  const actual = await vi.importActual<typeof import("next/server")>("next/server");
  return { ...actual, after: (work: () => unknown) => work() };
});

import { POST } from "./route";

const BRAND = "brand-1";
const DEAL = "deal-1";

function dealRow(over: Record<string, unknown> = {}) {
  return {
    id: DEAL,
    brand_id: BRAND,
    show_id: "show-1",
    outreach_id: null,
    ad_type: "package",
    status: "planning",
    docusign_envelope_id: null,
    num_episodes: 3,
    placement: "mid-roll",
    flight_start: "2026-05-01",
    flight_end: "2026-05-31",
    total_gross: 3000,
    total_net: 3000,
    ...over,
  };
}

function table(row: unknown) {
  const builder: Record<string, unknown> = {};
  const self = () => builder;
  builder.select = vi.fn(self);
  builder.eq = vi.fn(self);
  builder.maybeSingle = vi.fn(async () => ({ data: row, error: null }));
  builder.then = (resolve: (value: unknown) => unknown) =>
    Promise.resolve({ data: Array.isArray(row) ? row : [], error: null }).then(resolve);
  return builder;
}

function rowsOf(rows: Array<Record<string, unknown>>, removed: string[]) {
  const filters: Array<(row: Record<string, unknown>) => boolean> = [];
  let deleting = false;
  let patch: Record<string, unknown> | null = null;
  const builder = {
    select: () => builder,
    eq: (column: string, value: unknown) => {
      filters.push((row) => row[column] === value);
      return builder;
    },
    in: (column: string, values: unknown[]) => {
      filters.push((row) => values.includes(row[column]));
      return builder;
    },
    limit: () => builder,
    update: (next: Record<string, unknown>) => {
      patch = next;
      return builder;
    },
    delete: () => {
      deleting = true;
      return builder;
    },
    maybeSingle: async () => ({ data: null, error: null }),
    then: (resolve: (value: { data: unknown; error: null }) => unknown) => {
      const matched = rows.filter((row) => filters.every((keep) => keep(row)));
      if (patch) {
        for (const row of matched) Object.assign(row, patch);
        return Promise.resolve({ data: matched, error: null }).then(resolve);
      }
      if (deleting) {
        for (const row of matched) {
          if (typeof row.id === "string") removed.push(row.id);
          const index = rows.indexOf(row);
          if (index >= 0) rows.splice(index, 1);
        }
      }
      return Promise.resolve({ data: deleting ? null : matched, error: null }).then(resolve);
    },
  };
  return builder;
}

function post() {
  return new Request(`http://x/api/deals/${DEAL}/io/docusign`, { method: "POST" });
}

describe("POST /api/deals/[id]/io/docusign", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getAuthenticatedUser.mockResolvedValue({ id: BRAND });
    enforceLegacyIoDocusign.mockResolvedValue(null);
    getAuthEmail.mockResolvedValue("brand@example.test");
    from.mockImplementation((name: string) => {
      if (name === "deals") return table(dealRow());
      if (name === "insertion_orders") return table([]);
      if (name === "shows") {
        return table({
          id: "show-1",
          name: "Harbor",
          platform: "podcast",
          episode_cadence: "weekly",
          ownership_status: "verified",
        });
      }
      if (name === "show_ownership_proofs") return table({ user_id: "owner-1", status: "verified" });
      if (name === "profiles") return table({ full_name: "Brand", company_name: null, is_managed: false });
      return table(null);
    });
    generateIoPdfFromDeal.mockResolvedValue({
      pdfBuffer: Buffer.from("pdf"),
      ioNumber: "IO-DEAL-1",
      totalGross: 3000,
      totalNet: 3000,
      totalDownloads: 0,
      postDates: [],
      lineItems: [{ price_type: "flat_rate", gross_rate: 1000, net_due: 1000, gross_cpm: 0, guaranteed_downloads: 0 }],
    });
    persistIoForDeal.mockResolvedValue({ created: true });
    createEnvelope.mockResolvedValue({ envelopeId: "env-1" });
    getBrandSigningUrl.mockResolvedValue({ url: "https://sign.example/brand" });
    updateWave12Deal.mockResolvedValue({ id: DEAL });
  });

  it("returns 401 when signed out", async () => {
    getAuthenticatedUser.mockResolvedValueOnce(null);
    const res = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
    expect(res.status).toBe(401);
  });

  it("returns the same 404 for a missing deal and another brand", async () => {
    from.mockImplementation((name: string) => (name === "deals" ? table(null) : table(null)));
    const missing = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
    from.mockImplementation((name: string) =>
      name === "deals" ? table(dealRow({ brand_id: "someone-else" })) : table(null)
    );
    const other = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
    expect(missing.status).toBe(404);
    expect(other.status).toBe(404);
    expect(await missing.json()).toEqual(await other.json());
  });

  it("returns 429 from the limiter", async () => {
    enforceLegacyIoDocusign.mockResolvedValueOnce(new Response("{}", { status: 429 }));
    const res = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
    expect(res.status).toBe(429);
  });

  it("returns 409 for impression, a non-package, outreach, a sent IO, and no owner", async () => {
    async function statusFor(row: Record<string, unknown>, owner: unknown = { user_id: "owner-1", status: "verified" }) {
      from.mockImplementation((name: string) => {
        if (name === "deals") return table(dealRow(row));
        if (name === "insertion_orders") return table(row.orders ?? []);
        if (name === "shows") {
          return table({ id: "show-1", name: "Harbor", platform: "podcast", ownership_status: owner ? "verified" : "unclaimed" });
        }
        if (name === "show_ownership_proofs") return table(owner);
        if (name === "profiles") return table({ is_managed: false, full_name: "Brand" });
        return table(null);
      });
      const res = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
      return res.status;
    }
    expect(await statusFor({ ad_type: "impression" })).toBe(409);
    expect(await statusFor({ ad_type: "host_read" })).toBe(409);
    expect(await statusFor({ outreach_id: "out-1" })).toBe(409);
    expect(await statusFor({ orders: [{ sent_at: "2026-05-01", status: "sent" }] })).toBe(409);
    const noOwner = await statusFor({}, null);
    expect(noOwner).toBe(409);
  });

  it("creates the package envelope and does not create one when persist fails", async () => {
    const res = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ signing_url: "https://sign.example/brand", envelope_id: "env-1" });
    expect(persistIoForDeal).toHaveBeenCalled();
    const rendered = generateIoPdfFromDeal.mock.calls[0][0];
    expect(rendered.packageDeal).toMatchObject({ adType: "package", totalCents: 300000, reads: 3 });
    expect(createEnvelope).toHaveBeenCalled();

    persistIoForDeal.mockRejectedValueOnce(new Error("no"));
    createEnvelope.mockClear();
    const failed = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
    expect(failed.status).toBe(500);
    expect(createEnvelope).not.toHaveBeenCalled();
    expect(NO_VERIFIED_OWNER.length).toBeGreaterThan(10);
  });

  it("deletes an unsent draft and leaves payments and another deal's IO", async () => {
    const removed: string[] = [];
    const orders = [
      { id: "io-draft", deal_id: DEAL, sent_at: null, status: "draft", io_number: "IO-2026-0004" },
      { id: "io-other-deal", deal_id: "deal-other", sent_at: null, status: "draft", io_number: "IO-2026-0099" },
    ];
    const lines = [
      { id: "line-draft", io_id: "io-draft", verified: false, post_date: null },
      { id: "line-other", io_id: "io-other-deal", verified: false },
    ];
    const payments = [{ id: "pay-kept", io_line_item_id: "line-other", deal_id: "deal-other" }];
    from.mockImplementation((name: string) => {
      if (name === "deals") return table(dealRow());
      if (name === "shows") {
        return table({
          id: "show-1",
          name: "Harbor",
          platform: "podcast",
          episode_cadence: "weekly",
          ownership_status: "verified",
        });
      }
      if (name === "show_ownership_proofs") return table({ user_id: "owner-1", status: "verified" });
      if (name === "profiles") return table({ full_name: "Brand", is_managed: false });
      if (name === "insertion_orders") return rowsOf(orders, removed);
      if (name === "io_line_items") return rowsOf(lines, removed);
      if (name === "payments") return rowsOf(payments, removed);
      return table(null);
    });
    const res = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
    expect(res.status).toBe(200);
    expect(removed).toContain("line-draft");
    expect(removed).toContain("io-draft");
    expect(removed).not.toContain("io-other-deal");
    expect(removed).not.toContain("line-other");
    expect(removed).not.toContain("pay-kept");
    expect(payments.map((row) => row.id)).toEqual(["pay-kept"]);
    expect(orders.map((row) => row.id)).toEqual(["io-other-deal"]);
    expect(persistIoForDeal).toHaveBeenCalled();
  });

  it("accepts a freshly generated draft when cadence does not fit the flight", async () => {
    const cases = [
      { cadence: "weekly", reads: 8, end: "2026-05-31" },
      { cadence: "weekly", reads: 10, end: "2026-05-31" },
      { cadence: "weekly", reads: 12, end: "2026-06-30" },
      { cadence: "multiple_weekly", reads: 12, end: "2026-05-31" },
      { cadence: "monthly", reads: 3, end: "2026-05-31" },
    ] as const;
    for (const sample of cases) {
      const removed: string[] = [];
      const dates = cadenceSpacedPostDates("2026-05-01", sample.reads, sample.cadence);
      const squeezed = derivePostDates("2026-05-01", sample.end, sample.reads, sample.cadence);
      expect(dates).not.toEqual(squeezed);
      const orders = [
        {
          id: "io-draft",
          deal_id: DEAL,
          sent_at: null,
          status: "draft",
          io_number: "IO-2026-0004",
          payment_terms: null,
        },
      ];
      const lines = dates.map((post_date, index) => ({
        id: `line-${index}`,
        io_id: "io-draft",
        verified: false,
        post_date,
      }));
      from.mockImplementation((name: string) => {
        if (name === "deals") {
          return table(
            dealRow({
              num_episodes: sample.reads,
              flight_start: "2026-05-01",
              flight_end: sample.end,
              total_gross: sample.reads * 100,
              total_net: sample.reads * 100,
            })
          );
        }
        if (name === "shows") {
          return table({
            id: "show-1",
            name: "Harbor",
            platform: "podcast",
            episode_cadence: sample.cadence,
            ownership_status: "verified",
          });
        }
        if (name === "show_ownership_proofs") return table({ user_id: "owner-1", status: "verified" });
        if (name === "profiles") return table({ full_name: "Brand", is_managed: false });
        if (name === "insertion_orders") return rowsOf(orders, removed);
        if (name === "io_line_items") return rowsOf(lines, removed);
        if (name === "payments") return rowsOf([], removed);
        return table(null);
      });
      generateIoPdfFromDeal.mockResolvedValueOnce({
        pdfBuffer: Buffer.from("pdf"),
        ioNumber: "IO-DEAL-1",
        totalGross: sample.reads * 100,
        totalNet: sample.reads * 100,
        totalDownloads: 0,
        postDates: squeezed,
        lineItems: [],
      });
      const res = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
      expect(res.status, `${sample.cadence} ${sample.reads}`).toBe(200);
      expect(persistIoForDeal).toHaveBeenCalled();
      persistIoForDeal.mockClear();
    }
  });

  it("returns 409 when a payment is on this deal's draft", async () => {
    const removed: string[] = [];
    const dates = cadenceSpacedPostDates("2026-05-01", 3, "weekly");
    const orders = [{ id: "io-draft", deal_id: DEAL, sent_at: null, status: "draft", io_number: "IO-2026-0004" }];
    const lines = dates.map((post_date, index) => ({
      id: `line-${index}`,
      io_id: "io-draft",
      verified: false,
      post_date,
    }));
    const payments = [{ id: "pay-own", io_line_item_id: "line-0", deal_id: DEAL }];
    from.mockImplementation((name: string) => {
      if (name === "deals") return table(dealRow());
      if (name === "shows") {
        return table({
          id: "show-1",
          name: "Harbor",
          platform: "podcast",
          episode_cadence: "weekly",
          ownership_status: "verified",
        });
      }
      if (name === "show_ownership_proofs") return table({ user_id: "owner-1", status: "verified" });
      if (name === "profiles") return table({ full_name: "Brand", is_managed: false });
      if (name === "insertion_orders") return rowsOf(orders, removed);
      if (name === "io_line_items") return rowsOf(lines, removed);
      if (name === "payments") return rowsOf(payments, removed);
      return table(null);
    });
    const res = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "A draft IO for this deal cannot be replaced." });
    expect(removed).not.toContain("io-draft");
    expect(removed).not.toContain("line-0");
    expect(removed).not.toContain("pay-own");
    expect(persistIoForDeal).not.toHaveBeenCalled();
  });

  it("does not roll back an IO that is already signed", async () => {
    const orders = [
      {
        id: "io-signed",
        deal_id: DEAL,
        io_number: "IO-DEAL-1",
        sent_at: "2026-05-02T00:00:00.000Z",
        status: "sent",
        signed_at: "2026-05-03T00:00:00.000Z",
      },
    ];
    from.mockImplementation((name: string) => {
      if (name === "deals") return table(dealRow());
      if (name === "shows") {
        return table({
          id: "show-1",
          name: "Harbor",
          platform: "podcast",
          episode_cadence: "weekly",
          ownership_status: "verified",
        });
      }
      if (name === "show_ownership_proofs") return table({ user_id: "owner-1", status: "verified" });
      if (name === "profiles") return table({ full_name: "Brand", is_managed: false });
      if (name === "insertion_orders") return rowsOf(orders, []);
      if (name === "io_line_items") return rowsOf([], []);
      if (name === "payments") return rowsOf([], []);
      return table(null);
    });
    const res = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "This IO was already sent." });
    expect(orders[0]).toMatchObject({
      status: "sent",
      sent_at: "2026-05-02T00:00:00.000Z",
      signed_at: "2026-05-03T00:00:00.000Z",
    });
    expect(createEnvelope).not.toHaveBeenCalled();
  });

  it("returns 409 when the draft dates differ from the package", async () => {
    const removed: string[] = [];
    const orders = [
      {
        id: "io-draft",
        deal_id: DEAL,
        sent_at: null,
        status: "draft",
        io_number: "IO-2026-0004",
        payment_terms: "Net 15",
      },
    ];
    const lines = [{ id: "line-draft", io_id: "io-draft", verified: false, post_date: "2026-06-01" }];
    from.mockImplementation((name: string) => {
      if (name === "deals") return table(dealRow());
      if (name === "shows") {
        return table({
          id: "show-1",
          name: "Harbor",
          platform: "podcast",
          episode_cadence: "weekly",
          ownership_status: "verified",
        });
      }
      if (name === "show_ownership_proofs") return table({ user_id: "owner-1", status: "verified" });
      if (name === "profiles") return table({ full_name: "Brand", is_managed: false });
      if (name === "insertion_orders") return rowsOf(orders, removed);
      if (name === "io_line_items") return rowsOf(lines, removed);
      if (name === "payments") return rowsOf([], removed);
      return table(null);
    });
    generateIoPdfFromDeal.mockResolvedValueOnce({
      pdfBuffer: Buffer.from("pdf"),
      ioNumber: "IO-DEAL-1",
      totalGross: 3000,
      totalNet: 3000,
      totalDownloads: 0,
      postDates: ["2026-05-01", "2026-05-08", "2026-05-15"],
      lineItems: [],
    });
    const res = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "This draft has dates or terms that differ from the package. Send the IO by email, or clear those edits first.",
    });
    expect(removed).toEqual([]);
    expect(persistIoForDeal).not.toHaveBeenCalled();
    expect(createEnvelope).not.toHaveBeenCalled();
  });

  it("rolls a sent IO back after DocuSign fails and the retry creates the envelope", async () => {
    const removed: string[] = [];
    const orders: Array<Record<string, unknown>> = [];
    from.mockImplementation((name: string) => {
      if (name === "deals") return table(dealRow());
      if (name === "shows") {
        return table({
          id: "show-1",
          name: "Harbor",
          platform: "podcast",
          episode_cadence: "weekly",
          ownership_status: "verified",
        });
      }
      if (name === "show_ownership_proofs") return table({ user_id: "owner-1", status: "verified" });
      if (name === "profiles") return table({ full_name: "Brand", is_managed: false });
      if (name === "insertion_orders") return rowsOf(orders, removed);
      if (name === "io_line_items") return rowsOf([], removed);
      if (name === "payments") return rowsOf([{ id: "pay-other", io_line_item_id: "line-elsewhere" }], removed);
      return table(null);
    });
    persistIoForDeal.mockImplementation(async () => {
      orders.push({
        id: "io-deal",
        deal_id: DEAL,
        io_number: "IO-DEAL-1",
        sent_at: "2026-05-02T00:00:00.000Z",
        status: "sent",
        payment_terms: "Pay-as-delivers via Taylslate",
      });
      return { created: true };
    });
    createEnvelope.mockRejectedValueOnce(new Error("docusign down"));
    const failed = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
    expect(failed.status).toBe(502);
    expect(orders[0]).toMatchObject({ status: "draft", sent_at: null });
    expect(updateWave12Deal).not.toHaveBeenCalled();

    createEnvelope.mockResolvedValueOnce({ envelopeId: "env-retry" });
    const retried = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
    expect(retried.status).toBe(200);
    expect(await retried.json()).toMatchObject({ envelope_id: "env-retry" });
    expect(updateWave12Deal).toHaveBeenCalledWith(DEAL, expect.objectContaining({ docusign_envelope_id: "env-retry", status: "io_sent" }));
    expect(removed).not.toContain("pay-other");
  });

  it("returns 409 and does not persist when the draft has a verified line", async () => {
    const draft = { id: "io-draft", deal_id: DEAL, sent_at: null, status: "draft" };
    const lines = [{ id: "line-draft", io_id: "io-draft", verified: true }];
    from.mockImplementation((name: string) => {
      if (name === "deals") return table(dealRow());
      if (name === "shows") {
        return table({
          id: "show-1",
          name: "Harbor",
          platform: "podcast",
          ownership_status: "verified",
        });
      }
      if (name === "show_ownership_proofs") return table({ user_id: "owner-1", status: "verified" });
      if (name === "profiles") return table({ full_name: "Brand", is_managed: false });
      if (name === "insertion_orders") return rowsOf([draft], []);
      if (name === "io_line_items") return rowsOf(lines, []);
      if (name === "payments") return rowsOf([], []);
      return table(null);
    });
    const res = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ error: "A draft IO for this deal cannot be replaced." });
    expect(persistIoForDeal).not.toHaveBeenCalled();
  });

  it("refreshes a signing url when the envelope already exists", async () => {
    from.mockImplementation((name: string) => {
      if (name === "deals") return table(dealRow({ docusign_envelope_id: "env-old", status: "io_sent" }));
      if (name === "shows") {
        return table({ id: "show-1", name: "Harbor", ownership_status: "verified", platform: "podcast" });
      }
      if (name === "show_ownership_proofs") return table({ user_id: "owner-1", status: "verified" });
      if (name === "profiles") return table({ is_managed: false, full_name: "Brand" });
      return table([]);
    });
    const res = await POST(post() as never, { params: Promise.resolve({ id: DEAL }) });
    expect(res.status).toBe(200);
    expect(createEnvelope).not.toHaveBeenCalled();
    expect(getBrandSigningUrl).toHaveBeenCalledWith(expect.objectContaining({ envelopeId: "env-old" }));
  });
});
