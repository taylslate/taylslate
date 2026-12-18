// Allowlist adapter from the M1 registry to model tool definitions.
// The model never supplies a brand, user, key, scope, or conversation id.
// Propose calls get a server idempotency key.

import type { LLMToolDefinition } from "@/lib/llm/client";
import type { ApiScope } from "@/lib/api/keys";
import { callTool, listTools, type ToolContext, type ToolResult } from "@/lib/mcp/tools";
import { MCP_TOOL_NAMES } from "@/lib/mcp/args";
import { RESULT_TEXT_LIMIT, STORED_RESULT_LIMIT } from "@/lib/command-agent/limits";
import { UNTRUSTED_DATA_RULE } from "@/lib/llm/untrusted";
import { truncationPhrase } from "@/lib/command-agent/tool-summary";

export const AGENT_SCOPES = ["read", "write:campaigns", "write:outreach"] as const satisfies readonly ApiScope[];

const PROPOSE = new Set(["propose_campaign", "propose_outreach"]);
const SECRET_KEY = /secret|token|password|authorization|api_key|key_hash/i;
const TOOL_NOTE = `${UNTRUSTED_DATA_RULE} Count only the data object.`;

export function agentToolDefinitions(): LLMToolDefinition[] {
  return listTools(AGENT_SCOPES).map((tool) => ({
    name: tool.name,
    description: tool.description,
    parameters: tool.inputSchema as Record<string, unknown>,
  }));
}

export function agentToolNames(): string[] {
  return listTools(AGENT_SCOPES).map((tool) => tool.name);
}

export function isAgentToolName(name: string): boolean {
  return (MCP_TOOL_NAMES as readonly string[]).includes(name);
}

export function serverIdempotencyKey(userMessageId: string, n: number): string {
  return `ca:${userMessageId}:${n}`;
}

export function withServerIdempotency(
  name: string,
  args: unknown,
  userMessageId: string,
  n: number
): unknown {
  if (!PROPOSE.has(name) || !isPlain(args)) return args;
  return { ...args, idempotency_key: serverIdempotencyKey(userMessageId, n) };
}

export function wrapToolResultText(raw: string): string {
  let data: unknown = raw;
  try {
    data = JSON.parse(raw) as unknown;
  } catch {
    data = raw;
  }
  return limitToolResult(data, RESULT_TEXT_LIMIT);
}

/** Keep a tool payload inside `limit` by dropping whole list items, or by
 *  cutting a non-list payload on a space, newline, or JSON boundary. The
 *  model sees an explicit omission count. */
export function limitToolResult(data: unknown, limit: number): string {
  const items = topArray(data);
  if (items) {
    let keep = items.length;
    let text = pack(replaceArray(data, items.slice(0, keep)), 0);
    if (text.length <= limit) return text;
    while (keep > 0) {
      keep -= 1;
      text = pack(replaceArray(data, items.slice(0, keep)), items.length - keep);
      if (text.length <= limit) return text;
    }
    return pack(replaceArray(data, []), items.length);
  }

  const full = pack(data, 0);
  if (full.length <= limit) return full;

  const raw = typeof data === "string" ? data : JSON.stringify(data);
  let lo = 0;
  let hi = raw.length;
  let best = packTextCut("");
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    let cut = raw.slice(0, mid);
    const boundary = Math.max(
      cut.lastIndexOf("\n"),
      cut.lastIndexOf(" "),
      cut.lastIndexOf(","),
      cut.lastIndexOf("}"),
      cut.lastIndexOf("]")
    );
    if (boundary > 20) cut = cut.slice(0, boundary);
    const candidate = packTextCut(cut);
    if (candidate.length <= limit) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best.length <= limit ? best : best.slice(0, limit);
}

const TEXT_CUT = "result truncated, text cut short";

