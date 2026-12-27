export const RANKS = [
  "Iron", "Bronze", "Silver", "Gold", "Diamond"
];

export const XP_REQUIRED = {
  Iron: 1000,
  Bronze: 2000,
  Silver: 4000,
  Gold: 8000,
  Diamond: 16000
};

export const XP_VALUES = {
  routine: 10,
  substantial: 25,
  minor_achievement: 50,
  exploration: 75,
  development: 150,
  major: 350,
  exceptional: 750
};

export const DEVELOPMENT_REQUIRED = 20;

const DEVELOPMENT_UNITS = new Map([
  ["practice", 1],
  ["improvement", 5],
  ["mastery", 20],
  ["completion", 30],
  ["major", 40],
  ["exceptional", 60]
]);

function developmentFor(activity, attribute) {
  let best = 0;

  for (const item of activity.development ?? []) {
    if (
      item.attribute !== attribute ||
      !item.evidence?.trim()
    ) {
      continue;
    }

    const units =
      DEVELOPMENT_UNITS.get(item.tier) ?? 0;

    best = Math.max(best, units);
  }

  return best;
}

export function applyProgress(
  attribute,
  xpAwarded = 0,
  developmentAwarded = 0
) {
  let {
    rank,
    level,
    xp,
    banked_development
  } = attribute;

  if (
    !RANKS.includes(rank) ||
    !Number.isInteger(level) ||
    level < 0 ||
    level > 9 ||
    ![
      xp,
      banked_development,
      xpAwarded,
      developmentAwarded
    ].every(n => Number.isSafeInteger(n) && n >= 0)
  ) {
    throw new Error("Invalid progression data.");
  }

  xp += xpAwarded;
  banked_development += developmentAwarded;

  if (![xp, banked_development].every(Number.isSafeInteger)) {
    throw new Error("Progression totals too large.");
  }

  const advancements = [];

  while (
    xp >= XP_REQUIRED[rank] &&
        banked_development >= DEVELOPMENT_REQUIRED
  ) {
    if (rank === "Diamond" && level === 9) {
      break;
    }

    const previous = { rank, level };

    xp -= XP_REQUIRED[rank];
        banked_development -= DEVELOPMENT_REQUIRED;

    if (level === 9) {
      rank = RANKS[RANKS.indexOf(rank) + 1];
      level = 0;
    } else {
      level++;
    }

    advancements.push({
      from: previous,
      to: { rank, level }
    });
  }

  return {
    ...attribute,
    rank,
    level,
    xp,
    banked_development,
    advancements
  };
}
const VALID_ATTRIBUTES = [
  "Vitality",
  "Knowledge",
  "Creativity",
  "Spirit",
  "Connection"
];

export function allocateRewards(interpretation) {
  const rewards = [];

  if (!Array.isArray(interpretation.activities)) {
    throw new Error("Invalid activity data.");
  }

  for (const activity of interpretation.activities) {
    if (activity.classification === "excluded") {
      continue;
    }

    const attributes = [
      ...new Set(activity.attributes)
    ];

    if (
      !Array.isArray(activity.attributes) ||
      !attributes.every(a => VALID_ATTRIBUTES.includes(a))
    ) {
      throw new Error("Invalid attribute allocation.");
    }

    if (attributes.length === 0) {
      continue;
    }

    const classification =
      activity.classification === "achievement"
        ? "minor_achievement"
        : activity.classification;

    const totalXP = XP_VALUES[classification];

    if (!Number.isInteger(totalXP)) {
      throw new Error("Unknown activity classification.");
    }

    // Preserve total XP and distribute leftover points in input order.
    const share = Math.floor(totalXP / attributes.length);
    const remainder = totalXP % attributes.length;

    attributes.forEach((attribute, index) => {
      rewards.push({
        attribute,
        xp_awarded: share + (index < remainder ? 1 : 0),
        development_awarded: developmentFor(
          activity,
          attribute
        ),
        reason: activity.title,
        rule_version: "0.1"
      });
    });
  }

  return rewards;
}
