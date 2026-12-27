import { RANKS, XP_REQUIRED, DEVELOPMENT_REQUIRED } from "./rewards.js";

export const RANK_COLORS = {
  Iron: "#a7adb7",
  Bronze: "#cda77c",
  Silver: "#c5ced8",
  Gold: "#e2c36d",
  Diamond: "#a8d9ed"
};

const ATTRIBUTE_COLORS = {
  Vitality: "#bd7771",
  Knowledge: "#7e9ecb",
  Creativity: "#b395d0",
  Spirit: "#d0bc7c",
  Connection: "#80b5a0"
};

const ATTRIBUTE_ORDER = [
  "Vitality",
  "Knowledge",
  "Creativity",
  "Spirit",
  "Connection"
];

export const ROMAN = [
  "0", "I", "II", "III", "IV",
  "V", "VI", "VII", "VIII", "IX"
];

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[c]);
}

function characterAge(birthDate) {
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Toronto",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(new Date());

  const part = type =>
    Number(today.find(p => p.type === type).value);

  const [year, month, day] =
    birthDate.split("-").map(Number);

  let age = part("year") - year;

  if (
    part("month") < month ||
    (part("month") === month && part("day") < day)
  ) {
    age--;
  }

  return age;
}

export function characterRank(attributes) {
  const ranks = attributes
    .map(a => RANKS.indexOf(a.rank))
    .sort((a, b) => b - a);

  return RANKS[ranks[2]] || "Iron";
}

export async function getCharacter(env) {
  const character = await env.DB.prepare(
    "SELECT * FROM character WHERE id = 1"
  ).first();

  if (!character) {
    throw new Error("Character not initialized.");
  }

  const { results } = await env.DB.prepare(
    "SELECT * FROM attributes WHERE character_id = ?"
  ).bind(character.id).all();

  const attributes = results.sort(
    (a, b) =>
      ATTRIBUTE_ORDER.indexOf(a.name) -
      ATTRIBUTE_ORDER.indexOf(b.name)
  );

  if (
    attributes.length !== 5 ||
    !ATTRIBUTE_ORDER.every(name =>
      attributes.some(a => a.name === name)
    )
  ) {
    throw new Error("Character attributes incomplete.");
  }

  return {
    ...character,
    age: characterAge(character.birth_date),
    rank: characterRank(attributes),
    attributes
  };
}

function renderAttribute(attribute) {
  const required = XP_REQUIRED[attribute.rank];
  const xp = Math.max(0, attribute.xp);
  const units = Math.max(0, attribute.banked_development ?? 0);
  const development = units * 100 / DEVELOPMENT_REQUIRED;
  const maxed = attribute.rank === "Diamond" && attribute.level === 9;

  const color = ATTRIBUTE_COLORS[attribute.name];
  const rankColor = RANK_COLORS[attribute.rank];

  return `
    <div class="attribute">
      <div class="attribute-heading">
        <span style="color:${color}">
          ${escapeHtml(attribute.name)}
        </span>
        <span style="color:${rankColor}">
          ${escapeHtml(attribute.rank)}
          ${ROMAN[attribute.level]}
        </span>
      </div>

      ${maxed ? '<div class="attribute-details">Maximum level</div>' : `
        <div class="attribute-details">
          <span>XP</span>
          <span>${xp.toLocaleString("en-CA")} / ${required.toLocaleString("en-CA")}</span>
        </div>
        <div class="xp-track" aria-hidden="true">
          <div class="xp-fill" style="width:${Math.min(100, xp / required * 100)}%;background:${color}"></div>
        </div>

        <div class="attribute-details">
          <span>Development</span>
          <span>${development.toLocaleString("en-CA")}%${development > 100 ? " banked" : ""}</span>
        </div>
        <div class="xp-track" aria-hidden="true">
          <div class="xp-fill" style="width:${Math.min(100, development)}%;background:${color}"></div>
        </div>
      `}
    </div>
  `;
}

export function renderCharacter(character) {
  const color = RANK_COLORS[character.rank];

  return `
    <section class="character-sheet">
      <div class="character-header">
        <h2>${escapeHtml(character.name)}</h2>

        <div class="character-rank"
             style="color:${color}">
          ${escapeHtml(character.rank)} Rank
        </div>

        <div class="character-level">
          Level ${character.age}
        </div>
      </div>

      <p class="progress-note">Each level takes both XP and 100% development. Extra progress carries over.</p>
      <div class="attributes">
        ${character.attributes.map(renderAttribute).join("")}
      </div>
    </section>
  `;
}

export const CHARACTER_CSS = `
  .character-sheet {
    margin-top: 28px;
    padding: 24px 20px;
    border: 1px solid #49433d;
    border-radius: 12px;
    background: #20252d;
  }

  .character-header {
    padding-bottom: 22px;
    border-bottom: 1px solid #3a404a;
  }

  .character-header h2 {
    margin: 0 0 10px;
    font-size: 30px;
    font-weight: normal;
    letter-spacing: 0.08em;
  }

  .character-rank {
    font-size: 20px;
  }

  .character-level {
    color: #a7adb7;
    margin-top: 8px;
    font-size: 14px;
  }

  .progress-note { font-size: 13px; margin: 16px 0; }

  .attributes {
    margin-top: 24px;
  }

  .attribute {
    margin-bottom: 24px;
    text-align: left;
  }

  .attribute:last-child {
    margin-bottom: 0;
  }

  .attribute-heading {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    font-size: 17px;
    margin-bottom: 10px;
  }

  .xp-track {
    height: 6px;
    border-radius: 4px;
    background: #343943;
    overflow: hidden;
  }

  .xp-fill {
    height: 100%;
    border-radius: 4px;
  }

  .attribute-details {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    margin: 9px 0 5px;
    font-size: 13px;
    font-variant-numeric: tabular-nums;
    color: #a7adb7;
  }
`;
