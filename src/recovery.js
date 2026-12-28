import { interpretActivity } from "./ai.js";
import { processRewards } from "./reward-store.js";

// Claim before making a billable request. Even an interrupted Worker
// consumes an attempt. The reward stage has its own independent budget.
const MAX_ATTEMPTS = 3;
const BACKOFF = [300, 1800, 7200];
const GRACE_SECONDS = 90;

async function claim(env, id, stage) {
  const row = await env.DB.prepare(`
    INSERT INTO activity_retries (activity_id, stage, attempts, retry_after)
    SELECT id, status, 1, unixepoch() + ?
    FROM activity_log
    WHERE id = ? AND character_id = 1 AND status = ?
    ON CONFLICT(activity_id, stage) DO UPDATE SET
      attempts = attempts + 1,
      retry_after = unixepoch() + CASE WHEN attempts = 1 THEN ? ELSE ? END
    WHERE attempts < ? AND retry_after <= unixepoch()
    RETURNING attempts
  `).bind(BACKOFF[0], id, stage, BACKOFF[1], BACKOFF[2], MAX_ATTEMPTS).first();
  return row?.attempts;
}

export async function recoverSavedEntry(env) {
  // Avoid DDL on normal opens. The grace period lets live submissions finish.
  const ready = await env.DB.prepare(`
    SELECT 1 FROM activity_log
    WHERE character_id = 1 AND status IN ('pending', 'interpreted')
      AND created_at <= datetime('now', ?)
    LIMIT 1
  `).bind("-" + GRACE_SECONDS + " seconds").first();
  if (!ready) return;

  await env.DB.prepare(`
    CREATE TABLE IF NOT EXISTS activity_retries (
      activity_id INTEGER NOT NULL REFERENCES activity_log(id) ON DELETE CASCADE,
      stage TEXT NOT NULL,
      attempts INTEGER NOT NULL,
      retry_after INTEGER NOT NULL,
      PRIMARY KEY (activity_id, stage)
    )
  `).run();

  const entry = await env.DB.prepare(`
    SELECT a.id, a.original_input, a.status, a.activity_date
    FROM activity_log a
    LEFT JOIN activity_retries r
      ON r.activity_id = a.id AND r.stage = a.status
    WHERE a.character_id = 1 AND a.status IN ('pending', 'interpreted')
      AND a.created_at <= datetime('now', ?)
      AND (r.activity_id IS NULL OR
           (r.attempts < ? AND r.retry_after <= unixepoch()))
    ORDER BY COALESCE(r.attempts, 0), a.id
    LIMIT 1
  `).bind("-" + GRACE_SECONDS + " seconds", MAX_ATTEMPTS).first();
  if (!entry) return;

  let stage = entry.status;
  let attempt;
  try {
    if (stage === "pending") {
      attempt = await claim(env, entry.id, stage);
      if (!attempt) return;
      const interpretation = await interpretActivity(
        entry.original_input, env, AbortSignal.timeout(20000), entry.activity_date
      );
      const saved = await env.DB.prepare(`
        UPDATE activity_log SET interpreted_data = ?, status = 'interpreted'
        WHERE id = ? AND status = 'pending' AND character_id = 1
      `).bind(JSON.stringify(interpretation), entry.id).run();
      if (!saved.meta.changes) return;
      stage = "interpreted";
    }

    attempt = await claim(env, entry.id, stage);
    if (!attempt) return;
    await processRewards(entry.id, env);
    console.info("Recovered activity", entry.id);
  } catch {
    // Never log journal text or provider responses.
    console.warn("Activity recovery failed", entry.id, stage, attempt,
      attempt === MAX_ATTEMPTS ? "retry limit reached" : "retry deferred");
  }
}
