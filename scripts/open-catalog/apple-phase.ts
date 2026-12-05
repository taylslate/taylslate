import { lookupAppleIds, MinuteLimiter, APPLE_PER_MINUTE } from "../../lib/catalog/apple";
import { appendApple, readApple, type AppleRecord } from "../../lib/catalog/checkpoint";
import { loadCounts, logged, openLoggedDump } from "./dump-log";

export interface ApplePhaseArgs {
  dumpPath: string;
  checkpointDir: string;
  now: Date;
  printCounts?: boolean;
}

export interface ApplePhaseDeps {
  log?: (line: string) => void;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  sleepFn?: (ms: number) => Promise<void>;
  nowMs?: () => number;
}

export async function runApplePhase(args: ApplePhaseArgs, deps: ApplePhaseDeps = {}): Promise<number> {
  const log = logged(deps.log);
  const dump = openLoggedDump(args.dumpPath, log);
  if (!dump) return 1;
  try {
    const counts = loadCounts(dump, args.now, log, args.printCounts !== false);
    if (!counts) return 1;
    const nowSeconds = Math.floor(args.now.getTime() / 1000);
    const nowIso = args.now.toISOString();
    const existing = readApple(args.checkpointDir);
    const showsByApple = new Map<string, number[]>();
    const pending: string[] = [];
    let skipped = 0;
    for (const show of dump.kept(nowSeconds)) {
      if (show.itunesId == null) {
        skipped += 1;
        continue;
      }
      if (existing.has(show.id)) continue;
      const appleId = String(show.itunesId);
      const list = showsByApple.get(appleId) ?? [];
      if (list.length === 0) pending.push(appleId);
      list.push(show.id);
      showsByApple.set(appleId, list);
    }
    const limiter = new MinuteLimiter(APPLE_PER_MINUTE, deps.nowMs ?? (() => Date.now()), deps.sleepFn);
    const fetchImpl: typeof fetch = (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      return (deps.fetchImpl ?? fetch)(url, init);
    };
    const lookup = await lookupAppleIds(pending, { fetchImpl, limiter, sleepFn: deps.sleepFn });
    let matched = 0;
    let missed = 0;
    for (const [appleId, feedUrl] of lookup.feeds) {
      for (const id of showsByApple.get(appleId) ?? []) {
        const record: AppleRecord = { id, feedUrl, fetchedAt: nowIso };
        existing.set(id, record);
        appendApple(args.checkpointDir, record);
        if (feedUrl) matched += 1;
        else missed += 1;
      }
    }
    log(`Apple requests: ${lookup.requests}`);
    log(`Apple matched: ${matched}`);
    log(`Apple missed: ${missed}`);
    log(`Apple skipped: ${skipped}`);
    return 0;
  } finally {
    dump.close();
  }
}
