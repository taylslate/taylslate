# PODSCAN-CLEAN

> **2026-12-09.** Historical job record. Podscan was cancelled and purged in #163 and migration 109. Do not run it or treat it as a current data source. Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds.


Remove the live Podscan path in code, archive the offline Podscan scripts, and take Podscan out of user-facing copy.

Base: `12e54a3c6d0937cf2b8914b79036bce426ae9ec0`.

The app must behave as main does when `PODSCAN_API_KEY` is absent. No new data source was added. Stored columns and rows stay. No migration. No env or Vercel change.

Live callers now use the open catalog, the shows table, RSS, and the existing YouTube path. Onboarding URL lookup, unclaimed live audience, and demographics pass 2 have no non-Podscan source and were not replaced.

Offline scripts and Podscan-only clients live in `archive/podscan/`. Each entry script imports `../guard` first, prints `This Podscan script is archived and does not run.`, and exits 1 before later imports run.

`lib/podscan-import/feed.ts` stays. `lib/youtube/contact.ts` imports it. It does not call Podscan.
