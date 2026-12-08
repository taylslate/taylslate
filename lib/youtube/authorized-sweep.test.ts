import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({
  pages: [] as string[][],
  mode: "ok" as "ok" | "error" | "throw",
  rows: [] as { channel_id: string; status: string }[],
}));

vi.mock("@/lib/supabase/admin", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        in: async (_column: string, ids: string[]) => {
          calls.pages.push([...ids]);
          if (calls.mode === "throw") throw new Error("connection reset");
          if (calls.mode === "error") {
            return {
              data: null,
              error: {
                message: "duplicate key",
                details: "Key (channel_id)=(UCabcdefghijklmnopqrstuv)",
                hint: null,
              },
            };
          }
          const page = new Set(ids);
          return {
            data: calls.rows.filter((row) => page.has(row.channel_id)),
            error: null,
          };
        },
      }),
    }),
  },
}));

import { loadSweepActiveChannelIds, setAuthorizedChannelOverride } from "./authorized";

const ACTIVE = "UCaaaaaaaaaaaaaaaaaaaaaa";
const REVOKED = "UCbbbbbbbbbbbbbbbbbbbbbb";
const REAUTH = "UCcccccccccccccccccccccc";

describe("loadSweepActiveChannelIds", () => {
  beforeEach(() => {
    calls.pages = [];
    calls.mode = "ok";
    calls.rows = [];
    setAuthorizedChannelOverride(null);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "http://localhost");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service");
  });

  afterEach(() => {
    setAuthorizedChannelOverride(null);
    vi.unstubAllEnvs();
  });

  it("throws on a query error, a thrown read, or missing env", async () => {
    calls.mode = "error";
    await expect(loadSweepActiveChannelIds([ACTIVE])).rejects.toThrow(
      "YouTube authorization lookup failed"
    );

    calls.mode = "throw";
    await expect(loadSweepActiveChannelIds([ACTIVE])).rejects.toThrow(
      "YouTube authorization lookup failed: connection reset"
    );

    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");
    await expect(loadSweepActiveChannelIds([ACTIVE])).rejects.toThrow("not configured");
  });

  it("does not exempt revoked or reauth_required channels and pages at 200 ids", async () => {
    calls.rows = [
      { channel_id: ACTIVE, status: "active" },
      { channel_id: REVOKED, status: "revoked" },
      { channel_id: REAUTH, status: "reauth_required" },
    ];
    const ids = [ACTIVE, REVOKED, REAUTH, ...Array.from({ length: 198 }, (_, i) => `extra-${i}`)];
    const active = await loadSweepActiveChannelIds(ids);
    expect(active).toEqual(new Set([ACTIVE]));
    expect(calls.pages).toHaveLength(2);
    expect(calls.pages[0]).toHaveLength(200);
    expect(calls.pages[1]).toHaveLength(1);
    expect(calls.pages[0]).toContain(REVOKED);
    expect(calls.pages[0]).toContain(REAUTH);
  });
});
