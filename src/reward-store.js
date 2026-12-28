import { questStatements } from "./quest-recognition.js";
import { characterRank } from "./character.js";
import { annualRunningRewards } from "./running-milestones.js";

import {
  allocateRewards,
  applyProgress
} from "./rewards.js";

import {
  prepareLwlEvents
} from "./lwl-store.js";

export async function processRewards(activityId, env) {
  const activity = await env.DB.prepare(`
    SELECT *
    FROM activity_log
    WHERE id = ?
  `).bind(activityId).first();

  if (!activity) {
    throw new Error("Activity not found.");
  }

  if (activity.status === "rewarded") {
    return { alreadyProcessed: true };
  }

  if (
    activity.status !== "interpreted" ||
    !activity.interpreted_data
  ) {
    throw new Error("Activity not ready for rewards.");
  }

  const interpretation =
    JSON.parse(activity.interpreted_data);

  const rewards = allocateRewards(interpretation);

  const { results: attributes } = await env.DB.prepare(`
    SELECT *
    FROM attributes
    WHERE character_id = ?
  `).bind(activity.character_id).all();

  // Read the attribute revision before milestone history so a concurrent
  // award conflicts with the revision check in the atomic batch.
  const bonuses = await annualRunningRewards(activity, interpretation, env);
  const ordinaryCount = rewards.length;
  rewards.push(...bonuses);

  const statements = [
    env.DB.prepare(`
      INSERT INTO reward_processing
        (activity_id, rule_version)
      VALUES (?, ?)
    `).bind(activityId, "0.1")
  ];

  const advancements = [];
  const rankBefore = characterRank(attributes);
  const ordinary = [];

  for (const attribute of attributes) {
    const relevant = rewards.filter(
      r => r.attribute === attribute.name
    );

    if (relevant.length === 0) {
      continue;
    }

    const xp = relevant.reduce(
      (sum, r) => sum + r.xp_awarded, 0
    );

    const development = relevant.reduce(
      (sum, r) => sum + r.development_awarded, 0
    );

    const updated = applyProgress(
      attribute, xp, development
    );

    const base = rewards.slice(0, ordinaryCount)
      .filter(r => r.attribute === attribute.name);
    if (base.length) {
      ordinary.push({
        attribute: attribute.name,
        xp: base.reduce((sum, r) => sum + r.xp_awarded, 0),
        units: base.reduce((sum, r) => sum + r.development_awarded, 0)
      });
    }

    for (const advancement of updated.advancements) {
      advancements.push({
        attribute: attribute.name,
        ...advancement
      });
    }

    for (const reward of relevant) {
      statements.push(
        env.DB.prepare(`
          INSERT INTO reward_log (
            activity_id,
            attribute_id,
            xp_awarded,
            development_awarded,
            reason,
            rule_version
          )
          VALUES (?, ?, ?, ?, ?, ?)
        `).bind(
          activityId,
          attribute.id,
          reward.xp_awarded,
          reward.development_awarded,
          reward.reason,
          reward.rule_version
        )
      );
    }

    statements.push(
      env.DB.prepare(`
        UPDATE attributes
        SET rank = ?,
            level = ?,
            xp = ?,
            banked_development = ?,
            revision = ?
        WHERE id = ?
      `).bind(
        updated.rank,
        updated.level,
        updated.xp,
        updated.banked_development,
        attribute.revision + 1,
        attribute.id
      )
    );
  }

  const lwl = await prepareLwlEvents(
    activity,
    interpretation,
    env
  );

  statements.push(...lwl.statements);

  // Commit a snapshot with the awards. Refreshes never rerun scoring.
  const rankAfter = characterRank(attributes.map(attribute =>
    advancements.findLast(a => a.attribute === attribute.name)?.to ?? attribute
  ));
  interpretation.receipt = {
    quests: [],
    ordinary,
    bonuses: bonuses.map(b => ({
      attribute: b.attribute,
      label: b.reason.replace(/^Annual running milestone · /, ""),
      xp: b.xp_awarded,
      units: b.development_awarded
    })),
    advancements,
    promotion: rankAfter !== rankBefore ? rankAfter : null
  };

  statements.push(
    env.DB.prepare(`
      UPDATE activity_log
      SET status = 'rewarded', interpreted_data = ?
      WHERE id = ?
    `).bind(JSON.stringify(interpretation), activityId)
  );

  statements.push(...questStatements(env.DB, activity, interpretation));
  await env.DB.batch(statements);

  return {
    alreadyProcessed: false,
    rewards,
    advancements,
    lwlEvents: lwl.events
  };
}
