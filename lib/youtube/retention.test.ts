import { describe, expect, it, vi } from "vitest";
import { AUTH_REVERIFY_MS, REVOCATION_DELETE_MS } from "./policy";
import { runAuthorizedRetention, type RetentionConnection, type RetentionDb } from "./retention";

const NOW = new Date("2026-11-30T00:00:00.000Z");

function connection(overrides: Partial<RetentionConnection> = {}): RetentionConnection {
  return {
    id: "conn-1",
    channelId: "UCaaaaaaaaaaaaaaaaaaaaaa",
    status: "active",
    lastVerifiedAt: new Date(NOW.getTime() - AUTH_REVERIFY_MS).toISOString(),
    revokedAt: null,
    reauthRequiredAt: null,
    ...overrides,
  };
}

function db(connections: RetentionConnection[], refresh: RetentionDb["refresh"]): RetentionDb & {
  verified: string[];
  reauth: string[];
  cleared: string[];
} {
  return {
    verified: [],
    reauth: [],
    cleared: [],
    listConnections: async () => connections,
    refresh,
    markVerified: async (id) => {
      dbState.verified.push(id);
    },
    markReauth: async (id) => {
      dbState.reauth.push(id);
    },
    clearChannelStats: async (channelId) => {
      dbState.cleared.push(channelId);
    },
  };
}

let dbState: { verified: string[]; reauth: string[]; cleared: string[] } = { verified: [], reauth: [], cleared: [] };

describe("authorized retention", () => {
  it("re-verifies an active grant every 30 days and keeps a fresh grant", async () => {
    dbState = { verified: [], reauth: [], cleared: [] };
    const fresh = connection({
      id: "fresh",
      channelId: "UCbbbbbbbbbbbbbbbbbbbbbb",
      lastVerifiedAt: new Date(NOW.getTime() - AUTH_REVERIFY_MS + 60_000).toISOString(),
    });
    const stale = connection();
    const store = db([fresh, stale], async () => ({ ok: true }));
    store.markVerified = async (id) => {
      store.verified.push(id);
    };
    const report = await runAuthorizedRetention(store, NOW);
    expect(report.reverified).toBe(1);
    expect(store.verified).toEqual(["conn-1"]);
    expect(report.statsCleared).toBe(0);
  });

  it("marks an invalid grant for reauth and clears stats 7 days after revocation", async () => {
    dbState = { verified: [], reauth: [], cleared: [] };
    const stale = connection();
    const revoked = connection({
      id: "old",
      channelId: "UCcccccccccccccccccccccc",
      status: "revoked",
      lastVerifiedAt: null,
      revokedAt: new Date(NOW.getTime() - REVOCATION_DELETE_MS).toISOString(),
    });
    const recent = connection({
      id: "new",
      channelId: "UCdddddddddddddddddddddd",
      status: "revoked",
      revokedAt: new Date(NOW.getTime() - REVOCATION_DELETE_MS + 60_000).toISOString(),
    });
    const stillActive = connection({
      id: "live",
      channelId: "UCeeeeeeeeeeeeeeeeeeeeee",
      status: "active",
      lastVerifiedAt: NOW.toISOString(),
    });
    const revokedButActive = connection({
      id: "other",
      channelId: "UCeeeeeeeeeeeeeeeeeeeeee",
      status: "revoked",
      revokedAt: new Date(NOW.getTime() - REVOCATION_DELETE_MS - 1000).toISOString(),
    });
    const store = db([stale, revoked, recent, stillActive, revokedButActive], async (connection) =>
      connection.id === "conn-1" ? { ok: false, invalidGrant: true } : { ok: true }
    );
    store.markReauth = async (id) => {
      store.reauth.push(id);
    };
    store.clearChannelStats = vi.fn(async (channelId: string) => {
      store.cleared.push(channelId);
    });
    const report = await runAuthorizedRetention(store, NOW);
    expect(report.reauth).toBe(1);
    expect(store.reauth).toEqual(["conn-1"]);
    expect(store.cleared).toEqual(["UCcccccccccccccccccccccc"]);
    expect(store.cleared).not.toContain("UCeeeeeeeeeeeeeeeeeeeeee");
    expect(store.cleared).not.toContain(stale.channelId);
  });
});
