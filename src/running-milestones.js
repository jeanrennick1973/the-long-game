// Ascending kilometres. A longer run satisfies every shorter threshold.
const SINGLE_RUN = [
  [5, "Minor", "The First Five"],
  [10, "Minor", "The First Ten"],
  [15, "Minor", "Fifteen Kilometres"],
  [21.1, "Significant", "Half Marathon Distance"],
  [30, "Significant", "Thirty Kilometres"],
  [42.2, "Major", "Marathon Distance"],
  [50, "Major", "Fifty in One Run"],
  [100, "Exceptional", "A Hundred in One Run"]
];

const ANNUAL_DISTANCE = [
  [50, "Minor"], [100, "Minor"], [250, "Minor"],
  [500, "Significant"], [750, "Significant"],
  [1000, "Major"], [1500, "Major"], [2000, "Exceptional"]
];

function runMetres(activity) {
  const km = activity.distance_km;
  if (activity.classification === "excluded" ||
      !Number.isFinite(km) || km <= 0 ||
      !activity.lwl_categories?.some(entry =>
        entry.dimension === "Move" &&
        entry.category === "endurance" &&
        entry.subcategory === "running"
      )) {
    return 0;
  }
  return Math.round(km * 1000);
}

export function runningMilestones(activity, stats) {
  const metres = runMetres(activity);
  if (!metres) return [];
  const crossed = [];
  const single = SINGLE_RUN.findLast(([distance]) =>
    metres >= distance * 1000 && stats.longest < distance * 1000
  );
  if (single) {
    const [distance, tier, title] = single;
    crossed.push({ tier,
      title,
      label: `${tier} · First ${distance} km run of the year`,
      narrative: `For the first time this year, a logged run reached ${distance} km.`
    });
  }
  stats.longest = Math.max(stats.longest, metres);

  const previous = stats.total;
  stats.total += metres;
  for (const [distance, tier] of ANNUAL_DISTANCE) {
    const threshold = distance * 1000;
    if (previous < threshold && stats.total >= threshold) {
      const text = distance.toLocaleString("en-CA") + " km";
      crossed.push({ tier,
        title: distance === 100 ? "A Hundred Kilometres" : text + " This Year",
        label: tier + " · " + text + " run this year",
        narrative: "The year’s logged running distance reached " + text + "."
      });
    }
  }
  return crossed;
}

// Development is stored in twentieths of a level.
const BONUSES = {
  Minor: [25, 0],
  Significant: [50, 5],
  Major: [100, 10],
  Exceptional: [200, 20]
};

export async function annualRunningRewards(activity, interpretation, env) {
  if (!interpretation.activities.some(runMetres)) return [];

  const year = Number(activity.activity_date.slice(0, 4));
  // Count historical runs as baseline without paying old milestones.
  // Project only the fields used for distance, never the journal text.
  const { results } = await env.DB.prepare(`
    SELECT json_extract(item.value, '$.distance_km') AS distance_km,
           json_extract(item.value, '$.lwl_categories') AS categories
    FROM activity_log AS log, json_each(log.interpreted_data, '$.activities') AS item
    WHERE log.character_id = ?
      AND log.status = 'rewarded'
      AND log.activity_date >= ? AND log.activity_date < ?
      AND json_valid(log.interpreted_data)
      AND json_type(item.value, '$.distance_km') IN ('real','integer')
      AND json_extract(item.value, '$.classification') != 'excluded'
  `).bind(activity.character_id, year + "-01-01", (year + 1) + "-01-01").all();

  const stats = { longest: 0, total: 0 };
  for (const row of results) {
    const metres = runMetres({
      distance_km: row.distance_km,
      lwl_categories: JSON.parse(row.categories || "[]")
    });
    stats.longest = Math.max(stats.longest, metres);
    stats.total += metres;
  }

  const rewards = [];
  for (const item of interpretation.activities) {
    for (const milestone of runningMilestones(item, stats)) {
      const [xp, units] = BONUSES[milestone.tier];
      rewards.push({
        attribute: "Vitality",
        xp_awarded: xp,
        development_awarded: units,
        reason: "Annual running milestone · " + milestone.label,
        rule_version: "0.2"
      });
    }
  }
  return rewards;
}
