# January 1, 2027 launch

The starting character is Bronze, level 53. Each attribute has zero XP and zero banked development.

| Attribute | Rank | Level |
| --- | --- | --- |
| Vitality | Bronze | III |
| Knowledge | Bronze | V |
| Creativity | Bronze | VII |
| Spirit | Bronze | I |
| Connection | Iron | VIII |

## Rehearsal

Run `node --test tests/*.mjs` with Node 24 from the project root. The launch tests use synthetic SQLite data and simulated Google responses. They never connect to D1. The preparation SQL is outside the Worker and is never run on deployment.

## December 31 only · before the first real entry

1. Stop adding test entries and close Home so background recovery can finish. Confirm the D1 target is the-long-game-db. Work before midnight in Toronto, away from scheduled backups.
2. Run [the read-only review](scripts/launch-review.sql) in D1. Review the Journal for anything to keep. The reset removes **all** December test entries and their linked records, including pending or unscored entries. Stop if any are real, if achievements exist or if any date falls outside December 2026.
3. Create a new manual backup in [Backup Settings](https://the-long-game.jean-rennick.workers.dev/backup). Record the verified filename and the current D1 Time Travel bookmark. Keep the copy private. See [Recovery](RECOVERY.md) for a local restore check.
4. Only after approval, execute [the preparation SQL](scripts/launch-prepare.sql) on D1. It creates a request table and trigger. If needed, execute the table statement and the entire trigger definition separately. Stop on errors. Check the trigger exists in sqlite_master before continuing.
5. Run the read-only review again. If counts have changed, stop and repeat the backup. The next statement is the actual reset. Replace the two placeholders with the reviewed entries and last_id. Never substitute example values.

```sql
INSERT INTO launch_request_2027 (expected_count, expected_last_id)
VALUES (<entries>, <last_id>);
```

6. The insert and trigger changes are one SQLite statement. If it fails, stop and inspect the error. If successful, confirm the review shows zero entries, rewards, processed rows, events, retries and achievements. Check the five starting values below. The revision counters advance by one and database ID sequences are preserved.

```sql
SELECT name,rank,level,xp,banked_development,revision FROM attributes ORDER BY name;
```

7. Remove the one-time request table and its attached trigger before taking another backup. Do this also if abandoning a prepared reset after checking it is the expected helper table.

```sql
DROP TABLE launch_request_2027;
```

8. Check Character, empty Journal and Chronicle, zero LWL and the Drive connection. Create a second verified manual backup and record its filename separately. Keep both copies. If any checks fail, pause and consult the recovery guide.

## January 1

After Toronto midnight, confirm LWL shows 2027 and the character still matches. Check Backup Settings for verified monthly and annual runs labelled 2026-12 and 2026 after 12:05 a.m. EST, with a retry at 2:05 a.m. The snapshots reflect data at execution. The two manual copies preserve the exact states before and after reset. Use the first real entry for the final live check. Avoid submitting a second copy if processing is pending.
