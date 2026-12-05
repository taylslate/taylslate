# OPEN-CATALOG-RSS-304

The resumed `npm run open-catalog:import -- --rss` (main after #149) reached 152,179 of 230,753 feeds, then exited:

```
TypeError: Response constructor: Invalid response status code 304
    at responseFromIncoming (scripts/open-catalog/rss-phase.ts)
    at ClientRequest.<anonymous> (scripts/open-catalog/rss-phase.ts)
```

Node v24.13.1. The throw was inside the HTTP response callback, outside the per-feed try/catch, so the process died. The 304 feed was not checkpointed. Do not pass `--fresh`. The checkpoint must be kept.

## What changed

`responseFromIncoming` never passes a status the Fetch `Response` constructor rejects into `new Response`.

- 304, 204, and 205 are returned with a null body. The socket is destroyed so the unread body cannot emit later.
- 304 is not ok, so the existing skip path checkpoints it and counts `RSS failed`.
- 204 and 205 are empty successful fetches (no body).
- Status 0, 101, 103, and anything outside 200-599 become a 400 with no body. That is the same skip path: checkpointed, `RSS failed`, and the next feed runs.
- A bad response header throws inside `Headers.append`. That is caught in the callback and becomes the same 400. The callback resolves a `Response`. It does not throw.

One feed can no longer take down the run.

- `fetchOne` catches a throw from host checks, redirect targets, header reads, and the body consumer. A bad redirect target or a redirect loop is a skip. A timeout, a 5xx, a 429, or a thrown socket error is still a retry: `RSS failed`, not checkpointed.
- Each worker catches a throw from one feed, counts `RSS failed`, and takes the next feed.
- Stream and inflate callbacks report errors to the pipeline instead of letting them escape. A decode throw skips that feed.
- The abort handler and the request `error` / `close` handlers swallow secondary throws. An error while a response is being accepted does not reject a response that was already built.

Last resort, only while the RSS phase is running: `uncaughtException` and `unhandledRejection` call `reportRssFault`.

- If the async context is the feed in flight, the line is `RSS feed error`. That feed is checkpointed as not ok, the worker moves on, and the process stays up.
- If it cannot be tied to one feed, or that feed cannot be written, the line is `RSS fatal`. The dump is closed, `rss.jsonl` is fsynced, and the process exits non-zero.
- Those two lines are fixed text. The exception message is not printed.

A failed checkpoint write is the same fatal stop. If `appendRss` throws (disk full, EIO, permissions), the run logs `RSS fatal`, fsyncs what it can, and exits non-zero. It does not keep going and exit 0.

500 retries in a row, with no recorded feed between them, is the same fatal stop. An ok, skipped, or too-large feed resets that streak. A 5xx or 429 is still a retry: counted in `RSS failed`, not checkpointed, fetched again on the next run.

The 5 MB caps, resume, concurrency, timeout, dry run, and `--commit --confirm=<Kept>` flow are unchanged.

## Founder command

Do not pass `--fresh`. Feeds already in `.open-catalog/rss.jsonl` are skipped. The 304 feed is recorded as failed on this run, then the import continues.

```
npm run open-catalog:import -- --rss
```

If the dump is not already at `.open-catalog/podcastindex_feeds.db`, add `--dump /path/to/podcastindex_feeds.db`.

After that run finishes, the dry run and the commit are the same as before:

```
npm run open-catalog:import
npm run open-catalog:import -- --commit --confirm=<Kept>
```

`Kept` is the dry-run `Kept: N` line.

## Local check

`node --max-old-space-size=128` against a local mock of 80 feeds. Feeds 17 and 40 were real HTTP 304 responses. Feed 18 was status 0. Exit 0. `RSS fetched: 77`, `RSS failed: 3`. All 80 ids were checkpointed. Feed 19, feed 41, and feed 80 were ok. Peak RSS (VmHWM) 113204 kB. No live database write. No migration.

## Known gaps

- `lib/catalog/rss.ts` `fetchFeed` is unchanged. The npm script does not call it.
- A 304 or any other rejected status is not retried on the next run. It is stored as not ok.
- A timeout, 5xx, 429, or thrown socket error is still not checkpointed, so the next run tries it again.
- 500 retries in a row stop the run. A recorded feed resets that count.
