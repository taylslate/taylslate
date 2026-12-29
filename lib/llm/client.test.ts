import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  callLLMWithFallback,
  completeChat,
  FALLBACK_MODEL,
  getLLMModel,
  loadPrompt,
  MissingXAIKeyError,
  normalizeChatResponse,
  XAI_CHAT_COMPLETIONS_URL,
} from "./client";

const KEY = "xai-test-secret-value";

function chatResponse(overrides: Record<string, unknown> = {}) {
  return {
    choices: [
      {
        finish_reason: "stop",
        message: { role: "assistant", content: "{}" },
      },
    ],
    usage: { prompt_tokens: 11, completion_tokens: 7 },
    ...overrides,
  };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

describe("getLLMModel", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("defaults to grok-4.7", () => {
    vi.stubEnv("LLM_MODEL", "");
    expect(getLLMModel()).toBe("grok-4.7");
    expect(FALLBACK_MODEL).toBe("grok-4.7");
  });

  it("uses LLM_MODEL when set", () => {
    vi.stubEnv("LLM_MODEL", "grok-test");
    expect(getLLMModel()).toBe("grok-test");
  });

  it("treats a blank model as unset", () => {
    vi.stubEnv("LLM_MODEL", "   ");
    expect(getLLMModel()).toBe(FALLBACK_MODEL);
  });
});

describe("normalizeChatResponse", () => {
  it("maps stop, length, tool calls, and a refusal field", () => {
    expect(normalizeChatResponse(chatResponse()).stopReason).toBe("end_turn");
    expect(normalizeChatResponse(chatResponse()).text).toBe("{}");
    expect(normalizeChatResponse(chatResponse()).usage).toEqual({ inputTokens: 11, outputTokens: 7 });

    const length = normalizeChatResponse(
      chatResponse({
        choices: [{ finish_reason: "length", message: { content: "{" } }],
      })
    );
    expect(length.stopReason).toBe("max_tokens");
    expect(length.finishReason).toBe("length");

    const tools = normalizeChatResponse(
      chatResponse({
        choices: [
          {
            finish_reason: "tool_calls",
            message: {
              content: null,
              tool_calls: [
                {
                  id: "call_1",
                  type: "function",
                  function: { name: "get_show", arguments: "{\"id\":\"show-1\"}" },
                },
              ],
            },
          },
        ],
      })
    );
    expect(tools.stopReason).toBe("tool_use");
    expect(tools.toolCalls).toEqual([{ id: "call_1", name: "get_show", input: { id: "show-1" } }]);

    const refused = normalizeChatResponse(
      chatResponse({
        choices: [{ finish_reason: "stop", message: { content: "", refusal: "no" } }],
      })
    );
    expect(refused.stopReason).toBe("refusal");
  });
});

