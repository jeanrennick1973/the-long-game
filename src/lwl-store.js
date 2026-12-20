import {
  DIMENSIONS,
  getQuarterStart,
  getBaseEngagement,
  getEngagementAward
} from "./lwl.js";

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
    SELECT dimension, category, COUNT(*) AS count
    FROM lwl_events
    WHERE character_id = ?
      AND activity_date >= ?
      AND activity_date <= ?
    GROUP BY dimension, category
  `).bind(
    activity.character_id,
    quarterStart,
    activity.activity_date
  ).all();

  const counts = new Map();

  for (const row of history) {
    counts.set(
      JSON.stringify([row.dimension, row.category]),
      row.count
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

    const dimensions = [...new Set(item.dimensions)];

    for (const dimension of dimensions) {
      if (!DIMENSIONS.includes(dimension)) {
        throw new Error("Invalid LWL dimension.");
      }

      const base = getBaseEngagement(
        item, dimension
      );

      if (base === 0) continue;

      const category =
        dimension === "Move" &&
        item.classification === "routine"
          ? "routine"
          : item.activity_type.trim().toLowerCase();

      const key = JSON.stringify([
        dimension, category
      ]);

      const previousCount = counts.get(key) || 0;

      const awarded = getEngagementAward(
        dimension,
        category,
        base,
        previousCount
      );

      counts.set(key, previousCount + 1);

      const event = {
        activity_id: activity.id,
        activity_index: index,
        character_id: activity.character_id,
        activity_date: activity.activity_date,
        dimension,
        category,
        subcategory: null,
        base_engagement: base,
        engagement_awarded: awarded,
        highlight_points: 0,
        rule_version: "0.1"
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
