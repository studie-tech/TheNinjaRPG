# PvP balance archive

The archive is opt-in. It collects new human PvP matches from admission onwards. Expired matches cannot be reconstructed. The public replay and battle cleaner keep their existing retention and visibility.

## Enable collection

1. Apply the migration creating `PvpArchiveOpening` and `PvpArchive`.
2. Reuse the server’s existing `UPLOADTHING_TOKEN`. Enable ACL overrides for private uploads. Confirm unsigned access is denied with a synthetic file. Keep archives off the media CDN. Anyone with administrative access to this UploadThing app can also access the archives.
3. Set `PVP_ARCHIVE_ENABLED=true` only on the deployment collecting matches. Collection requires both the explicit flag and a nonempty `UPLOADTHING_TOKEN`.
4. Verify the authenticated `/api/pvp-archive` job runs at minute 17 UTC each hour. Setting the flag to `false` or removing it stops new snapshots and pauses the worker, including retries and queue expiry. On resumption the worker expires overdue rows before processing. The normal battle cleaner runs independently.

Each `players[].id` is the game user ID at battle time. Restrict access to files, queued snapshots and local exports. Account renames and deletion do not automatically rewrite archived IDs. Include these records in retention and deletion procedures.

Only a compressed mechanical snapshot is saved on admission and confirmed lobby changes. There are no additional queries on the action path. Each hour the worker checks up to 96 openings, starting one hour after the fight starts. It requires a continuous terminal replay (up to 500 steps), a matching loadout version and a recorded outcome. It stages gzip JSON Lines in batches up to 512 KiB, then attempts up to 24 uploads or retries. Uploads use private ACLs. A signed read must verify SHA-256, byte length, schema, distinct battle IDs and count before the database releases the staged bytes.

## Check coverage

Track hourly counts of verified battles, deferred openings, failures, stale openings and expired files. Sentry flags snapshot failures, upload or verification errors, openings still incomplete after 48 hours and expiry. Check job execution and backlog age independently. A stopped cron cannot alert on itself.

```sql
SELECT COUNT(*) AS waiting, MIN(createdAt) AS oldest FROM PvpArchiveOpening;
SELECT DATE(createdAt) AS staged_day,
       SUM(IF(verifiedAt IS NOT NULL, battles, 0)) AS verified,
       SUM(IF(verifiedAt IS NULL AND payload IS NOT NULL, battles, 0)) AS pending,
       SUM(IF(verifiedAt IS NULL AND payload IS NULL, battles, 0)) AS expired
FROM PvpArchive GROUP BY staged_day ORDER BY staged_day DESC LIMIT 30;
```

Openings expire after 72 hours. Staged bytes have a separate 72-hour retry budget from staging. The next enabled job discards expired bytes and retains the unverified receipt. Missing snapshots, incomplete settlement and outages can leave gaps. Compare archived volumes with distinct eligible battle IDs while the source history exists. File names include the digest so operators can reconcile orphan uploads after interruptions. Verified files and small receipts have no automatic expiry. Restrict access to both and include them in retention and deletion procedures.

## Export for analysis

From `app/`, use the normal server environment with a read-only database connection and the existing `UPLOADTHING_TOKEN`. Run this command manually. It also works when collection is disabled. Supply a UTC start date and exclusive end date by battle start, and a new path outside the repository.

```sh
bun scripts/export-pvp.ts 2027-01-01 2027-02-01 ~/pvp-january.jsonl
```

The exporter rechecks files, removes duplicate battles, reports unverified counts in overlapping batches and writes owner-only output. Treat the records as identifiable player data. Query the file locally with DuckDB, for example.

```sql
WITH participants AS (
  SELECT mode, battle, unnest(players) AS p
  FROM read_ndjson_auto('pvp-january.jsonl')
)
SELECT mode, p.bloodline, count(DISTINCT p.id) AS players,
       count(DISTINCT battle) AS fights, median(p.level) AS median_level
FROM participants GROUP BY mode, p.bloodline;
```

Separate mode and definition fingerprints before comparing content. Use player and opponent strength, repeated matchups and unique player counts. Compare loadout availability with actual use. `events.actor` and `affected` index the players array from zero. Actor -1 denotes an unrecognized or system actor. Affected players come from observed health changes or effect targets. Pool changes are net changes across the step, which can include residual effects and healing. They do not measure isolated damage from the selected action. Unknown outcomes are null. Avoid treating missing outcomes as losses or raw win rates as causal effects.
