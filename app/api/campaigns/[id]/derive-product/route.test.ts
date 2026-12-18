import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const {
  mockGetAuthenticatedUser,
  mockGetCampaignById,
  mockLogEvent,
  mockCallLLM,
  mockLookup,
} = vi.hoisted(() => ({
  mockGetAuthenticatedUser: vi.fn(),
  mockGetCampaignById: vi.fn(),
  mockLogEvent: vi.fn(),
  mockCallLLM: vi.fn(),
  mockLookup: vi.fn(),
}));

// The SSRF guard DNS-resolves every fetched hostname; resolve to a public
// address by default so tests never touch the network.
vi.mock("node:dns/promises", () => ({ lookup: mockLookup }));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: mockGetAuthenticatedUser,
  getCampaignById: mockGetCampaignById,
}));

vi.mock("@/lib/data/events", () => ({
  logEvent: mockLogEvent,
}));

vi.mock("@/lib/llm/client", () => ({
  callLLMWithFallback: mockCallLLM,
  createLLMClient: vi.fn(() => ({})),
  loadPrompt: vi.fn(() => "system prompt"),
}));

import { POST } from "./route";

const USER = { id: "user_1", email: "brand@example.com" };
const CAMPAIGN = { id: "camp_1", user_id: "user_1" };

// Deterministic LLM response fixtures (spec: no real API calls in CI).
const ECOMMERCE_DERIVATION = {
  brand_name: "SaunaBox",
  category: "premium wellness",
  product_description:
    "Portable infrared sauna kits for at-home recovery. Sold D2C from $399 to $2,799.",
  aov_bucket: "high",
  aov_reasoning: "Kits listed at $399-$2,799; flagship bundle is $1,299.",
  key_attributes: ["mobile use case", "premium price point", "recovery positioning"],
};

const RICH_PAGE = `<html><body><h1>SaunaBox</h1><p>${"Portable infrared sauna for home recovery, sold direct, with a listed price of $399. ".repeat(8)}</p></body></html>`;

function llmMessage(text: string, stopReason = "end_turn") {
  return { text, stopReason, finishReason: "stop", usage: null, content: [{ type: "text", text }], toolCalls: [] };
}

