import { interpretActivity } from "./ai.js";
import { processRewards } from "./reward-store.js";

export function renderActivityForm() {
  return `
    <section class="activity-panel">
      <h2>Log Activity</h2>

      <form id="entry-form" method="POST" action="/activity">
        <input type="hidden" name="submission" value="${crypto.randomUUID()}">
        <textarea
          name="activity"
          placeholder="What did you do today?"
          rows="5"
          maxlength="10000"
          required
        ></textarea>

        <button type="submit">
          Submit Activity
        </button>
        <p id="entry-status" role="status" aria-live="polite"></p>
      </form>
      <script src="/entry.js" defer></script>
    </section>
  `;
}

function confirmed(request, id, status) {
  const submitted = status === "rewarded" ? "1" : status === "interpreted" ? status : "pending";
  const location = "/?submitted=" + submitted + "&entry=" + id;
  const headers = { "Cache-Control": "no-store" };
  if (request.headers.get("Accept") === "application/json") {
    return Response.json({ location }, { headers });
  }
  return new Response(null, { status:303, headers:{ ...headers, Location:location } });
}

async function previous(request, db, key, input) {
  const row = await db.prepare(`
    SELECT a.id, a.status, a.original_input FROM submission_keys s
    JOIN activity_log a ON a.id=s.activity_id
    WHERE s.token=? AND a.character_id=1
  `).bind(key).first();
  if (!row) throw new Error("Submission lookup failed");
  if (row.original_input !== input) {
    return new Response("The earlier entry was saved. Review the Journal before submitting changed text.", {
      status:409, headers:{"Cache-Control":"no-store"}
    });
  }
  return confirmed(request,row.id,row.status);
}

export async function submitActivity(request, env) {
  const form = await request.formData();
  const input = form.get("activity");
  const key = form.get("submission");
  if (typeof key !== "string" ||
      !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(key)) {
    return new Response("Copy your entry, reload Home and try again.", {status:400});
  }

  if (
    typeof input !== "string" ||
    !input.trim() ||
    input.length > 10000
  ) {
    return new Response("Invalid activity.", {
      status: 400
    });
  }

  const date = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const part = type =>
    date.find(p => p.type === type).value;

  const activityDate =
    part("year") + "-" +
    part("month") + "-" +
    part("day");

  const db = env.DB;
  await db.prepare(`CREATE TABLE IF NOT EXISTS submission_keys (
    token TEXT PRIMARY KEY NOT NULL,
    activity_id INTEGER NOT NULL UNIQUE REFERENCES activity_log(id) ON DELETE CASCADE
  )`).run();

  // D1 serializes this batch. Only a new key inserts a log row. Its generated
  // integer primary key is the largest ID before the next writer can run.
  const [saved] = await db.batch([
    db.prepare(`INSERT INTO activity_log
      (character_id,activity_date,original_input,status)
      SELECT 1, ?, ?, 'pending'
      WHERE NOT EXISTS (SELECT 1 FROM submission_keys WHERE token=?)`)
      .bind(activityDate,input.trim(),key),
    db.prepare(`INSERT INTO submission_keys(token,activity_id)
      SELECT ?, (SELECT max(id) FROM activity_log)
      WHERE NOT EXISTS (SELECT 1 FROM submission_keys WHERE token=?)`)
      .bind(key,key)
  ]);
  if (!saved.meta.changes) return previous(request,db,key,input.trim());
  const activityId = saved.meta.last_row_id;

  try {
    const interpretation = await interpretActivity(
      input.trim(), env, undefined, activityDate
    );

    const update = await env.DB.prepare(`
      UPDATE activity_log
      SET interpreted_data = ?, status = 'interpreted'
      WHERE id = ? AND status = 'pending'
    `).bind(
      JSON.stringify(interpretation),
      activityId
    ).run();

    // A slow initial request must never overwrite a recovered entry.
    if (update.meta.changes === 0) return previous(request,db,key,input.trim());
  } catch {
    console.error("AI interpretation failed for entry", activityId);
    return confirmed(request,activityId,"pending");
  }

  try {
    await processRewards(activityId, env);
  } catch {
    console.error("Rewards pending for entry", activityId);
    return confirmed(request,activityId,"interpreted");
  }
  return confirmed(request,activityId,"rewarded");
}

export const ACTIVITY_CSS = `
  .activity-panel {
    margin-top: 24px;
    padding: 20px;
    border: 1px solid #49433d;
    border-radius: 12px;
    background: #20252d;
  }

  .activity-panel h2 {
    margin: 0 0 18px;
    font-size: 20px;
    font-weight: normal;
  }

  .activity-panel textarea {
    display: block;
    width: 100%;
    padding: 12px;
    background: #181c24;
    color: #e0e2e6;
    border: 1px solid #49433d;
    border-radius: 8px;
    font-family: inherit;
    font-size: 16px;
    line-height: 1.5;
    resize: vertical;
  }

  .activity-panel textarea::placeholder {
    color: #9299a4;
  }

  #entry-status:empty { display:none; }
  #entry-status { margin: 14px 0 0; font-size:.94rem; }
  #entry-form button:disabled { cursor:wait; opacity:.9; }
  #entry-form button:disabled::before {
    content:"✦"; display:inline-block; margin-right:.5em;
  }
  @media (prefers-reduced-motion:no-preference) {
    #entry-form button:disabled::before { animation:entry-pulse 1s ease-in-out infinite alternate; }
    @keyframes entry-pulse { to { opacity:.3; transform:scale(.75); } }
  }

  .submission-notice {
    color: #80b5a0;
    font-size: 14px;
    margin-top: 20px;
  }
`;
