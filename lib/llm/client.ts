// Centralized LLM access. Every model call goes through this module so
// model selection, timeouts, and refusal handling live in one place.
//
// Transport: POST https://api.x.ai/v1/chat/completions with
// Authorization: Bearer ${XAI_API_KEY}. No provider SDK.
//
// Model selection: LLM_MODEL, defaulting to grok-4.7.
// Refusal handling: if the configured model finishes as a refusal, retry
// once with grok-4.7. Callers still check stopReason before reading text.
//
// timeoutMs and maxRetries apply to each attempt, including the refusal
// retry. maxRetries 0 means one HTTP attempt. Callers under a time-bounded
// lock (the Layer 4 interpret endpoint) set both so the worst case — two
// sequential calls — stays under LOCK_TTL_MS. See
// lib/data/interpretation-lock.ts.
//
// reasoningEffort is optional and per-call. When omitted, xAI uses the
// model's default (high on grok-4.7). Interpret passes "low" so that
// heavier prompt stays inside its 60s bound. Other callers are unchanged.

import fs from "fs";
import path from "path";

export const FALLBACK_MODEL = "grok-4.7";
export const XAI_CHAT_COMPLETIONS_URL = "https://api.x.ai/v1/chat/completions";

const DEFAULT_TIMEOUT_MS = 600_000;
const DEFAULT_MAX_RETRIES = 2;

const RETRYABLE_STATUS = new Set([408, 409, 429, 500, 502, 503, 504]);

export class MissingXAIKeyError extends Error {
  readonly code = "NO_API_KEY" as const;

  constructor() {
    super("XAI_API_KEY is not set");
    this.name = "MissingXAIKeyError";
  }
}

export function hasXAIKey(): boolean {
  return Boolean(process.env.XAI_API_KEY?.trim());
}

export function getLLMModel(): string {
  const configured = process.env.LLM_MODEL?.trim();
  return configured || FALLBACK_MODEL;
}

export interface LLMUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface LLMToolCall {
  id: string;
  name: string;
  input: unknown;
}

export type LLMContentBlock =
  | { type: "text"; text: string }
  | { type: "tool_use"; id: string; name: string; input: unknown };

export interface LLMResponse {
  text: string;
  stopReason: string | null;
  finishReason: string | null;
  usage: LLMUsage | null;
  content: LLMContentBlock[];
  toolCalls: LLMToolCall[];
}

export interface LLMToolDefinition {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface LLMChatMessage {
  role: "user" | "assistant" | "tool";
  content: string;
  toolCallId?: string;
  toolCalls?: LLMToolCall[];
}

/** xAI Chat Completions `reasoning_effort`. grok-4.7 defaults to `"high"`. */
export type LLMReasoningEffort = "low" | "medium" | "high" | "xhigh";

export interface CompleteChatInput {
  system: string;
  messages: LLMChatMessage[];
  tools?: LLMToolDefinition[];
  maxTokens: number;
  model?: string;
  timeoutMs?: number;
  maxRetries?: number;
  reasoningEffort?: LLMReasoningEffort;
}

export interface CallLLMInput {
  system: string;
  userContent: string;
  maxTokens: number;
  timeoutMs?: number;
  maxRetries?: number;
  model?: string;
  reasoningEffort?: LLMReasoningEffort;
}

export interface LLMTransport {
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

function readKey(): string {
  const key = process.env.XAI_API_KEY?.trim() ?? "";
  if (!key) throw new MissingXAIKeyError();
  return key;
}

function defaultSleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryDelayMs(attempt: number): number {
  return Math.min(200 * 2 ** attempt, 2_000);
}

function sanitize(text: string): string {
  return text
    .replace(/bearer\s+\S+/gi, "bearer [redacted]")
    .replace(/authorization\s*[:=]\s*\S+/gi, "authorization [redacted]")
    .replace(/\b(sk|xai|dg)-[a-z0-9_\-]{6,}\b/gi, "[redacted]")
    .slice(0, 240);
}

export function normalizeFinishReason(finishReason: string | null, refused: boolean): string | null {
  if (refused) return "refusal";
  if (!finishReason) return null;
  if (finishReason === "stop") return "end_turn";
  if (finishReason === "length") return "max_tokens";
  if (finishReason === "tool_calls" || finishReason === "function_call") return "tool_use";
  if (
    finishReason === "content_filter" ||
    finishReason === "refusal" ||
    finishReason === "model_refusal" ||
    finishReason === "safety"
  ) {
    return "refusal";
  }
  return finishReason;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function textFromContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part) => {
      const record = asRecord(part);
      if (!record) return "";
      return typeof record.text === "string" ? record.text : "";
    })
    .filter((part) => part.length > 0)
    .join("\n");
}

