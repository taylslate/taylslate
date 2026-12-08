# Archived Podscan code

Podscan is cancelled before Dec 23, 2026. The live Podscan path is removed from the app. Nothing here runs.

Each entry script under `scripts/` imports `../guard` first. That prints `This Podscan script is archived and does not run.` and exits with code 1 before later imports are evaluated, so the script does not read env, open a database connection, or make a request.

The tables and columns stay: `shows.podscan_id`, `show_profiles.podscan_id`, `podscan_catalog`, `show_contacts`, `outreaches.podscan_id`, and the stored source values. This archive does not drop or rename them.

`lib/podscan-import/feed.ts` stays in the app. Runtime RSS owner-email lookup uses it. It does not call Podscan.
