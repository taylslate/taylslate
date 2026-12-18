import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { IO_EXTRACTION_SYSTEM_PROMPT, IO_EXTRACTION_USER_PROMPT } from "@/lib/prompts/io-extraction";

const { mockCreate, getAuthenticatedUser, getUserProfile } = vi.hoisted(() => ({
  mockCreate: vi.fn(),
  getAuthenticatedUser: vi.fn(),
  getUserProfile: vi.fn(),
}));

vi.mock("@/lib/data/queries", () => ({
  getAuthenticatedUser: (...args: unknown[]) => getAuthenticatedUser(...args),
  getUserProfile: (...args: unknown[]) => getUserProfile(...args),
}));

vi.mock("@/lib/security/rate-limit", () => ({
  enforceUpload: vi.fn(async () => null),
}));

vi.mock("@/lib/llm/client", async () => {
  const actual = await vi.importActual<typeof import("@/lib/llm/client")>("@/lib/llm/client");
  return {
    ...actual,
    callLLMWithFallback: (...args: unknown[]) => mockCreate(...args),
  };
});

import { POST } from "./route";

const FIXTURE = path.join(process.cwd(), "lib/imports/fixtures");
const USER_ID = "11111111-1111-4111-8111-111111111111";

const COLUMN_MAP = {
  show_name: "Podcast Title",
  flight_start: "Flight Start",
  flight_end: "Flight End",
  placement: "Read",
  price_type: "Pricing",
  rate: "CPM",
  episodes: "Spots",
  spend: "Total Spend",
  conversions: "Orders",
  downloads: "Audience",
};

const IO = {
  advertiser_name: "SaunaBox",
  publisher_name: "Acquired Media",
  publisher_contact_name: "Ben",
  publisher_contact_email: "ben@acquired.fm",
  line_items: [
    {
      show_name: "Acquired",
      post_date: "2026-02-01",
      guaranteed_downloads: 10000,
      gross_rate: 250,
      gross_cpm: 25,
      net_due: 250,
      price_type: "cpm",
      placement: "mid-roll",
    },
  ],
};

function textMessage(text: string) {
  return {
    text,
    stopReason: "end_turn",
    finishReason: "stop",
    usage: null,
    content: [{ type: "text", text }],
    toolCalls: [],
  };
}

function upload(name: string, type: string, bytes: Uint8Array, mode?: string, url?: string) {
  const copy = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(copy).set(bytes);
  const form = new FormData();
  form.append("file", new File([copy], name, { type }));
  if (mode) form.append("mode", mode);
  return new Request(url ?? "http://localhost/api/deals/import", {
    method: "POST",
    body: form,
  });
}

afterEach(() => {
  vi.unstubAllEnvs();
});

beforeEach(() => {
  mockCreate.mockReset();
  getAuthenticatedUser.mockReset();
  getUserProfile.mockReset();
  getAuthenticatedUser.mockResolvedValue({ id: USER_ID, email: "brand@taylslate.com" });
  getUserProfile.mockResolvedValue({ id: USER_ID, role: "brand", email: "brand@taylslate.com" });
  vi.stubEnv("XAI_API_KEY", "test-key");
  vi.stubEnv("LLM_MODEL", "grok-test-model");
  mockCreate.mockImplementation(async (input: { system?: string; userContent?: string }) => {
    const system = input.system ?? "";
    if (system === IO_EXTRACTION_SYSTEM_PROMPT) return textMessage(JSON.stringify(IO));
    return textMessage(JSON.stringify(COLUMN_MAP));
  });
});

