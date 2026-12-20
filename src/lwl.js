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
  Move:      { breadth: 5, diversity: 10 },
  Learn:     { breadth: 5, diversity: 10 },
  Create:    { breadth: 4, diversity: 10 },
  Connect:   { breadth: 5, diversity: 5 },
  Reflect:   { breadth: 4, diversity: 5 },
  Explore:   { breadth: 5, diversity: 10 },
  Culture:   { breadth: 8, diversity: 10 },
  Challenge: { breadth: 4, diversity: 5 }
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

  const categories = new Set(
    relevant.map(event => event.category)
  );

  const subcategories = new Set(
    relevant
      .filter(event => event.subcategory)
      .map(event => JSON.stringify([
        event.category,
        event.subcategory
      ]))
  );

  const targets = VARIETY_TARGETS[dimension];

  const breadth = Math.min(
    20,
    categories.size / targets.breadth * 20
  );

  const diversity = Math.min(
    10,
    subcategories.size / targets.diversity * 10
  );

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
    highlights,
    total: engagement + breadth +
           diversity + highlights
  };
}
