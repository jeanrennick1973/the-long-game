# The Long Game recovery guide

**For a drill, stop after the local check.** A verified upload means the bytes matched at upload time. Only a restore test exercises the SQL.

## Before changing anything

1. Stop submitting entries. Close Home because opening it can retry unfinished entries. Avoid the scheduled runs at 05:05 and 07:05 UTC. Pause the trigger during extended recovery and restore it afterwards.
2. Record the incident time with its Toronto UTC offset. Preserve newer entries separately. A database rollback affects every table and can lose later progress. For one incorrect entry, avoid a full rollback if possible.
3. If available, use [Backup Settings](https://the-long-game.jean-rennick.workers.dev/backup) to save a separate manual copy of the current state. Keep the last known good copy too. Keep SQL files private and outside Git.
4. From a project checkout with Wrangler authenticated to the correct Cloudflare account, record the current bookmark.

```sh
npx wrangler d1 time-travel info the-long-game-db
```

## Check a Drive backup locally

Open Google Drive → The Long Game — Backups. Choose a trusted SQL file from Manual, Weekly, Monthly or Annual from before the incident. Check its actual creation time. Scheduled names indicate the period that ended and the snapshot runs after midnight. Manual filenames use UTC.

With Node 24, run this from the repository, substituting the downloaded file path.

```sh
node scripts/check-backup.mjs "/path/to/backup.sql"
```

The checker executes SQL in memory. Only run it on your own trusted exports. Compare the five attributes, dates and counts with your records. For scheduled files you can compare the printed SHA-256 with the matching digest in the original D1 console.

```sql
SELECT kind, period, digest FROM backup_runs WHERE status='verified' ORDER BY started DESC;
```

Stop on errors, a mismatched digest or unexpected totals. Try an earlier copy. A passing check cannot detect every missing record.

## Recent widespread damage

Use [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) within the available history. In Cloudflare select D1 → the-long-game-db → Time Travel. Choose a point just before the incident. Verify the timezone, database and impact on later entries before confirming. Save the pre-restore bookmark Cloudflare returns so you can reverse the restore within the available window. If the database binding has changed, use the current production database name instead.

## Older damage or database loss

Use a checked Drive export. Create a fresh empty D1 database with a unique name in the same account. Keep production untouched. Replace the example name below with the new name. Decline any automatic binding change during creation.

```sh
npx wrangler d1 create tlg-recovery-example
npx wrangler d1 execute tlg-recovery-example --remote --file="/path/to/backup.sql"
```

If the [import](https://developers.cloudflare.com/d1/best-practices/import-export-data/) fails, stop and investigate. Use a fresh empty target for another attempt. In the new database console run these checks individually.

```sql
PRAGMA foreign_key_check;
SELECT name,rank,level,xp,banked_development FROM attributes ORDER BY name;
SELECT count(*),max(activity_date) FROM activity_log;
SELECT count(*) FROM reward_log;
SELECT count(*) FROM lwl_events;
```

Expect no foreign key violations and totals matching the local check. Confirm the schema matches the deployed code. Only after approval, record the old binding and update database_name and database_id for DB in wrangler.toml to the verified replacement. Deploy and confirm the live binding. Keep the old database for rollback. To revert, restore the previous binding and redeploy before accepting new entries.

## After recovery

- Check Character, Journal, Chronicle and LWL against known entries. Review unfinished entries before visiting Home. Reconcile later entries carefully to avoid duplicate rewards.
- Drive SQL exports exclude backup_auth and backup_runs. After a Drive restore, reconnect Google Drive in Backup Settings. Prior files remain in Drive but the new database has no retention history for those files. After Time Travel, verify the connection and check for duplicate scheduled copies.
- Confirm Worker secrets are still configured, restore the scheduled trigger if paused, make a new manual backup and check the next scheduled result. Never paste credentials or private journal exports into GitHub.