function jsonReq(body: unknown): Request {
  return new Request("http://x/api/campaigns/camp_1/derive-product", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function call(body: unknown, id = "camp_1") {
  return POST(jsonReq(body) as never, { params: Promise.resolve({ id }) });
}

function stubFetch(impl: () => Promise<unknown>) {
  vi.stubGlobal("fetch", vi.fn(impl));
}

function htmlResponse(html: string, ok = true, status = 200) {
  return { ok, status, text: async () => html };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("XAI_API_KEY", "test-key");
  mockGetAuthenticatedUser.mockResolvedValue(USER);
  mockGetCampaignById.mockResolvedValue(CAMPAIGN);
  mockLogEvent.mockResolvedValue(null);
  mockLookup.mockResolvedValue([{ address: "93.184.216.34", family: 4 }]);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("POST /api/campaigns/[id]/derive-product", () => {
  it("derives all fields from a clean e-commerce homepage", async () => {
    stubFetch(async () =>
      htmlResponse(RICH_PAGE)
    );
    mockCallLLM.mockResolvedValue(llmMessage(JSON.stringify(ECOMMERCE_DERIVATION)));

    const res = await call({ url: "https://saunabox.com" });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual(ECOMMERCE_DERIVATION);
    expect(mockLogEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "brief.url_derived",
        entityType: "campaign",
        entityId: "camp_1",
        actorId: USER.id,
      })
    );
    // Page text (HTML-stripped) reaches the LLM
    expect(mockCallLLM.mock.calls[0][0].userContent).toContain("SaunaBox");
    expect(mockCallLLM.mock.calls[0][0].userContent).not.toContain("<h1>");
  });

  it("asks the brand to enter details when the page is too thin to read", async () => {
    stubFetch(async () =>
      htmlResponse("<html><body>PipelineIQ — talk to sales. Enable JavaScript.</body></html>")
    );

    const body = await (await call({ url: "https://pipelineiq.com" })).json();

    expect(body).toEqual({
      error: "page_unreadable",
      message: "Couldn't read enough of this page. Enter the product details instead.",
      fallback_required: true,
    });
    expect(mockCallLLM).not.toHaveBeenCalled();
  });

  it("returns null instead of mid when the model does not name a price bucket", async () => {
    stubFetch(async () => htmlResponse(RICH_PAGE));
    mockCallLLM.mockResolvedValue(
      llmMessage(JSON.stringify({ ...ECOMMERCE_DERIVATION, aov_bucket: "unknown" }))
    );

    const body = await (await call({ url: "https://saunabox.com" })).json();
    expect(body.aov_bucket).toBeNull();
  });

  it("returns url_unreachable on a 404", async () => {
    stubFetch(async () => htmlResponse("Not found", false, 404));

    const res = await call({ url: "https://saunabox.com/missing" });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ error: "url_unreachable", fallback_required: true });
    expect(mockCallLLM).not.toHaveBeenCalled();
    expect(mockLogEvent).toHaveBeenCalledWith(
      expect.objectContaining({ eventType: "brief.url_derivation_failed" })
    );
  });

  it("returns url_unreachable on a fetch timeout", async () => {
    stubFetch(async () => {
      throw new DOMException("The operation timed out.", "TimeoutError");
    });

    const body = await (await call({ url: "https://slow.example.com" })).json();
    expect(body).toEqual({ error: "url_unreachable", fallback_required: true });
  });

  it("rejects non-http(s) URLs as unreachable without fetching", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const body = await (await call({ url: "file:///etc/passwd" })).json();
    expect(body).toEqual({ error: "url_unreachable", fallback_required: true });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects literal private-IP URLs without fetching (SSRF guard)", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    for (const url of [
      "http://10.0.0.5/",
      "http://172.16.0.1/",
      "http://192.168.1.1/",
      "http://127.0.0.1:3000/",
      "http://169.254.169.254/latest/meta-data",
    ]) {
      const body = await (await call({ url })).json();
      expect(body).toEqual({ error: "url_unreachable", fallback_required: true });
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("blocks a redirect to a private address (SSRF guard on the target)", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: false,
      status: 302,
      headers: new Headers({ location: "http://169.254.169.254/latest/meta-data" }),
    }));
    vi.stubGlobal("fetch", fetchSpy);

    const body = await (await call({ url: "https://saunabox.com" })).json();
    expect(body).toEqual({ error: "url_unreachable", fallback_required: true });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(mockCallLLM).not.toHaveBeenCalled();
  });

  it("follows a redirect to a public address and derives normally", async () => {
    const fetchSpy = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 301,
        headers: new Headers({ location: "https://saunabox.com/home" }),
      })
      .mockResolvedValueOnce(
        htmlResponse(RICH_PAGE)
      );
    vi.stubGlobal("fetch", fetchSpy);
    mockCallLLM.mockResolvedValue(llmMessage(JSON.stringify(ECOMMERCE_DERIVATION)));

    const body = await (await call({ url: "https://saunabox.com" })).json();
    expect(body).toEqual(ECOMMERCE_DERIVATION);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
    expect(fetchSpy.mock.calls[1][0]).toBe("https://saunabox.com/home");
  });

  it("blocks hostnames that resolve to a private address", async () => {
    mockLookup.mockResolvedValue([{ address: "10.0.0.8", family: 4 }]);
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);

    const body = await (await call({ url: "https://internal.corp.example" })).json();
    expect(body).toEqual({ error: "url_unreachable", fallback_required: true });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("gives up after the redirect cap", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: false,
      status: 302,
      headers: new Headers({ location: "https://saunabox.com/loop" }),
    }));
    vi.stubGlobal("fetch", fetchSpy);

    const body = await (await call({ url: "https://saunabox.com" })).json();
    expect(body).toEqual({ error: "url_unreachable", fallback_required: true });
    expect(fetchSpy).toHaveBeenCalledTimes(6); // initial + 5 redirects
  });

  it("returns derivation_failed when the LLM emits malformed JSON", async () => {
    stubFetch(async () => htmlResponse(RICH_PAGE));
    mockCallLLM.mockResolvedValue(llmMessage("Sure! Here's the derivation: {brand"));

    const res = await call({ url: "https://saunabox.com" });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({ error: "derivation_failed" });
    expect(mockLogEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "brief.url_derivation_failed",
        payload: { reason: "malformed_json" },
      })
    );
  });

  it("returns derivation_failed when the LLM still refuses after fallback", async () => {
    stubFetch(async () => htmlResponse(RICH_PAGE));
    mockCallLLM.mockResolvedValue(llmMessage("", "refusal"));

    const body = await (await call({ url: "https://saunabox.com" })).json();
    expect(body).toEqual({ error: "derivation_failed" });
  });

  it("parses fenced JSON and normalizes medium → mid", async () => {
    stubFetch(async () => htmlResponse(RICH_PAGE));
    mockCallLLM.mockResolvedValue(
      llmMessage(
        "```json\n" +
          JSON.stringify({ ...ECOMMERCE_DERIVATION, aov_bucket: "medium" }) +
          "\n```"
      )
    );

    const body = await (await call({ url: "https://acme.com" })).json();
    expect(body.aov_bucket).toBe("mid");
    expect(body.brand_name).toBe("SaunaBox");
  });

  it("fills missing optional fields with defaults when required fields are present", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    stubFetch(async () => htmlResponse(RICH_PAGE));
    mockCallLLM.mockResolvedValue(
      llmMessage(
        JSON.stringify({
          brand_name: "Acme",
          category: "tools",
          product_description: "Industrial widgets.",
          aov_bucket: "low",
        })
      )
    );

    const body = await (await call({ url: "https://acme.com" })).json();

    expect(body.brand_name).toBe("Acme");
    expect(body.aov_reasoning).toBe("");
    expect(body.key_attributes).toEqual([]);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("missing field"),
    );
    warnSpy.mockRestore();
  });

  it("fails derivation when a required field is missing or empty", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    stubFetch(async () => htmlResponse(RICH_PAGE));

    const cases = [
      { ...ECOMMERCE_DERIVATION, brand_name: "" },
      { ...ECOMMERCE_DERIVATION, product_description: "   " },
      { brand_name: "Acme", aov_bucket: "low" }, // category + description missing
    ];
    for (const payload of cases) {
      mockCallLLM.mockResolvedValue(llmMessage(JSON.stringify(payload)));
      const res = await call({ url: "https://acme.com" });
      expect(await res.json()).toEqual({ error: "derivation_failed" });
    }
    expect(mockLogEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: "brief.url_derivation_failed",
        payload: { reason: "empty_required_fields" },
      })
    );
    warnSpy.mockRestore();
  });

  it("derives from a pasted paragraph without fetching", async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    mockCallLLM.mockResolvedValue(llmMessage(JSON.stringify(ECOMMERCE_DERIVATION)));

    const body = await (
      await call({ paragraph: "SaunaBox sells portable infrared saunas from $399." })
    ).json();

    expect(body).toEqual(ECOMMERCE_DERIVATION);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(mockCallLLM.mock.calls[0][0].userContent).toContain("SaunaBox");
  });

  it("returns 400 when neither url nor paragraph is provided", async () => {
    const res = await call({});
    expect(res.status).toBe(400);
  });

  it("returns 401 when unauthenticated", async () => {
    mockGetAuthenticatedUser.mockResolvedValue(null);
    const res = await call({ url: "https://saunabox.com" });
    expect(res.status).toBe(401);
  });

  it("returns 404 when the campaign belongs to another user", async () => {
    mockGetCampaignById.mockResolvedValue({ id: "camp_1", user_id: "someone_else" });
    const res = await call({ url: "https://saunabox.com" });
    expect(res.status).toBe(404);
  });
});