function parseToolInput(raw: unknown): unknown {
  if (typeof raw !== "string" || !raw.trim()) return {};
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return {};
  }
}

function usageOf(raw: unknown): LLMUsage | null {
  const usage = asRecord(raw);
  if (!usage) return null;
  const inputTokens = typeof usage.prompt_tokens === "number" ? usage.prompt_tokens : null;
  const outputTokens = typeof usage.completion_tokens === "number" ? usage.completion_tokens : null;
  if (inputTokens == null && outputTokens == null) return null;
  return {
    inputTokens: inputTokens ?? 0,
    outputTokens: outputTokens ?? 0,
  };
}

function toolCallsOf(message: Record<string, unknown>): LLMToolCall[] {
  if (!Array.isArray(message.tool_calls)) return [];
  const calls: LLMToolCall[] = [];
  for (const item of message.tool_calls) {
    const call = asRecord(item);
    if (!call) continue;
    const fn = asRecord(call.function);
    const name = typeof fn?.name === "string" ? fn.name : "";
    if (!name) continue;
    const id = typeof call.id === "string" && call.id ? call.id : `tool_${calls.length + 1}`;
    calls.push({ id, name, input: parseToolInput(fn?.arguments) });
  }
  return calls;
}

export function normalizeChatResponse(payload: unknown): LLMResponse {
  const root = asRecord(payload);
  const choice = asRecord(Array.isArray(root?.choices) ? root.choices[0] : null);
  const message = asRecord(choice?.message) ?? {};
  const finishReason = typeof choice?.finish_reason === "string" ? choice.finish_reason : null;
  const refusal = typeof message.refusal === "string" ? message.refusal.trim() : "";
  const text = textFromContent(message.content);
  const toolCalls = toolCallsOf(message);
  const stopReason = normalizeFinishReason(finishReason, refusal.length > 0);
  const content: LLMContentBlock[] = [];
  if (text) content.push({ type: "text", text });
  for (const call of toolCalls) {
    content.push({ type: "tool_use", id: call.id, name: call.name, input: call.input });
  }
  return {
    text,
    stopReason,
    finishReason,
    usage: usageOf(root?.usage),
    content,
    toolCalls,
  };
}

function wireMessages(system: string, messages: LLMChatMessage[]): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [{ role: "system", content: system }];
  for (const message of messages) {
    if (message.role === "tool") {
      out.push({
        role: "tool",
        tool_call_id: message.toolCallId ?? "",
        content: message.content,
      });
      continue;
    }
    if (message.role === "assistant" && message.toolCalls && message.toolCalls.length > 0) {
      out.push({
        role: "assistant",
        content: message.content || null,
        tool_calls: message.toolCalls.map((call) => ({
          id: call.id,
          type: "function",
          function: {
            name: call.name,
            arguments: JSON.stringify(call.input ?? {}),
          },
        })),
      });
      continue;
    }
    out.push({ role: message.role, content: message.content });
  }
  return out;
}

function wireTools(tools: LLMToolDefinition[] | undefined): Record<string, unknown>[] | undefined {
  if (!tools || tools.length === 0) return undefined;
  return tools.map((tool) => ({
    type: "function",
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  }));
}

function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUS.has(status);
}

function modelAcceptsReasoningEffort(model: string): boolean {
  return !model.toLowerCase().includes("non-reasoning");
}