describe("callLLMWithFallback", () => {
  const fetchImpl = vi.fn();
  const sleep = vi.fn(async () => {});
  const input = { system: "sys", userContent: "page text", maxTokens: 1024 };

  beforeEach(() => {
    fetchImpl.mockReset();
    sleep.mockClear();
    vi.stubEnv("XAI_API_KEY", KEY);
    vi.stubEnv("LLM_MODEL", "");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("fails before any request when XAI_API_KEY is unset or blank", async () => {
    vi.stubEnv("XAI_API_KEY", "");
    await expect(callLLMWithFallback(input, { fetchImpl })).rejects.toBeInstanceOf(MissingXAIKeyError);
    vi.stubEnv("XAI_API_KEY", "   ");
    await expect(callLLMWithFallback(input, { fetchImpl })).rejects.toThrow("XAI_API_KEY is not set");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("posts one chat completion and does not echo the key", async () => {
    fetchImpl.mockResolvedValue(jsonResponse(chatResponse()));
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const result = await callLLMWithFallback(input, { fetchImpl, sleep });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(XAI_CHAT_COMPLETIONS_URL);
    expect((init.headers as { Authorization: string }).Authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(String(init.body));
    expect(body.model).toBe(FALLBACK_MODEL);
    expect(body.max_tokens).toBe(1024);
    expect(body.reasoning_effort).toBeUndefined();
    expect(body.messages).toEqual([
      { role: "system", content: "sys" },
      { role: "user", content: "page text" },
    ]);
    expect(JSON.stringify(body)).not.toContain(KEY);
    expect(timeout).toHaveBeenCalledWith(600_000);
    expect(result.stopReason).toBe("end_turn");
    expect(result.text).toBe("{}");
    expect(result.usage).toEqual({ inputTokens: 11, outputTokens: 7 });
  });

  it("applies timeoutMs to both the refusal call and the fallback call", async () => {
    vi.stubEnv("LLM_MODEL", "grok-other");
    fetchImpl
      .mockResolvedValueOnce(
        jsonResponse(chatResponse({ choices: [{ finish_reason: "content_filter", message: { content: "" } }] }))
      )
      .mockResolvedValueOnce(jsonResponse(chatResponse()));
    const timeout = vi.spyOn(AbortSignal, "timeout");

    const result = await callLLMWithFallback(
      { ...input, timeoutMs: 60_000, maxRetries: 0 },
      { fetchImpl, sleep }
    );

    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(timeout).toHaveBeenNthCalledWith(1, 60_000);
    expect(timeout).toHaveBeenNthCalledWith(2, 60_000);
    const models = fetchImpl.mock.calls.map((call) => JSON.parse(String((call[1] as RequestInit).body)).model);
    expect(models).toEqual(["grok-other", FALLBACK_MODEL]);
    expect(result.stopReason).toBe("end_turn");
  });

  it("does not retry a refusal when the configured model is already the fallback", async () => {
    fetchImpl.mockResolvedValue(
      jsonResponse(chatResponse({ choices: [{ finish_reason: "content_filter", message: { content: "" } }] }))
    );
    const result = await callLLMWithFallback(input, { fetchImpl, sleep });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(result.stopReason).toBe("refusal");
  });

  it("returns the fallback refusal when both models refuse", async () => {
    vi.stubEnv("LLM_MODEL", "grok-other");
    fetchImpl.mockImplementation(async () =>
      jsonResponse(chatResponse({ choices: [{ finish_reason: "refusal", message: { content: "" } }] }))
    );
    const result = await callLLMWithFallback(input, { fetchImpl, sleep });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(result.stopReason).toBe("refusal");
  });

  it("does not retry a non-retryable status and hides upstream secrets", async () => {
    fetchImpl.mockResolvedValue(
      new Response(`bearer ${KEY}`, { status: 401, headers: { "content-type": "text/plain" } })
    );
    await expect(
      callLLMWithFallback({ ...input, maxRetries: 2 }, { fetchImpl, sleep })
    ).rejects.toThrow(/^xAI request failed \(401\)$/);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("retries a 503 only up to maxRetries", async () => {
    fetchImpl.mockResolvedValue(new Response("nope", { status: 503 }));
    await expect(
      callLLMWithFallback({ ...input, maxRetries: 0 }, { fetchImpl, sleep })
    ).rejects.toThrow("xAI request failed (503)");
    expect(fetchImpl).toHaveBeenCalledTimes(1);

    fetchImpl.mockReset();
    fetchImpl
      .mockResolvedValueOnce(new Response("nope", { status: 503 }))
      .mockResolvedValueOnce(jsonResponse(chatResponse()));
    const result = await callLLMWithFallback(
      { ...input, maxRetries: 1, timeoutMs: 1000 },
      { fetchImpl, sleep }
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(result.text).toBe("{}");
  });

  it("sends reasoning_effort only when the caller asks for it", async () => {
    fetchImpl.mockResolvedValue(jsonResponse(chatResponse()));
    await callLLMWithFallback(
      { ...input, reasoningEffort: "low" },
      { fetchImpl, sleep }
    );
    const body = JSON.parse(String((fetchImpl.mock.calls[0][1] as RequestInit).body));
    expect(body.reasoning_effort).toBe("low");
    expect(body.model).toBe(FALLBACK_MODEL);
  });

  it("omits reasoning_effort for a non-reasoning model", async () => {
    fetchImpl.mockResolvedValue(jsonResponse(chatResponse()));
    await callLLMWithFallback(
      {
        ...input,
        model: "grok-4.20-0309-non-reasoning",
        reasoningEffort: "low",
      },
      { fetchImpl, sleep }
    );
    const body = JSON.parse(String((fetchImpl.mock.calls[0][1] as RequestInit).body));
    expect(body.model).toBe("grok-4.20-0309-non-reasoning");
    expect(body.reasoning_effort).toBeUndefined();
  });
});

describe("completeChat", () => {
  it("sends tool definitions and prior tool results", async () => {
    vi.stubEnv("XAI_API_KEY", KEY);
    const fetchImpl = vi.fn(async () => jsonResponse(chatResponse({ choices: [{ finish_reason: "stop", message: { content: "done" } }] })));
    await completeChat(
      {
        system: "sys",
        messages: [
          { role: "user", content: "look up" },
          {
            role: "assistant",
            content: "",
            toolCalls: [{ id: "call_1", name: "get_show", input: { id: "show-1" } }],
          },
          { role: "tool", toolCallId: "call_1", content: "{\"ok\":true}" },
        ],
        tools: [{ name: "get_show", description: "Read a show", parameters: { type: "object" } }],
        maxTokens: 200,
        timeoutMs: 25_000,
        maxRetries: 1,
      },
      { fetchImpl, sleep: async () => {} }
    );
    const call = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(call[1].body));
    expect(body.tools[0].function.name).toBe("get_show");
    expect(body.messages[2].role).toBe("assistant");
    expect(body.messages[2].tool_calls[0].id).toBe("call_1");
    expect(body.messages[3]).toEqual({ role: "tool", tool_call_id: "call_1", content: "{\"ok\":true}" });
    expect(JSON.stringify(body)).not.toContain(KEY);
    vi.unstubAllEnvs();
  });
});

describe("loadPrompt", () => {
  it("reads the derive-product prompt from lib/prompts", () => {
    const text = loadPrompt("derive-product.md");
    expect(text).toContain("aov_bucket");
    expect(text).toContain("JSON");
    expect(loadPrompt("derive-product.md")).toBe(text);
  });
});
