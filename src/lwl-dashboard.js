import { DIMENSIONS } from "./lwl.js";

export async function getLwlDashboard(env) {
  const year = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric"
  }).format(new Date());

  const { results } = await env.DB.prepare(`
    SELECT
      dimension,
      SUM(engagement_awarded) AS engagement
    FROM lwl_events
    WHERE character_id = 1
      AND activity_date >= ?
      AND activity_date < ?
    GROUP BY dimension
  `).bind(
    `${year}-01-01`,
    `${Number(year) + 1}-01-01`
  ).all();

  const scores = DIMENSIONS.map(dimension => {
    const row = results.find(
      r => r.dimension === dimension
    );

    return {
      dimension,
      engagement: Math.min(
        50,
        (row?.engagement || 0) / 1000
      )
    };
  });

  return { year, scores };
}

export function renderLwlDashboard(data) {
  const rows = data.scores.map(score => `
    <div class="lwl-dimension">
      <div class="lwl-label">
        <span>${score.dimension}</span>
        <span>
          ${score.engagement.toFixed(2)} / 50
        </span>
      </div>
      <div class="lwl-track">
        <div class="lwl-fill"
          style="width:${score.engagement / 50 * 100}%">
        </div>
      </div>
    </div>
  `).join("");

  return `
    <section class="lwl-panel">
      <h2>Life Well Lived</h2>
      <p class="lwl-year">${data.year}</p>
      <p class="lwl-caption">
        Engagement
      </p>
      ${rows}
    </section>
  `;
}

export const LWL_CSS = `
  .lwl-panel {
    margin-top: 24px;
    padding: 20px;
    border: 1px solid #49433d;
    border-radius: 12px;
    background: #20252d;
  }

  .lwl-panel h2 {
    color: #cda77c;
    margin: 0;
    text-align: center;
  }

  .lwl-year {
    text-align: center;
    color: #a7adb7;
    margin: 6px 0 20px;
  }

  .lwl-caption {
    color: #a7adb7;
    font-size: 0.8rem;
  }

  .lwl-dimension {
    margin: 14px 0;
  }

  .lwl-label {
    display: flex;
    justify-content: space-between;
    font-size: 0.9rem;
    color: #c5ced8;
    margin-bottom: 6px;
  }

  .lwl-track {
    height: 6px;
    background: #343943;
    border-radius: 4px;
    overflow: hidden;
  }

  .lwl-fill {
    height: 100%;
    background: #80b5a0;
    border-radius: 4px;
  }
`;