function isRetryableError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err.name === "AbortError" || err.name === "TimeoutError") return true;
  return err instanceof TypeError;
}

async function requestChat(
  input: CompleteChatInput,
  model: string,
  transport: LLMTransport | undefined
): Promise<LLMResponse> {
  const apiKey = readKey();
  const fetchImpl = transport?.fetchImpl ?? fetch;
  const sleep = transport?.sleep ?? defaultSleep;
  const timeoutMs = input.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxRetries = input.maxRetries ?? DEFAULT_MAX_RETRIES;
  const tools = wireTools(input.tools);
  const body: Record<string, unknown> = {
    model,
    max_tokens: input.maxTokens,
    messages: wireMessages(input.system, input.messages),
  };
  if (tools) body.tools = tools;
  // Non-reasoning models reject reasoning_effort with 400. Leave the field
  // off unless the caller asked and the model can use it.
  if (input.reasoningEffort && modelAcceptsReasoningEffort(model)) {
    body.reasoning_effort = input.reasoningEffort;
  }

  let attempt = 0;
  while (true) {
    try {
      const response = await fetchImpl(XAI_CHAT_COMPLETIONS_URL, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) {
        await response.text().catch(() => "");
        if (!isRetryableStatus(response.status) || attempt >= maxRetries) {
          throw new Error(`xAI request failed (${response.status})`);
        }
      } else {
        let payload: unknown;
        try {
          payload = await response.json();
        } catch {
          throw new Error("xAI returned an unreadable response");
        }
        const error = asRecord(asRecord(payload)?.error);
        if (error) {
          const detail = sanitize(typeof error.message === "string" ? error.message : "xAI request failed");
          throw new Error(detail || "xAI request failed");
        }
        return normalizeChatResponse(payload);
      }
    } catch (err) {
      if (err instanceof MissingXAIKeyError) throw err;
      const retryable = isRetryableError(err) || (err instanceof Error && /^xAI request failed \(/.test(err.message) && isRetryableStatus(statusFromMessage(err.message)));
      if (!retryable || attempt >= maxRetries) {
        if (err instanceof Error) {
          throw new Error(sanitize(err.message) || "xAI request failed");
        }
        throw new Error("xAI request failed");
      }
    }
    await sleep(retryDelayMs(attempt));
    attempt += 1;
  }
}

function statusFromMessage(message: string): number {
  const match = message.match(/\((\d+)\)/);
  return match ? Number(match[1]) : 0;
}

export async function completeChat(
  input: CompleteChatInput,
  transport?: LLMTransport
): Promise<LLMResponse> {
  const model = input.model?.trim() || getLLMModel();
  return requestChat(input, model, transport);
}

export async function callLLMWithFallback(
  input: CallLLMInput,
  transport?: LLMTransport
): Promise<LLMResponse> {
  const model = input.model?.trim() || getLLMModel();
  const request: CompleteChatInput = {
    system: input.system,
    messages: [{ role: "user", content: input.userContent }],
    maxTokens: input.maxTokens,
    timeoutMs: input.timeoutMs,
    maxRetries: input.maxRetries,
    reasoningEffort: input.reasoningEffort,
  };
  const primary = await requestChat(request, model, transport);
  if (primary.stopReason !== "refusal" || model === FALLBACK_MODEL) {
    return primary;
  }
  console.warn("[llm.callLLMWithFallback] refusal from", model);
  return requestChat(request, FALLBACK_MODEL, transport);
}

const promptCache = new Map<string, string>();

/**
 * Read a markdown prompt file from lib/prompts/, cached per process.
 * Markdown prompts (vs the older .ts exports) are the Phase 2A convention —
 * easier to diff-review and iterate post-ship.
 */
export function loadPrompt(filename: string): string {
  const cached = promptCache.get(filename);
  if (cached) return cached;
  const text = fs.readFileSync(
    path.join(process.cwd(), "lib", "prompts", filename),
    "utf-8"
  );
  promptCache.set(filename, text);
  return text;
}
