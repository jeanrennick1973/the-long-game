import { DEVELOPMENT_REQUIRED } from "./rewards.js";
import { ROMAN, RANK_COLORS } from "./character.js";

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

const messages = {
  level: [
    "A little more than you could do before.",
    "The quiet days count, too.",
    "One more step along the way.",
    "Turns out “just a little” is cumulative.",
    "The progress bar has finally admitted it.",
    "Well, that escalated gradually.",
    "A small matter of doing it over and over again.",
    "You’re getting rather good at this. Try to look surprised.",
    "You’ve earned a moment to admire the view.",
    "Somewhere along the way, this got easier."
  ],
  attribute: [
    "A new rank, built one ordinary day at a time.",
    "What once took effort is becoming second nature.",
    "A good moment to look back at how far you’ve come.",
    "You’ve made a habit of surprising yourself.",
    "So much for “just dabbling.”",
    "You may now casually refer to this as experience.",
    "Your application for promotion has been approved. Please supply your own cake.",
    "The committee was unanimous. Admittedly, it’s a small committee.",
    "An impressive amount of work for someone who was just going to give it a try.",
    "This one took time. It shows."
  ],
  character: [
    "Three different parts of your life brought you here. Take a moment for that.",
    "Look how far you’ve come in more than one direction.",
    "A whole collection of ordinary days made this one worth remembering.",
    "Apparently, all those days you showed up actually counted.",
    "You’ve managed to get older and level up at the same time. Very efficient.",
    "The ceremony will be brief. You’re the guest of honour and the entire planning committee.",
    "Your new rank comes with all the privileges of your old rank, plus a shinier shield.",
    "Three attributes. One promotion. Somehow still responsible for your own laundry.",
    "You took the long way here. The view is worth it.",
    "A good day to remember where you started."
  ]
};

// Pick a repeatable line for this entry, including receipts saved before this feature.
function message(kind, id, label) {
  let seed = 0;
  for (const char of [kind, label, id].join("|")) {
    seed = Math.imul(seed ^ char.charCodeAt(0), 16777619);
  }
  const lines = messages[kind];
  return lines[(seed >>> 0) % lines.length];
}

function tint(rank) {
  return Object.hasOwn(RANK_COLORS, rank) ? RANK_COLORS[rank] : "#e0bf99";
}

function ceremony(rank, id) {
  return `
    <div class="award-event promotion" style="color:${tint(rank)}">
      <svg viewBox="0 0 80 96" fill="none"
         stroke="currentColor"
         aria-hidden="true">
      <path d="M40 5 L72 17 V47 Q72 73 40 90 Q8 73 8 47 V17 Z"
        stroke-width="2"/>
      <path d="M40 16 L61 25 V47 Q61 65 40 78 Q19 65 19 47 V25 Z"
        stroke-width="1"/>
      <path d="M40 29 V64 M27 43 H53"
        stroke-width="2"/>
    </svg>
      <small>✦ Character rank up ✦</small>
      <div class="promotion-title">${text(rank)}</div>
      <div class="award-line">${message("character", id, rank)}</div>
    </div>`;
}

export function renderReceipt(receipt, id = 0) {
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

  // Give the biggest achievement the last word.
  const focus = advancements.findIndex(a => a.from.rank !== a.to.rank);
  const levels = advancements.map(({ attribute, from, to }, index) => {
    const rankUp = from.rank !== to.rank;
    const label = attribute + " · " + to.rank + " " + ROMAN[to.level];
    const showLine = !promotion && index === Math.max(0, focus);
    return `
      <div class="award-event advancement" style="color:${tint(to.rank)}">
        <small>✦ ${rankUp ? "Attribute rank up" : "Level up"}</small>
        <div class="${rankUp ? "rank-title" : "level-title"}">${text(label)}</div>
        ${showLine ? `<div class="award-line">${message(rankUp ? "attribute" : "level", id, label)}</div>` : ""}
      </div>`;
  }).join("");

  const quests = (receipt.quests || []).map(q => `
    <div class="award-event">
      <small>✦ Quest completed</small>
      <div class="level-title">${text(q.title)}</div>
    </div>`).join("");

  if (!rows && !milestones && !quests && !levels && !promotion) return recorded;
  return `
    <section class="award-notice" role="status">
      <h2>✦ Entry recorded</h2>
      ${rows}
      ${milestones}
      ${quests}
      ${levels}
      ${promotion ? ceremony(promotion, id) : ""}
    </section>`;
}

export async function rewardNotice(env, id) {
  if (!/^[1-9][0-9]*$/.test(id) || !Number.isSafeInteger(Number(id))) return "";
  try {
    const row = await env.DB.prepare(`
      SELECT status, json_extract(interpreted_data, '$.receipt') AS receipt
      FROM activity_log
      WHERE id = ? AND character_id = 1
    `).bind(Number(id)).first();
    if (!row) return "";
    if (row.status === "pending" || row.status === "interpreted") {
      const step = row.status === "pending" ? "Interpretation" : "Rewards";
      return `<p class="submission-notice" role="status">Saved in your Journal.
        ${step} pending. No need to resubmit.</p>`;
    }
    return row.receipt ? renderReceipt(JSON.parse(row.receipt), id) : recorded;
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
  .advancement .level-title { font-size: 1.15rem; }
  .advancement .rank-title { font-size: 1.4rem; }
  .award-line {
    max-width: 32ch;
    margin: .5rem auto 0;
    color: #d3d6dd;
    font-style: italic;
  }
  .promotion {
    padding: 20px 0 8px;
    background: radial-gradient(ellipse at 50% 32%, #ffffff0e, transparent 70%);
  }
  .promotion svg {
    display: block;
    width: 56px;
    height: 67px;
    margin: 0 auto 14px;
    filter: drop-shadow(0 0 7px currentColor);
  }
  .promotion-title {
    font-size: clamp(1.6rem, 8vw, 2.25rem);
    letter-spacing: .12em;
    text-transform: uppercase;
  }
  @media (prefers-reduced-motion: no-preference) {
    .promotion svg { animation: shield-rise 1s ease-out; }
    @keyframes shield-rise {
      from { opacity: .3; transform: translateY(6px) scale(.9); }
      65% { filter: drop-shadow(0 0 14px currentColor); }
    }
  }
`;
