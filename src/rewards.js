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
    banked_development >= 1
  ) {
    if (rank === "Diamond" && level === 9) {
      break;
    }

    const previous = { rank, level };

    xp -= XP_REQUIRED[rank];
    banked_development--;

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
