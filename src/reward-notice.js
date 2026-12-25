import { DEVELOPMENT_REQUIRED } from "./rewards.js";
import { ROMAN } from "./character.js";

const recorded = '<p class="submission-notice" role="status">Entry recorded.</p>';

function text(value) {
  return String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function gain({ xp, units }) {
  const parts = [];
  if (xp > 0) parts.push("+" + xp.toLocaleString("en-CA") + " XP");
  if (units > 0) parts.push("+" + (units * 100 / DEVELOPMENT_REQUIRED) + "% Development");
  return parts.join(" · ");
}

export function renderReceipt(receipt) {
  if (!receipt) return recorded;
  const { ordinary, bonuses, advancements, promotion } = receipt;
  const rows = ordinary.filter(gain).map(r => `
    <div class="award-row">
      <span>${text(r.attribute)}</span><strong>${gain(r)}</strong>
    </div>`).join("");

  const milestones = bonuses.map(b => `
    <div class="award-event">
      <small>◇ Milestone unlocked · ${text(b.attribute)}</small>
      <div>${text(b.label)}</div>
      <strong>${gain(b)}</strong>
    </div>`).join("");

  const levels = advancements.map(({ attribute, from, to }) => `
    <div class="award-event">
      <small>✦ ${from.rank === to.rank ? "Level up" : "Attribute rank up"}</small>
      <div>${text(attribute)} · ${text(to.rank)} ${ROMAN[to.level]}</div>
    </div>`).join("");

  if (!rows && !milestones && !levels && !promotion) return recorded;
  return `
    <section class="award-notice" role="status">
      <h2>✦ Entry recorded</h2>
      ${rows}
      ${milestones}
      ${levels}
      ${promotion ? `<div class="award-event">
        <small>✦ Character rank up</small>
        <div>${text(promotion)} Rank</div>
      </div>` : ""}
    </section>`;
}

export async function rewardNotice(env, id) {
  if (!/^[1-9][0-9]*$/.test(id) || !Number.isSafeInteger(Number(id))) return recorded;
  try {
    const row = await env.DB.prepare(`
      SELECT json_extract(interpreted_data, '$.receipt') AS receipt
      FROM activity_log
      WHERE id = ? AND character_id = 1 AND status = 'rewarded'
    `).bind(Number(id)).first();
    return row?.receipt ? renderReceipt(JSON.parse(row.receipt)) : recorded;
  } catch {
    // A display issue must never invite a second submission.
    console.error("Could not display saved reward receipt.");
    return recorded;
  }
}

export const NOTICE_CSS = `
  .award-notice {
    background: linear-gradient(145deg, #292d34, #20252d);
    border: 1px solid #776047;
    border-radius: 12px;
    padding: 16px;
    color: #e0e2e6;
    overflow-wrap: anywhere;
    line-height: 1.45;
  }
  .award-notice h2 {
    margin: 0;
    font-size: 1.15rem;
    font-weight: normal;
    color: #e0bf99;
  }
  .award-row {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    gap: 2px 8px;
    margin-top: 10px;
    font-size: .95rem;
  }
  .award-notice strong {
    font-weight: normal;
    font-size: .88rem;
    color: #9cd4bc;
  }
  .award-event {
    border-top: 1px solid #51483e;
    margin-top: 13px;
    padding-top: 12px;
  }
  .award-event small {
    color: #deb886;
    display: block;
    margin-bottom: 4px;
    letter-spacing: .04em;
  }
`;
