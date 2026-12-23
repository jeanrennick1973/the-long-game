export const DIMENSIONS = [
  "Move",
  "Learn",
  "Create",
  "Connect",
  "Reflect",
  "Explore",
  "Culture",
  "Challenge"
];

export const VARIETY_TARGETS = {
  Move: 6,
  Learn: 6,
  Create: 5,
  Connect: 5,
  Reflect: 4,
  Explore: 6,
  Culture: 7,
  Challenge: 4
};

export function getQuarterStart(date) {
  const year = date.slice(0, 4);
  const month = Number(date.slice(5, 7));

  const quarterMonth =
    Math.floor((month - 1) / 3) * 3 + 1;

  return `${year}-${String(quarterMonth)
    .padStart(2, "0")}-01`;
}

export function getBaseEngagement(activity, dimension) {
  if (activity.classification === "excluded") {
    return 0;
  }

  const routine = activity.classification === "routine";

  if (dimension === "Move") {
    return routine ? 100 : 500;
  }

  return routine ? 500 : 1000;
}

export function getEngagementAward(
  dimension,
  category,
  base,
  previousCount
) {
  if (
    dimension === "Explore" ||
    dimension === "Challenge"
  ) {
    return base;
  }

  if (
    dimension === "Move" &&
    category === "routine"
  ) {
    if (previousCount < 50) return base;
    if (previousCount < 100) return base / 2;
    return base / 4;
  }

  if (previousCount < 5) return base;
  if (previousCount < 15) return base / 2;

  return base / 4;
}

export function calculateVariety(
  dimension,
  events
) {
  const groups = new Map();

  for (const event of events) {
    const category = event.category?.trim();

    if (!category) continue;

    if (!groups.has(category)) {
      groups.set(category, new Set());
    }

    const subcategory = event.subcategory
      ?.trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_");

    if (subcategory) {
      groups.get(category).add(subcategory);
    }
  }

  let points = 0;

  for (const subcategories of groups.values()) {
    const additional = Math.min(
      4,
      Math.max(0, subcategories.size - 1)
    );

    points += 1 + additional * 0.25;
  }

  const target = VARIETY_TARGETS[dimension];

  const variety = Math.min(
    30,
    points * 30 / target
  );

  // Preserve the existing dashboard fields.
  const breadth = points
    ? variety * groups.size / points
    : 0;

  const diversity = variety - breadth;

  return {
    points,
    target,
    variety,
    breadth,
    diversity
  };
}

export function calculateDimensionScore(
  dimension,
  events
) {
  const relevant = events.filter(
    event => event.dimension === dimension
  );

  const engagement = Math.min(
    50,
    relevant.reduce(
      (sum, event) =>
        sum + event.engagement_awarded,
      0
    ) / 1000
  );

  const {
    points,
    target,
    variety,
    breadth,
    diversity
  } = calculateVariety(dimension, relevant);

  const highlights = Math.min(
    20,
    relevant.reduce(
      (sum, event) =>
        sum + event.highlight_points,
      0
    )
  );

  return {
    dimension,
    engagement,
    breadth,
    diversity,
    variety,
    varietyPoints: points,
    varietyTarget: target,
    highlights,
    total: engagement + variety + highlights
  };
}
