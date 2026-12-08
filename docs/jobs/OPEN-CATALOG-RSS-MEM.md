# OPEN-CATALOG-RSS-MEM

The RSS phase of `npm run open-catalog:import -- --rss` died on the founder's Mac after about 2h20m:

`FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory` at about 4070 MB.

The native stack was `String::SlowFlatten` from `RegExpPrototypeTestFast`, called back from undici's gzip `CompressionStream`. The filter counts had already printed (Kept 230839). Nothing was written to the database, and the old runner did not leave a checkpoint that the next run would skip.

## Root cause

`lib/catalog/rss.ts` `fetchFeed` lets `fetch` gunzip the body before `readCapped` sees a byte. A large gzip member becomes one string. `parseFeed` then runs a regexp over that whole string (`/<!DOCTYPE/i` and the item scan), and V8 flattens it. The `tooLarge` flag from the 4 MB cap is ignored, so a truncated body is still parsed.

`lib/catalog/run.ts` `enrichRss` keeps every pending show and every parsed result in memory for the whole run. Checkpoint lines are queued on a promise chain, so a crash drops writes that have not run yet. The next run calls `readRss`, which loads the whole `rss.jsonl` with `readFileSync`.

This lane did not edit `lib/catalog`. The npm script no longer calls `runOpenCatalog` or `fetchFeed`.

## What the script does now

`scripts/open-catalog/rss-phase.ts` reads the socket itself (`Accept-Encoding: gzip, deflate`, no undici inflate).

- `FEED_DECODED_BYTE_CAP` and `FEED_COMPRESSED_BYTE_CAP` are each 5 MB. Either cap aborts the fetch and the inflater. The body is never concatenated.
- Fields are taken from a bounded slice (owner block up to 4000 characters, one element inner text up to 8000, then the same 180/400 character caps as before). A `<!DOCTYPE` or `<!ENTITY` on a 16-character overlap skips the feed. No regexp runs on a whole feed.
- Concurrency stays 4 (`RSS_CONCURRENCY`). Timeout stays 10 seconds (`RSS_TIMEOUT_MS`). A timeout or a 5xx/429 is not checkpointed, so the next run tries it again.
- Each finished feed (parsed, refused, or too large) is appended to `.open-catalog/rss.jsonl` with `appendFileSync` before that worker takes another feed. Every 1000 recorded feeds prints `RSS recorded: N`.
- On the next run, ids already in `rss.jsonl` are skipped. The summary includes `RSS skipped: N`. `--fresh` deletes `rss.jsonl` and `apple.jsonl` first.
- Too-large feeds print `Dropped feed too large: N` and are stored as not ok, so they are not fetched again.

`--commit` streams `rss.jsonl` into a temporary sqlite index under the checkpoint dir and upserts in batches of 200. It does not load the checkpoint as one string. The index file is removed at the end. Dry run prints the filter counts only and does not read the checkpoint.

`Kept` is still the filter kept count. `--confirm` must equal that number, not `RSS fetched`.

Filter rules are unchanged: duplicate, dead, English, 10 episodes, newest episode inside 90 days, at least one category.

## Founder commands

Do not pass `--fresh` on the rerun. The crashed run did not leave a checkpoint, so the new run starts at the first kept feed. If a later run is interrupted, run the same command again and it will print how many feeds were skipped.

```
npm run open-catalog:import -- --rss
npm run open-catalog:import
npm run open-catalog:import -- --commit --confirm=<Kept>
```

`Kept` is the number on the dry-run line `Kept: N`. If the dump is not already at `.open-catalog/podcastindex_feeds.db`, add `--dump /path/to/podcastindex_feeds.db` to each command.

## Local memory check

`node --max-old-space-size=512` against a local mock (small feeds, slow feeds, gzip feeds over the cap):

- 2000 feeds, ran to completion, exit 0. Peak RSS (VmHWM) 50.7 MB. `RSS fetched: 1896`, `RSS failed: 37` (timeouts), `Dropped feed too large: 67`.
- 3000 feeds, SIGINT after 259 checkpoint lines, peak RSS 50.6 MB, exit 130.
- Same directory again: `RSS skipped: 259`, then the rest finished, peak RSS 50.6 MB, exit 0.

No `JavaScript heap out of memory`. No live database write. No migration.

## Known gaps

- `runOpenCatalog` and `fetchFeed` in `lib/catalog` still use the old reader. Anything that calls them directly is unchanged. The npm script does not.
- An element whose markup runs past 8000 characters is cut before the 400-character description cap. Titles and pub dates are taken from the start of the element.
- `dump.kept()` still builds the kept-show list in memory once per phase. That list fit on the Mac before the old crash. The feed phase no longer grows on top of it.
