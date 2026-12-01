import { CATALOG_USER_AGENT } from "./credit";
import { cleanHttpUrl } from "./url";

export const APPLE_LOOKUP = "https://itunes.apple.com/lookup";
export const APPLE_PER_MINUTE = 20;
export const APPLE_BATCH = 50;

const RETRIES = 3;

export class MinuteLimiter {
  private stamps: number[] = [];

  constructor(
    private readonly perMinute: number,
    private readonly now: () => number = () => Date.now(),
    private readonly sleepFn: (ms: number) => Promise<void> = sleep
  ) {}

  async take(): Promise<void> {
    for (;;) {
      const now = this.now();
      this.stamps = this.stamps.filter((stamp) => now - stamp < 60_000);
      if (this.stamps.length < this.perMinute) {
        this.stamps.push(this.now());
        return;
      }
      const wait = Math.max(1, this.stamps[0] + 60_000 - now);
      await this.sleepFn(wait);
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export function isAppleId(value: string): boolean {
  return /^[0-9]+$/.test(value) && value !== "0";
}

export function parseLookupBody(body: unknown, requested: readonly string[]): Map<string, string | null> {
  const found = new Map<string, string | null>();
  for (const id of requested) found.set(id, null);
  if (!body || typeof body !== "object") return found;
  const results = (body as { results?: unknown }).results;
  if (!Array.isArray(results)) return found;
  for (const result of results) {
    if (!result || typeof result !== "object") continue;
    const row = result as Record<string, unknown>;
    if (row.collectionId == null) continue;
    const id = String(row.collectionId);
    if (!found.has(id)) continue;
    const feed = typeof row.feedUrl === "string" ? cleanHttpUrl(row.feedUrl) : null;
    found.set(id, feed);
  }
  return found;
}

export interface AppleLookup {
  feeds: Map<string, string | null>;
  requests: number;
  stopped: boolean;
}

export async function lookupAppleIds(
  appleIds: readonly string[],
  deps: {
    fetchImpl?: typeof fetch;
    limiter: MinuteLimiter;
    sleepFn?: (ms: number) => Promise<void>;
  }
): Promise<AppleLookup> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const sleepFn = deps.sleepFn ?? sleep;
  const ids = [...new Set(appleIds.filter(isAppleId))];
  const feeds = new Map<string, string | null>();
  let requests = 0;
  for (let offset = 0; offset < ids.length; offset += APPLE_BATCH) {
    const batch = ids.slice(offset, offset + APPLE_BATCH);
    const result = await fetchBatch(batch, fetchImpl, deps.limiter, sleepFn, (count) => {
      requests += count;
    });
    if (result.stopped) return { feeds, requests, stopped: true };
    for (const [id, feed] of result.feeds) feeds.set(id, feed);
  }
  return { feeds, requests, stopped: false };
}

async function fetchBatch(
  ids: string[],
  fetchImpl: typeof fetch,
  limiter: MinuteLimiter,
  sleepFn: (ms: number) => Promise<void>,
  countRequest: (count: number) => void
): Promise<{ feeds: Map<string, string | null>; stopped: boolean }> {
  const url = `${APPLE_LOOKUP}?id=${ids.map(encodeURIComponent).join(",")}&entity=podcast`;
  for (let attempt = 0; attempt < RETRIES; attempt += 1) {
    await limiter.take();
    countRequest(1);
    let response: Response;
    try {
      response = await fetchImpl(url, {
        headers: { Accept: "application/json", "User-Agent": CATALOG_USER_AGENT },
      });
    } catch {
      await sleepFn(30_000 * (attempt + 1));
      continue;
    }
    if (response.status === 429 || response.status === 403 || response.status >= 500) {
      await sleepFn(30_000 * (attempt + 1));
      continue;
    }
    if (!response.ok) return { feeds: parseLookupBody({ results: [] }, ids), stopped: false };
    try {
      const body: unknown = await response.json();
      return { feeds: parseLookupBody(body, ids), stopped: false };
    } catch {
      return { feeds: new Map(), stopped: true };
    }
  }
  return { feeds: new Map(), stopped: true };
}
