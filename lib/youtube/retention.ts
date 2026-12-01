// III.E.4.b: stored Authorized statistics stay only while the user is
// still authorizing us, re-checked every 30 days.
// III.D.3.a: after revocation, delete Authorized Data within 7 days.
// III.D.3.b asks for the same deletion after a Google security-settings
// revoke. This runner uses 7 days for both revoked and reauth_required.

import { readYoutubeOauthConfig } from "@/lib/youtube-oauth/config";
import { decryptString, encryptString } from "@/lib/youtube-oauth/crypto";
import { GoogleOAuthError, refreshAccessToken } from "@/lib/youtube-oauth/google";
import {
  listActiveConnections,
  markConnectionReauth,
  markConnectionVerified,
  storeRefreshedAccess,
  type StoredConnection,
} from "@/lib/youtube-oauth/store";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { needsReverify, revocationDue } from "./policy";

export interface RetentionConnection {
  id: string;
  channelId: string;
  status: "active" | "reauth_required" | "revoked";
  lastVerifiedAt: string | null;
  revokedAt: string | null;
  reauthRequiredAt: string | null;
}

export interface RetentionReport {
  reverified: number;
  reauth: number;
  statsCleared: number;
}

export interface RetentionDb {
  listConnections(): Promise<RetentionConnection[]>;
  refresh(connection: RetentionConnection): Promise<{ ok: true } | { ok: false; invalidGrant: boolean }>;
  markVerified(id: string, at: string): Promise<void>;
  markReauth(id: string, at: string): Promise<void>;
  clearChannelStats(channelId: string): Promise<void>;
}

const STAT_CLEAR = {
  subscriber_count: null,
  video_count: null,
  total_view_count: null,
  avg_recent_views: null,
  avg_views_method: null,
};

export async function runAuthorizedRetention(db: RetentionDb, now: Date): Promise<RetentionReport> {
  const report: RetentionReport = { reverified: 0, reauth: 0, statsCleared: 0 };
  const connections = await db.listConnections();
  const activeChannels = new Set(
    connections.filter((row) => row.status === "active").map((row) => row.channelId)
  );
  const cleared = new Set<string>();

  for (const connection of connections) {
    if (connection.status !== "active") continue;
    if (!needsReverify(connection.lastVerifiedAt, now)) continue;
    const outcome = await db.refresh(connection);
    if (outcome.ok) {
      await db.markVerified(connection.id, now.toISOString());
      report.reverified += 1;
      continue;
    }
    if (outcome.invalidGrant) {
      await db.markReauth(connection.id, now.toISOString());
      report.reauth += 1;
      activeChannels.delete(connection.channelId);
    }
  }

  for (const connection of connections) {
    if (connection.status === "active") continue;
    const stamp = connection.status === "revoked" ? connection.revokedAt : connection.reauthRequiredAt;
    if (!revocationDue(stamp, now)) continue;
    if (activeChannels.has(connection.channelId)) continue;
    if (cleared.has(connection.channelId)) continue;
    cleared.add(connection.channelId);
    await db.clearChannelStats(connection.channelId);
    report.statsCleared += 1;
  }
  return report;
}

function asConnection(row: StoredConnection): RetentionConnection {
  return {
    id: row.id,
    channelId: row.channel_id,
    status: "active",
    lastVerifiedAt: row.last_verified_at,
    revokedAt: row.revoked_at,
    reauthRequiredAt: null,
  };
}

async function listRetentionConnections(): Promise<RetentionConnection[]> {
  const active = (await listActiveConnections()).map(asConnection);
  const { data, error } = await supabaseAdmin
    .from("youtube_oauth_connections")
    .select("id, channel_id, status, revoked_at, reauth_required_at")
    .in("status", ["revoked", "reauth_required"]);
  if (error) return active;
  const closed: RetentionConnection[] = [];
  for (const row of data ?? []) {
    const id = (row as { id?: unknown }).id;
    const channelId = (row as { channel_id?: unknown }).channel_id;
    const status = (row as { status?: unknown }).status;
    if (typeof id !== "string" || typeof channelId !== "string") continue;
    if (status !== "revoked" && status !== "reauth_required") continue;
    closed.push({
      id,
      channelId,
      status,
      lastVerifiedAt: null,
      revokedAt: typeof (row as { revoked_at?: unknown }).revoked_at === "string"
        ? (row as { revoked_at: string }).revoked_at
        : null,
      reauthRequiredAt:
        typeof (row as { reauth_required_at?: unknown }).reauth_required_at === "string"
          ? (row as { reauth_required_at: string }).reauth_required_at
          : null,
    });
  }
  return [...active, ...closed];
}

async function refreshStored(connection: RetentionConnection): Promise<{ ok: true } | { ok: false; invalidGrant: boolean }> {
  const oauth = readYoutubeOauthConfig();
  if (!oauth) return { ok: false, invalidGrant: false };
  const rows = await listActiveConnections();
  const row = rows.find((item) => item.id === connection.id);
  if (!row?.refresh_token_enc) return { ok: false, invalidGrant: true };
  let refreshToken = "";
  try {
    refreshToken = decryptString(row.refresh_token_enc, oauth.encryptionKey);
  } catch {
    return { ok: false, invalidGrant: true };
  }
  try {
    const token = await refreshAccessToken({
      refreshToken,
      clientId: oauth.clientId,
      clientSecret: oauth.clientSecret,
    });
    const expiresAt = new Date(Date.now() + (token.expiresIn ?? 3600) * 1000).toISOString();
    await storeRefreshedAccess({
      id: connection.id,
      accessTokenEnc: encryptString(token.accessToken, oauth.encryptionKey),
      accessTokenExpiresAt: expiresAt,
      now: new Date().toISOString(),
      verified: true,
    });
    return { ok: true };
  } catch (err) {
    const invalidGrant = err instanceof GoogleOAuthError && err.code === "invalid_grant";
    return { ok: false, invalidGrant };
  }
}

async function clearChannelStats(channelId: string): Promise<void> {
  const { error } = await supabaseAdmin.from("youtube_channels").update(STAT_CLEAR).eq("channel_id", channelId);
  if (error) return;
}

export async function runLiveAuthorizedRetention(now = new Date()): Promise<RetentionReport> {
  return runAuthorizedRetention(
    {
      listConnections: listRetentionConnections,
      refresh: refreshStored,
      markVerified: markConnectionVerified,
      markReauth: (id, at) => markConnectionReauth(id, at),
      clearChannelStats,
    },
    now
  );
}
