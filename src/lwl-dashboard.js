import {
  DIMENSIONS,
  calculateDimensionScore
} from "./lwl.js";

export async function getLwlDashboard(env) {
  const year = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric"
  }).format(new Date());

  const { results } = await env.DB.prepare(`
    SELECT
      dimension,
      category,
      subcategory,
      engagement_awarded,
      highlight_points,
      rule_version
    FROM lwl_events
    WHERE character_id = 1
      AND activity_date >= ?
      AND activity_date < ?
  `).bind(
    \`${year}-01-01\`,
    \`${Number(year) + 1}-01-01\`
  ).all();

  const events = results.map(event => ({
    ...event,
    category:
      event.rule_version === "0.1"
        ? null
        : event.category,
    subcategory:
      event.rule_version === "0.1"
        ? null
        : event.subcategory,
    engagement_awarded:
      Number(event.engagement_awarded || 0),
    highlight_points:
      Number(event.highlight_points || 0)
  }));

  const scores = DIMENSIONS.map(dimension =>
    calculateDimensionScore(dimension, events)
  );

  return { year, scores };
}

export function renderLwlDashboard(data) {
  const rows = data.scores.map(score => `
    <div class="lwl-dimension">
      <div class="lwl-label">
        <span>${score.dimension}</span>
        <span class="lwl-total">
          ${score.total.toFixed(2)} / 100
        </span>
      </div>

      <div class="lwl-track">
        <div class="lwl-fill"
          style="width:${score.total}%">
        </div>
      </div>

      <div class="lwl-components">
        <div>
          <span class="lwl-component-name">
            Engagement
          </span>
          <span class="lwl-component-value">
            ${score.engagement.toFixed(2)} / 50
          </span>
        </div>

        <div>
          <span class="lwl-component-name">
            Variety
          </span>
          <span class="lwl-component-value">
            ${score.variety.toFixed(2)} / 30
          </span>
        </div>

        <div>
          <span class="lwl-component-name">
            Highlights
          </span>
          <span class="lwl-component-value">
            ${score.highlights.toFixed(2)} / 20
          </span>
        </div>
      </div>
    </div>
  `).join("");

  return `
    <section class="lwl-panel">
      <h2>Life Well Lived</h2>
      <p class="lwl-year">${data.year}</p>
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
    margin: 6px 0 24px;
  }

  .lwl-dimension {
    margin: 20px 0;
    padding-bottom: 16px;
    border-bottom: 1px solid #343943;
  }

  .lwl-dimension:last-child {
    margin-bottom: 0;
    padding-bottom: 0;
    border-bottom: none;
  }

  .lwl-label {
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 1rem;
    color: #d6dce4;
    margin-bottom: 8px;
  }

  .lwl-total {
    color: #cda77c;
    font-weight: 600;
  }

  .lwl-track {
    height: 7px;
    background: #343943;
    border-radius: 4px;
    overflow: hidden;
  }

  .lwl-fill {
    height: 100%;
    background: #80b5a0;
    border-radius: 4px;
  }

  .lwl-components {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    gap: 6px;
    margin-top: 10px;
  }

  .lwl-components > div {
    display: flex;
    flex-direction: column;
    text-align: center;
    gap: 4px;
  }

  .lwl-component-name {
    font-size: 0.73rem;
    color: #a7adb7;
  }

  .lwl-component-value {
    font-size: 0.8rem;
    color: #c5ced8;
  }
`;
