# Podscan was removed on Dec 8, 2026

Podscan is no longer a data source. The client, the archived scripts, and every live call were removed. The app does not read `PODSCAN_API_KEY` or `PODSCAN_LIVE`.

Migration `109_podscan_purge.sql` is written and not applied. After Chris applies it:

- Audience size, purchase power, and tier CPM keys that came from discovery or Podscan are cleared on shows that are not show-owned.
- `podscan` is removed from `shows.data_sources`.
- Every `podscan_id` column is dropped.
- `public.podscan_catalog` is dropped.
- One outreach with a null `show_id` is backfilled from the matching show.

A number the show provided stays, and the app can label it "from the show". An empty audience renders "Downloads not shared yet". IOs are priced only from show-provided numbers.

Apple and Spotify rating estimates are a separate later job. This removal does not add them.
