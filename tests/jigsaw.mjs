import test from "node:test";
import assert from "node:assert/strict";
import { interpretActivity } from "../src/ai.js";
import { annualMilestones } from "../src/annual-milestones.js";
import { allocateRewards } from "../src/rewards.js";

const mixed = "Spent another hour working on my 1,000-piece jigsaw puzzle and finally finished knitting my sweater.";

async function interpret(t, input, quote, completed_work = "jigsaw") {
  const puzzle = {
    title: "Completed Jigsaw Puzzle", description: "Finished the puzzle.",
    attributes: ["Knowledge"], classification: "achievement",
    dimensions: ["Learn"], duration_minutes: 60, media_status: "none",
    lwl_categories: [{ dimension: "Learn", category: "puzzles", subcategory: "jigsaw" }],
    highlights: [], reported_achievements: ["Completed jigsaw"],
    chronicle_candidate: true, completion_quote: quote, completed_work,
    development: [{ attribute: "Knowledge", tier: "completion", evidence: "Finished" }]
  };
  const project = {
    ...puzzle, title: "Sweater", description: "Finished knitting a sweater.",
    attributes: ["Creativity"], dimensions: ["Create"], completed_work: "project",
    completion_quote: "finished knitting my sweater", development: [],
    lwl_categories: [{dimension:"Create",category:"textile_crafts",subcategory:"knitting"}]
  };
  const text = JSON.stringify({activities:[puzzle,project]});
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ candidates: [{content:{parts:[{text}]}}] }));
  return (await interpretActivity(input, { GEMINI_API_KEY: "mock" })).activities;
}

for (const [input, quote, kind] of [
  [mixed, null, "none"],
  [mixed, "finished knitting my sweater"],
  [mixed, "finished the puzzle"],
  [mixed, mixed],
  ["Almost finished the puzzle.", "finished the puzzle"],
  ["Finished the border of my puzzle.", "Finished the border of my puzzle"]
]) {
  test("reject unsupported finish: " + quote, async t => {
    const [puzzle, project] = await interpret(t, input, quote, kind);
    assert.equal(puzzle.chronicle_candidate, false);
    assert.deepEqual(puzzle.reported_achievements, []);
    assert.equal(puzzle.duration_minutes, 60);
    assert.equal(allocateRewards({activities:[puzzle]})[0].development_awarded, 0);
    assert.equal(annualMilestones(puzzle, new Map()).length, 0);
    assert.equal(annualMilestones(project, new Map()).length, 1);
  });
}
for (const text of ["Finished my 1,000-piece jigsaw puzzle", "Placed the final piece in my puzzle",
  "My jigsaw is complete", "Worked on the puzzle and finally finished it"]) {
  test(text, async t => {
    const [puzzle] = await interpret(t, text, text);
    assert.equal(annualMilestones(puzzle, new Map()).length, 1);
  });
}
