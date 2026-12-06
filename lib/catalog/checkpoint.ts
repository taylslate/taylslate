import { appendFileSync, chmodSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import type { RecentEpisode } from "./rss";
import { cleanText, normalizeEmail } from "./text";
import { cleanHttpUrl } from "./url";

export interface RssRecord {
  id: number;
  ownerEmail: string | null;
  episodesPerWeek: number | null;
  recentEpisodes: RecentEpisode[];
  fetchedAt: string;
  ok: boolean;
}

export interface AppleRecord {
  id: number;
  feedUrl: string | null;
  fetchedAt: string;
}

export function ensureCheckpointDir(dir: string): void {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  chmodSync(dir, 0o700);
}

export function clearEnrichment(dir: string): void {
  rmSync(join(dir, "rss.jsonl"), { force: true });
  rmSync(join(dir, "apple.jsonl"), { force: true });
}

export function readRss(dir: string): Map<number, RssRecord> {
  return readJsonl(join(dir, "rss.jsonl"), parseRss);
}

export function readApple(dir: string): Map<number, AppleRecord> {
  return readJsonl(join(dir, "apple.jsonl"), parseApple);
}

export function appendRss(dir: string, record: RssRecord): void {
  appendLine(dir, "rss.jsonl", record);
}

export function appendApple(dir: string, record: AppleRecord): void {
  appendLine(dir, "apple.jsonl", record);
}

function appendLine(dir: string, file: string, value: unknown): void {
  ensureCheckpointDir(dir);
  const path = join(dir, file);
  appendFileSync(path, `${JSON.stringify(value)}\n`, { encoding: "utf8", mode: 0o600 });
  chmodSync(path, 0o600);
}

function readJsonl<T extends { id: number }>(path: string, parse: (value: unknown) => T | null): Map<number, T> {
  const out = new Map<number, T>();
  let text = "";
  try {
    text = readFileSync(path, "utf8");
  } catch {
    return out;
  }
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    try {
      const parsed = parse(JSON.parse(line) as unknown);
      if (parsed) out.set(parsed.id, parsed);
    } catch {
      // Skip a damaged line. The next run tries that show again.
    }
  }
  return out;
}

function parseRss(value: unknown): RssRecord | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = positiveId(row.id);
  if (id == null) return null;
  const episodes = Array.isArray(row.recentEpisodes) ? row.recentEpisodes.slice(0, 20).map(parseEpisode).filter((episode): episode is RecentEpisode => episode != null) : [];
  const cadence = typeof row.episodesPerWeek === "number" && Number.isFinite(row.episodesPerWeek) && row.episodesPerWeek >= 0
    ? Math.round(row.episodesPerWeek * 100) / 100
    : null;
  return {
    id,
    ownerEmail: normalizeEmail(typeof row.ownerEmail === "string" ? row.ownerEmail : null),
    episodesPerWeek: cadence,
    recentEpisodes: episodes,
    fetchedAt: typeof row.fetchedAt === "string" ? row.fetchedAt : new Date(0).toISOString(),
    ok: row.ok === true,
  };
}

function parseEpisode(value: unknown): RecentEpisode | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  return {
    title: cleanText(typeof row.title === "string" ? row.title : "", 180),
    description: cleanText(typeof row.description === "string" ? row.description : "", 400),
    publishedAt: typeof row.publishedAt === "string" ? row.publishedAt : null,
  };
}

function parseApple(value: unknown): AppleRecord | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  const id = positiveId(row.id);
  if (id == null) return null;
  return {
    id,
    feedUrl: cleanHttpUrl(typeof row.feedUrl === "string" ? row.feedUrl : null),
    fetchedAt: typeof row.fetchedAt === "string" ? row.fetchedAt : new Date(0).toISOString(),
  };
}

function positiveId(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) return null;
  return value;
}