describe("POST /api/deals/import existing paths", () => {
  it("keeps the IO PDF model and response shape", async () => {
    const bytes = new Uint8Array(readFileSync(path.join(FIXTURE, "io-readable.pdf")));
    const res = await POST(upload("io.pdf", "application/pdf", bytes) as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source).toBe("pdf");
    expect(body.io.advertiser_name).toBe("SaunaBox");
    expect(body.io.line_items[0].show_name).toBe("Acquired");
    expect(body.validation.valid).toBe(true);
    expect(body.drafts).toBeUndefined();

    expect(mockCreate).toHaveBeenCalledTimes(1);
    const payload = mockCreate.mock.calls[0][0] as {
      system: string;
      userContent: string;
      maxTokens: number;
      model?: string;
    };
    expect(payload.model).toBeUndefined();
    expect(payload.maxTokens).toBe(4096);
    expect(payload.system).toBe(IO_EXTRACTION_SYSTEM_PROMPT);
    expect(payload.userContent).toContain(IO_EXTRACTION_USER_PROMPT);
    expect(payload.userContent).toContain("Advertiser: SaunaBox");
    expect(JSON.stringify(payload)).not.toContain("base64");
    expect(getAuthenticatedUser).toHaveBeenCalled();
    expect(body.provenance.defaulted).toEqual(expect.arrayContaining(["payment_terms"]));
  });

  it("requires a signed-in user before reading an IO PDF", async () => {
    getAuthenticatedUser.mockResolvedValueOnce(null);
    const bytes = new Uint8Array(readFileSync(path.join(FIXTURE, "past-campaign.pdf")));
    const res = await POST(upload("io.pdf", "application/pdf", bytes) as never);
    expect(res.status).toBe(401);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("keeps manual JSON entry off the model", async () => {
    const res = await POST(
      new Request("http://localhost/api/deals/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...IO, mode: "past_campaign" }),
      }) as never
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source).toBe("manual");
    expect(body.io.advertiser_name).toBe("SaunaBox");
    expect(body.drafts).toBeUndefined();
    expect(mockCreate).not.toHaveBeenCalled();
    expect(getAuthenticatedUser).toHaveBeenCalled();
  });

  it("returns a generic error when PDF extraction throws", async () => {
    const leak = 'duplicate key value violates unique constraint "insertion_orders_pkey"';
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreate.mockRejectedValueOnce(new Error(leak));
    const bytes = new Uint8Array(readFileSync(path.join(FIXTURE, "io-readable.pdf")));

    try {
      const res = await POST(upload("io.pdf", "application/pdf", bytes) as never);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Extraction failed" });
      expect(JSON.stringify(body)).not.toContain(leak);
      expect(JSON.stringify(body)).not.toContain("insertion_orders_pkey");
      expect(errorSpy).toHaveBeenCalledWith("[deals/import]", leak);
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("does not copy a non-Error PDF extraction failure into the response", async () => {
    const leak = 'relation "insertion_orders" does not exist';
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreate.mockRejectedValueOnce({ message: leak, code: "42P01" });
    const bytes = new Uint8Array(readFileSync(path.join(FIXTURE, "io-readable.pdf")));

    try {
      const res = await POST(upload("io.pdf", "application/pdf", bytes) as never);
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Extraction failed" });
      expect(JSON.stringify(body)).not.toContain(leak);
      expect(JSON.stringify(body)).not.toContain("42P01");
      expect(errorSpy).toHaveBeenCalledWith("[deals/import]", "Unknown error");
    } finally {
      errorSpy.mockRestore();
    }
  });

  it("still rejects a non-pdf upload and an unknown content type", async () => {
    const csv = new Uint8Array(readFileSync(path.join(FIXTURE, "past-campaign.csv")));
    const rejected = await POST(upload("history.csv", "text/csv", csv) as never);
    expect(rejected.status).toBe(400);
    expect((await rejected.json()).error).toMatch(/Only PDF/);

    const plain = await POST(
      new Request("http://localhost/api/deals/import", {
        method: "POST",
        headers: { "Content-Type": "text/plain" },
        body: "hello",
      }) as never
    );
    expect(plain.status).toBe(415);
    expect(mockCreate).not.toHaveBeenCalled();
    expect(getAuthenticatedUser).toHaveBeenCalled();
  });
});

describe("POST /api/deals/import mode=past_campaign", () => {
  it("returns csv drafts and maps columns with the shared LLM client", async () => {
    const csv = new Uint8Array(readFileSync(path.join(FIXTURE, "past-campaign.csv")));
    const res = await POST(upload("past-campaign.csv", "text/csv", csv, "past_campaign") as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source).toBe("past_campaign");
    expect(body.source_kind).toBe("csv");
    expect(body.io).toBeUndefined();
    expect(body.drafts[0].show_name).toBe("Acquired");
    expect(body.drafts[0].raw["Total Spend"]).toBe("$2,250");
    expect(body.drafts[1].show_name).toBe("Odd Lots, Bloomberg");

    const payload = mockCreate.mock.calls[0][0] as {
      model?: string;
      userContent: string;
      maxRetries?: number;
    };
    expect(payload.model).toBeUndefined();
    expect(typeof payload.userContent).toBe("string");
    expect(payload.maxRetries).toBe(0);
  });

  it("accepts mode from the query string", async () => {
    const csv = new Uint8Array(readFileSync(path.join(FIXTURE, "past-campaign.csv")));
    const res = await POST(
      upload(
        "past-campaign.csv",
        "text/csv",
        csv,
        undefined,
        "http://localhost/api/deals/import?mode=past_campaign"
      ) as never
    );
    expect(res.status).toBe(200);
    expect((await res.json()).source).toBe("past_campaign");
  });

  it("returns pdf drafts with the existing IO model", async () => {
    const bytes = new Uint8Array(readFileSync(path.join(FIXTURE, "io-readable.pdf")));
    const res = await POST(upload("io-readable.pdf", "application/pdf", bytes, "past_campaign") as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source).toBe("past_campaign");
    expect(body.source_kind).toBe("pdf");
    expect(body.io).toBeUndefined();
    expect(body.drafts[0]).toMatchObject({
      show_name: "Acquired",
      price_type: "cpm",
      rate: 25,
      episodes: 1,
      spend: 250,
      matched_show_id: null,
    });
    const payload = mockCreate.mock.calls[0][0] as { system: string; userContent: string; model?: string };
    expect(payload.model).toBeUndefined();
    expect(payload.system).toBe(IO_EXTRACTION_SYSTEM_PROMPT);
    expect(payload.userContent).toContain("Advertiser: SaunaBox");
    expect(payload.userContent).toContain(IO_EXTRACTION_USER_PROMPT);
  });

  it("requires a signed-in brand or agency", async () => {
    const csv = new Uint8Array(readFileSync(path.join(FIXTURE, "past-campaign.csv")));

    getAuthenticatedUser.mockResolvedValue(null);
    const signedOut = await POST(upload("past-campaign.csv", "text/csv", csv, "past_campaign") as never);
    expect(signedOut.status).toBe(401);
    expect(mockCreate).not.toHaveBeenCalled();

    getAuthenticatedUser.mockResolvedValue({ id: USER_ID, email: "show@taylslate.com" });
    getUserProfile.mockResolvedValue({ id: USER_ID, role: "show" });
    const show = await POST(upload("past-campaign.csv", "text/csv", csv, "past_campaign") as never);
    expect(show.status).toBe(403);

    getUserProfile.mockResolvedValue({ id: USER_ID, role: "agent" });
    const agent = await POST(upload("past-campaign.csv", "text/csv", csv, "past_campaign") as never);
    expect(agent.status).toBe(403);

    getUserProfile.mockResolvedValue(null);
    const missing = await POST(upload("past-campaign.csv", "text/csv", csv, "past_campaign") as never);
    expect(missing.status).toBe(403);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("allows an agency account to parse", async () => {
    getUserProfile.mockResolvedValue({ id: USER_ID, role: "agency", email: "agency@taylslate.com" });
    const csv = new Uint8Array(readFileSync(path.join(FIXTURE, "past-campaign.csv")));
    const res = await POST(upload("past-campaign.csv", "text/csv", csv, "past_campaign") as never);
    expect(res.status).toBe(200);
    expect((await res.json()).drafts[0].show_name).toBe("Acquired");
  });

  it("rejects an oversized file, a mime mismatch, and too many rows", async () => {
    const oversized = await POST(
      upload("big.csv", "text/csv", new Uint8Array(10 * 1024 * 1024 + 1), "past_campaign") as never
    );
    expect(oversized.status).toBe(400);
    expect((await oversized.json()).error).toMatch(/10MB/);

    const mismatch = await POST(
      upload("history.csv", "application/pdf", new Uint8Array([1, 2, 3]), "past_campaign") as never
    );
    expect(mismatch.status).toBe(400);
    expect((await mismatch.json()).error).toMatch(/does not match/);

    const lines = ["Show", ...Array.from({ length: 2001 }, (_, i) => `Show ${i}`)];
    const tooMany = await POST(
      upload("many.csv", "text/csv", new TextEncoder().encode(lines.join("\n")), "past_campaign") as never
    );
    expect(tooMany.status).toBe(400);
    expect((await tooMany.json()).error).toMatch(/2,000/);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("reports a missing API key for pdf extraction", async () => {
    vi.stubEnv("XAI_API_KEY", "");
    const bytes = new Uint8Array(readFileSync(path.join(FIXTURE, "past-campaign.pdf")));
    const res = await POST(upload("past-campaign.pdf", "application/pdf", bytes, "past_campaign") as never);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe("NO_API_KEY");
    expect(body.error).toContain("XAI_API_KEY");
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("rejects a near-empty PDF before calling the model", async () => {
    const bytes = new Uint8Array(readFileSync(path.join(FIXTURE, "past-campaign.pdf")));
    const direct = await POST(upload("past-campaign.pdf", "application/pdf", bytes) as never);
    expect(direct.status).toBe(422);
    const directBody = await direct.json();
    expect(directBody.error).toMatch(/enough readable text/i);
    expect(directBody.error).toMatch(/manual/i);
    expect(mockCreate).not.toHaveBeenCalled();

    const past = await POST(
      upload("past-campaign.pdf", "application/pdf", bytes, "past_campaign") as never
    );
    expect(past.status).toBe(422);
    expect((await past.json()).error).toMatch(/enough readable text/i);
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("strips a markdown fence before parsing the extraction JSON", async () => {
    mockCreate.mockResolvedValueOnce(
      textMessage("```json\n" + JSON.stringify(IO) + "\n```")
    );
    const bytes = new Uint8Array(readFileSync(path.join(FIXTURE, "io-readable.pdf")));
    const res = await POST(upload("io.pdf", "application/pdf", bytes) as never);
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.source).toBe("pdf");
    expect(body.io.advertiser_name).toBe("SaunaBox");
    expect(body.io.line_items[0].show_name).toBe("Acquired");
  });

  it("tells the model to ground every field and map placement shorthand", () => {
    expect(IO_EXTRACTION_SYSTEM_PROMPT).toMatch(/Never invent/);
    expect(IO_EXTRACTION_SYSTEM_PROMPT).toContain('"line_items": []');
    expect(IO_EXTRACTION_SYSTEM_PROMPT).toContain(":60 Pre/Mid");
    expect(IO_EXTRACTION_SYSTEM_PROMPT).toContain(":60 + :15 Cut");
    expect(IO_EXTRACTION_SYSTEM_PROMPT).toContain('"mid-roll"');
  });

  it("returns 422 when the PDF has no extractable text", async () => {
    const bytes = new Uint8Array(readFileSync(path.join(FIXTURE, "empty-scan.pdf")));
    const direct = await POST(upload("scan.pdf", "application/pdf", bytes) as never);
    expect(direct.status).toBe(422);
    const directBody = await direct.json();
    expect(directBody.error).toMatch(/manual/i);
    expect(mockCreate).not.toHaveBeenCalled();

    const past = await POST(upload("scan.pdf", "application/pdf", bytes, "past_campaign") as never);
    expect(past.status).toBe(422);
    expect((await past.json()).error).toMatch(/manual/i);
  });

  it("returns 503 NO_API_KEY for a direct IO upload when XAI_API_KEY is blank", async () => {
    vi.stubEnv("XAI_API_KEY", "   ");
    const bytes = new Uint8Array(readFileSync(path.join(FIXTURE, "past-campaign.pdf")));
    const res = await POST(upload("io.pdf", "application/pdf", bytes) as never);
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.code).toBe("NO_API_KEY");
    expect(body.error).toContain("XAI_API_KEY");
    expect(mockCreate).not.toHaveBeenCalled();
  });

  it("returns a generic error when past-campaign extraction throws", async () => {
    const leak = 'relation "past_campaign_records" does not exist';
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockCreate.mockRejectedValueOnce(new Error(leak));
    const bytes = new Uint8Array(readFileSync(path.join(FIXTURE, "io-readable.pdf")));

    try {
      const res = await POST(
        upload("io-readable.pdf", "application/pdf", bytes, "past_campaign") as never
      );
      expect(res.status).toBe(500);
      const body = await res.json();
      expect(body).toEqual({ error: "Extraction failed" });
      expect(JSON.stringify(body)).not.toContain(leak);
      expect(JSON.stringify(body)).not.toContain("past_campaign_records");
      expect(errorSpy).toHaveBeenCalledWith("[deals/import]", leak);
    } finally {
      errorSpy.mockRestore();
    }
  });
});
