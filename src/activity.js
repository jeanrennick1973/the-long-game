import { interpretActivity } from "./ai.js";
import { processRewards } from "./reward-store.js";

export function renderActivityForm() {
  return `
    <section class="activity-panel">
      <h2>Log Activity</h2>

      <form method="POST" action="/activity">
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
      </form>
    </section>
  `;
}

export async function submitActivity(request, env) {
  const form = await request.formData();
  const input = form.get("activity");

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

  const saved = await env.DB.prepare(`
    INSERT INTO activity_log
      (character_id, activity_date, original_input, status)
    VALUES (?, ?, ?, ?)
  `).bind(
    1,
    activityDate,
    input.trim(),
    "pending"
  ).run();

  const activityId = saved.meta.last_row_id;

  try {
    const interpretation = await interpretActivity(
      input.trim(), env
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
    if (update.meta.changes === 0) {
      return new Response(null, {
        status: 303,
        headers: { Location: "/", "Cache-Control": "no-store" }
      });
    }

  } catch (error) {
    console.error("AI interpretation failed:", error.message);

    return new Response(null, {
      status: 303,
      headers: {
        Location: "/?submitted=pending",
        "Cache-Control": "no-store"
      }
    });
  }

  try {
    await processRewards(activityId, env);
  } catch (error) {
    console.error("Reward processing failed:", error.message);

    return new Response(null, {
      status: 303,
      headers: {
        Location: "/?submitted=interpreted",
        "Cache-Control": "no-store"
      }
    });
  }

  return new Response(null, {
    status: 303,
    headers: {
      Location: "/?submitted=1&entry=" + activityId,
      "Cache-Control": "no-store"
    }
  });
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

  .submission-notice {
    color: #80b5a0;
    font-size: 14px;
    margin-top: 20px;
  }
`;
