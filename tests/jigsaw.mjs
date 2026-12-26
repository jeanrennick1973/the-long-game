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

const journal = "Finally finished my 1,000-piece jigsaw puzzle today. Also spent 20 minutes practising French and played some familiar piano pieces.";
for (const quote of [null, "finished my 1000-piece puzzle", "finished my 1,000-piece jigsaw puzzle"]) {
  test("direct finish counts once despite quote: " + quote, async t => {
    const [puzzle] = await interpret(t, journal, quote, "none");
    const counts = new Map();
    assert.equal(puzzle.completed_work, "jigsaw");
    assert.equal(annualMilestones(puzzle, counts)[0].label, "First jigsaw of the year");
    assert.equal(annualMilestones(puzzle, counts).length, 0);
  });
}

test("a routine interpretation can earn a Chronicle milestone without extra development", async t => {
  const activity = {
    title: "Jigsaw session", description: "Worked on a jigsaw puzzle.",
    classification: "routine", attributes: ["Knowledge"], dimensions: ["Learn"],
    lwl_categories: [{dimension:"Learn", category:"puzzles", subcategory:null}],
    reported_achievements: [], highlights: [], development: [],
    completed_work: "none", completion_quote: null, chronicle_candidate: false
  };
  t.mock.method(globalThis, "fetch", async () => Response.json({
    candidates:[{content:{parts:[{text:JSON.stringify({activities:[activity]})}]}}]
  }));
  const result = await interpretActivity(journal, { GEMINI_API_KEY:"mock" });
  assert.equal(annualMilestones(result.activities[0], new Map()).length, 1);
  assert.equal(allocateRewards(result)[0].development_awarded, 0);
});
