import {
  DIMENSIONS,
  getQuarterStart,
  getBaseEngagement,
  getEngagementAward
} from "./lwl.js";

import { isValidCategory } from "./catalogue.js";

const RULE_VERSION = "0.2";

const HIGHLIGHT_POINTS = {
  noteworthy: 2,
  significant: 5,
  exceptional: 10
};

function getHighlightPoints(item, dimension) {
  if (!Array.isArray(item.highlights)) {
    return 0;
  }

  const highlight = item.highlights.find(
    entry => entry.dimension === dimension
  );

  if (!highlight) {
    return 0;
  }

  const points =
    HIGHLIGHT_POINTS[highlight.significance];

  if (!Number.isFinite(points)) {
    throw new Error(
      "Invalid highlight significance."
    );
  }

  return points;
}

function getCountingKey(
  dimension,
  category,
  subcategory,
  base
) {
  if (dimension === "Move" && base === 100) {
    return JSON.stringify(["Move", "routine"]);
  }

  if (
    dimension === "Create" ||
    dimension === "Connect"
  ) {
    return JSON.stringify([
      dimension,
      category,
      subcategory || null
    ]);
  }

  return JSON.stringify([dimension, category]);
}

export async function prepareLwlEvents(
  activity,
  interpretation,
  env
) {
  const statements = [];
  const events = [];

  const quarterStart = getQuarterStart(
    activity.activity_date
  );

  const { results: history } = await env.DB.prepare(`
    SELECT
      dimension,
      category,
      subcategory,
      base_engagement,
      COUNT(*) AS count
    FROM lwl_events
    WHERE character_id = ?
      AND activity_date >= ?
      AND activity_date <= ?
      AND rule_version = ?
    GROUP BY
      dimension,
      category,
      subcategory,
      base_engagement
  `).bind(
    activity.character_id,
    quarterStart,
    activity.activity_date,
    RULE_VERSION
  ).all();

  const counts = new Map();

  for (const row of history) {
    const key = getCountingKey(
      row.dimension,
      row.category,
      row.subcategory,
      row.base_engagement
    );

    counts.set(
      key,
      (counts.get(key) || 0) + Number(row.count)
    );
  }

  for (
    let index = 0;
    index < interpretation.activities.length;
    index++
  ) {
    const item = interpretation.activities[index];

    if (item.classification === "excluded") {
      continue;
    }

    if (!Array.isArray(item.lwl_categories)) {
      throw new Error("Missing LWL categories.");
    }

    const dimensions = [...new Set(item.dimensions)];

    for (const dimension of dimensions) {
      if (!DIMENSIONS.includes(dimension)) {
        throw new Error("Invalid LWL dimension.");
      }

      const matches = item.lwl_categories.filter(
        entry => entry.dimension === dimension
      );

      if (matches.length !== 1) {
        throw new Error(
          "Expected one category for " + dimension
        );
      }

      const category = matches[0].category;

      const subcategory =
        matches[0].subcategory || null;

      if (!isValidCategory(dimension, category)) {
        throw new Error(
          "Invalid LWL category for " + dimension
        );
      }

      const base = getBaseEngagement(
        item,
        dimension
      );

      if (base === 0) continue;

      const key = getCountingKey(
        dimension,
        category,
        subcategory,
        base
      );

      const previousCount = counts.get(key) || 0;

      const scoringCategory =
        dimension === "Move" &&
        item.classification === "routine"
          ? "routine"
          : category;

      const awarded = getEngagementAward(
        dimension,
        scoringCategory,
        base,
        previousCount
      );

      counts.set(key, previousCount + 1);

      const highlightPoints = getHighlightPoints(
        item,
        dimension
      );

            console.log("HIGHLIGHT DEBUG", JSON.stringify({
        activityIndex: index,
        dimension,
        highlights: item.highlights,
        calculatedPoints: highlightPoints
      }));

      const event = {
        activity_id: activity.id,
        activity_index: index,
        character_id: activity.character_id,
        activity_date: activity.activity_date,
        dimension,
        category,
        subcategory,
        base_engagement: base,
        engagement_awarded: awarded,
        highlight_points: highlightPoints,
        rule_version: RULE_VERSION
      };

      events.push(event);

      statements.push(
        env.DB.prepare(`
          INSERT INTO lwl_events (
            activity_id,
            activity_index,
            character_id,
            activity_date,
            dimension,
            category,
            subcategory,
            base_engagement,
            engagement_awarded,
            highlight_points,
            rule_version
          )
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).bind(
          event.activity_id,
          event.activity_index,
          event.character_id,
          event.activity_date,
          event.dimension,
          event.category,
          event.subcategory,
          event.base_engagement,
          event.engagement_awarded,
          event.highlight_points,
          event.rule_version
        )
      );
    }
  }

  return { statements, events };
}
