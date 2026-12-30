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

Run `node --test tests/*.mjs` with Node 24 from the project root. The launch tests use synthetic SQLite data and simulated Google responses. They never connect to D1. Deployment never runs the reset. The private page executes the rehearsed SQL only on signed-in, same-origin form submission.

## December 30–31 · before the first real entry

Use the [private launch page](https://the-long-game.jean-rennick.workers.dev/launch-2027) after closing Home tabs and reviewing December test entries. Its button verifies a Drive backup, runs the guarded reset, checks the counts and attributes and verifies a second backup. Reopen the page after any interruption to check the result. After success logging pauses until Toronto midnight January 1.

## Manual D1 fallback only if no reset was recorded

1. Stop adding test entries and let any submissions and background recovery finish. Close Home on all devices. Opening Home can cache Garmin workouts again, so use direct links until January 1. Confirm the D1 target is the-long-game-db. Work before midnight in Toronto, away from scheduled backups.
2. Run [the read-only review](scripts/launch-review.sql) in D1. Review the Journal for anything to keep. The reset removes **all** December test entries and their linked records, including pending or unscored entries. It clears the local December Garmin cache and all workout choices, including standalone skips. It leaves the Garmin account, character profile, credentials and backup settings intact. Stop if any are real, if achievements exist or if an entry or workout falls outside December 2026. If a table is missing, stop and check the schema.
3. Create a new manual backup in [Backup Settings](https://the-long-game.jean-rennick.workers.dev/backup). Record the verified filename and the current D1 Time Travel bookmark. Keep the copy private. See [Recovery](RECOVERY.md) for a local restore check.
4. Only after approval, execute [the preparation SQL](scripts/launch-prepare.sql) on D1. It creates a request table and trigger. If needed, execute the table statement and the entire trigger definition separately. Stop on errors. Check the trigger exists in sqlite_master before continuing.
5. Run the read-only review again. If counts have changed, stop and repeat the backup. The next statement is the actual reset. The trigger only accepts December 30–31, 2026 in Toronto. Replace all four placeholders with the corresponding review results. Never substitute example values.

```sql
INSERT INTO launch_request_2027 (expected_count, expected_last_id, expected_workouts, expected_choices)
VALUES (<entries>, <last_id>, <workouts>, <choices>);
```

6. The insert and trigger changes are one SQLite statement. If it fails, stop and inspect the error. If successful, confirm the review shows zero entries, submissions, workouts, choices, rewards, processed rows, events, retries and achievements. Check the five starting values below. The revision counters advance by one and database ID sequences are preserved.

```sql
SELECT name,rank,level,xp,banked_development,revision FROM attributes ORDER BY name;
```

7. Remove the one-time request table and its attached trigger before taking another backup. Do this also if abandoning a prepared reset after checking it is the expected helper table.

```sql
DROP TABLE launch_request_2027;
```

8. Check [Character](https://the-long-game.jean-rennick.workers.dev/character), [profile](https://the-long-game.jean-rennick.workers.dev/profile), empty [Journal](https://the-long-game.jean-rennick.workers.dev/journal) and [Chronicle](https://the-long-game.jean-rennick.workers.dev/chronicle), zero [LWL](https://the-long-game.jean-rennick.workers.dev/lwl) and the Drive connection. Create a second verified manual backup and record its filename separately. Keep both copies. If any checks fail, pause and consult the recovery guide.

## January 1

After Toronto midnight, confirm LWL shows 2027 and the character still matches. Check Backup Settings for verified monthly and annual runs labelled 2026-12 and 2026 after 12:05 a.m. EST, with a retry at 2:05 a.m. The snapshots reflect data at execution. The two manual copies preserve the exact states before and after reset. Use the first real entry for the final live check. Avoid submitting a second copy if processing is pending.