function pack(data: unknown, omitted: number): string {
  const payload: Record<string, unknown> = { note: TOOL_NOTE, data };
  if (omitted > 0) payload.truncation = truncationPhrase(omitted);
  return JSON.stringify(payload);
}

function packTextCut(data: unknown): string {
  return JSON.stringify({ note: TOOL_NOTE, data, truncation: TEXT_CUT });
}

function topArray(data: unknown): unknown[] | null {
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object" && Array.isArray((data as { data?: unknown }).data)) {
    return (data as { data: unknown[] }).data;
  }
  return null;
}

function replaceArray(data: unknown, items: unknown[]): unknown {
  if (Array.isArray(data)) return items;
  return { ...(data as Record<string, unknown>), data: items };
}

export function sanitizeArgs(value: unknown, depth = 0): unknown {
  if (depth > 6) return null;
  if (typeof value === "string") return value.length > 500 ? value.slice(0, 500) : value;
  if (typeof value === "number" || typeof value === "boolean" || value === null) return value;
  if (Array.isArray(value)) return value.slice(0, 20).map((item) => sanitizeArgs(item, depth + 1));
  if (!isPlain(value)) return null;
  const out: Record<string, unknown> = {};
  for (const [key, item] of Object.entries(value)) {
    if (SECRET_KEY.test(key)) continue;
    out[key] = sanitizeArgs(item, depth + 1);
  }
  return out;
}

export function safeToolName(name: string): string {
  return /^[a-z0-9_]{1,64}$/i.test(name) ? name : "invalid";
}

export interface AgentToolDispatch {
  toolResultText: string;
  isError: boolean;
  actionId: string | null;
  stored: {
    name: string;
    args: unknown;
    status: "ok" | "error";
    result: string;
  };
}

export async function dispatchAgentTool(input: {
  brandId: string;
  name: string;
  args: unknown;
  userMessageId: string;
  proposeOrdinal: number;
}): Promise<AgentToolDispatch> {
  const safeName = safeToolName(input.name);
  if (!isAgentToolName(input.name)) {
    console.info(`[command-agent] tool=${safeName} outcome=unknown`);
    return storedDispatch(safeName, input.args, "Unknown tool.", true, null);
  }
  const args = withServerIdempotency(input.name, input.args, input.userMessageId, input.proposeOrdinal);
  const ctx: ToolContext = {
    brandId: input.brandId,
    keyId: null,
    source: "command_agent",
    scopes: AGENT_SCOPES,
  };
  const started = Date.now();
  const result = await callTool(ctx, input.name, args);
  const text = wrapToolResultText(resultText(result));
  const actionId = actionIdOf(result);
  console.info(
    `[command-agent] tool=${safeName} outcome=${result.isError ? "error" : "ok"} elapsed_ms=${Date.now() - started}`
  );
  return storedDispatch(input.name, args, text, result.isError, actionId);
}

function storedDispatch(
  name: string,
  args: unknown,
  text: string,
  isError: boolean,
  actionId: string | null
): AgentToolDispatch {
  const result = text.length > STORED_RESULT_LIMIT ? limitToolResult(storedData(text), STORED_RESULT_LIMIT) : text;
  return {
    toolResultText: text,
    isError,
    actionId,
    stored: {
      name,
      args: sanitizeArgs(args),
      status: isError ? "error" : "ok",
      result,
    },
  };
}

function storedData(text: string): unknown {
  try {
    const parsed = JSON.parse(text) as { data?: unknown };
    if (parsed && typeof parsed === "object" && "data" in parsed) return parsed.data;
    return parsed;
  } catch {
    return text;
  }
}

function resultText(result: ToolResult): string {
  const text = result.content.find((block) => block.type === "text")?.text;
  return typeof text === "string" ? text : "";
}

function actionIdOf(result: ToolResult): string | null {
  if (result.isError || !isPlain(result.structuredContent)) return null;
  const id = result.structuredContent.action_id;
  return typeof id === "string" ? id : null;
}

function isPlain(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
