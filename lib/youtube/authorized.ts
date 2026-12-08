// Active youtube_oauth_connections rows. A missing table or a failed
// read is an empty set, so a write is treated as Non-Authorized.

import { supabaseAdmin } from "@/lib/supabase/admin";

const CHANNEL_ID = /^UC[A-Za-z0-9_-]{22}$/;

let override: Set<string> | "all" | null = null;

/** Tests pin the authorized set. Production passes null. */
export function setAuthorizedChannelOverride(ids: Iterable<string> | "all" | null): void {
  if (ids === "all") {
    override = "all";
    return;
  }
  if (ids === null) {
    override = null;
    return;
  }
  override = new Set(ids);
}

export async function loadActiveAuthorizedChannelIds(channelIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(channelIds.map((id) => id.trim()).filter(Boolean))];
  if (override === "all") return new Set(ids);
  if (override) {
    const picked = new Set<string>();
    for (const id of ids) {
      if (override.has(id)) picked.add(id);
    }
    return picked;
  }
  const valid = ids.filter((id) => CHANNEL_ID.test(id));
  if (valid.length === 0) return new Set();
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return new Set();
  try {
    const { data, error } = await supabaseAdmin
      .from("youtube_oauth_connections")
      .select("channel_id")
      .eq("status", "active")
      .in("channel_id", valid);
    if (error) return new Set();
    const active = new Set<string>();
    for (const row of data ?? []) {
      const id = (row as { channel_id?: unknown }).channel_id;
      if (typeof id === "string" && valid.includes(id)) active.add(id);
    }
    return active;
  } catch {
    return new Set();
  }
}

const SWEEP_ID_PAGE = 200;

/**
 * Active connections for the public-library sweep. Any failed read throws
 * so the sweep can abort before it deletes or clears a channel.
 * The write-path helper above stays fail-open.
 */
export async function loadSweepActiveChannelIds(channelIds: string[]): Promise<Set<string>> {
  const ids = [...new Set(channelIds.map((id) => id.trim()).filter(Boolean))];
  if (override === "all") return new Set(ids);
  if (override) {
    const picked = new Set<string>();
    for (const id of ids) {
      if (override.has(id)) picked.add(id);
    }
    return picked;
  }
  if (ids.length === 0) return new Set();
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    throw new Error("YouTube authorization lookup is not configured");
  }
  const active = new Set<string>();
  for (let start = 0; start < ids.length; start += SWEEP_ID_PAGE) {
    const page = ids.slice(start, start + SWEEP_ID_PAGE);
    let data: unknown;
    let error: { message?: string; details?: string | null; hint?: string | null } | null;
    try {
      const result = await supabaseAdmin
        .from("youtube_oauth_connections")
        .select("channel_id, status")
        .in("channel_id", page);
      data = result.data;
      error = result.error;
    } catch (err) {
      const message = err instanceof Error ? err.message : "YouTube authorization lookup failed";
      throw new Error(`YouTube authorization lookup failed: ${message}`);
    }
    if (error) {
      const detail = [error.message, error.details, error.hint].filter(Boolean).join(" ");
      throw new Error(`YouTube authorization lookup failed: ${detail || "query error"}`);
    }
    for (const row of (data ?? []) as { channel_id?: unknown; status?: unknown }[]) {
      if (row.status !== "active") continue;
      if (typeof row.channel_id === "string" && page.includes(row.channel_id)) {
        active.add(row.channel_id);
      }
    }
  }
  return active;
}
