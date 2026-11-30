# PODSCAN-NUL1

The catalog commit (`npm run podscan:import -- --commit ...`) writes `podscan_catalog` and `show_contacts`. Both live commits, with and without `--no-enrich`, printed `22P05` and exited before any row was written. `22P05` is `untranslatable_character`. Some text from Podscan, an RSS feed, or Apple contained U+0000. Postgres text and jsonb reject that character, so the whole upsert batch failed. Lone UTF-16 surrogates fail jsonb the same way. Both tables stayed empty.

## Write-time clean

`sanitizeRow` in `lib/podscan-import/sanitize.ts` returns a copy of a row. It removes U+0000 and lone UTF-16 surrogates from every string. Strings nested in objects and arrays are included, because those values land in jsonb. Object keys get the same treatment. Numbers, booleans, null, and every other non-string stay as they are. A valid surrogate pair (an emoji) stays.

The commit writer runs that copy immediately before each upsert. Catalog rows, contact rows, and the scoring backfill share that writer. The script wrapper cleans again at the Supabase call. The checkpoint file is not rewritten to strip these characters. A checkpoint already on disk resumes as it is.

## Failure line

A failed upsert prints one line:

```
podscan-import write failed code=22P05 table=podscan_catalog batch=0 rows=500
```

`code` is the five-character SQLSTATE, or `db_error` when the code is missing or not a SQLSTATE. `table` is the table name. `batch` is the index of the 500-row chunk inside that table write, starting at 0, and it keeps counting across column groups. `rows` is how many rows were in the failing chunk. Contacts are a separate write, so their first chunk is batch 0 again.

The line does not include the row, the Postgres message, `details`, `hint`, or any string that contains `@`. The script still returns only the SQLSTATE to the writer.

## Out of scope

Floors, enrich gating, `--confirm`, Podscan rate limits, the checkpoint schema, migrations, and app routes are unchanged. This lane was not run against a live database.
