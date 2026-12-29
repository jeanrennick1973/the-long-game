import test from "node:test";
import assert from "node:assert/strict";
import {renderJournal} from "../src/journal.js";
const render=text=>renderJournal({days:[{date:"2026-12-28",entries:[{text}]}]});
const run="Garmin workouts\n11:54 · Running · 3.596 km · 28 min 30 sec";
test("Garmin details follow prose safely and keep each workout on its own line",()=>{
  const html=render("Easy <run>\n\n"+run+"\nCycling & more · 10 min 0 sec");
  assert.match(html,/Easy &lt;run&gt;<span class="journal-garmin attached">/);
  assert.ok(html.includes("30 sec\nCycling &amp; more"));
});
test("no extra divider for workout-only entries and no changes to ordinary notes",()=>{
  assert.match(render(run),/class="journal-garmin"/);
  assert.doesNotMatch(render("Notes\n\nGarmin workouts\nCheck watch"),/journal-garmin/);
});
