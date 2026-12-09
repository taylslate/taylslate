# Podscan was cancelled and purged

Podscan is not a data source, an env var, or an integration. PR #163 (`f76b4527902351ac195afa1419f69bee868d2a5a`) removed the client and every live call. `PODSCAN_API_KEY` and `PODSCAN_LIVE` are deleted from Vercel. The app does not read them.

Migration `109_podscan_purge.sql` is applied. It:

- Dropped `public.podscan_catalog`.
- Dropped every `podscan_id` column (`shows`, `show_profiles`, `outreaches`, `show_contacts`).
- Removed `podscan` from `shows.data_sources`.
- Deleted `show_contacts` rows with `source = 'podscan'`.
- Limited the `show_contacts` source check to `apple_rss` only.
- Narrowed `private.show_edit_grant` to `apple_rss` contacts.

Audience and catalog data come from Apple (`apple_rss`) plus owner-entered data and seeds. The open catalog (Podcast Index) and YouTube remain. A number the show provided stays. An empty audience renders "Downloads not shared yet". IOs are priced only from show-provided numbers.

Apple and Spotify rating estimates are a separate later job. This removal does not add them.

The comment on `public.cleanup_test_data` may still say Podscan. Leave it.
