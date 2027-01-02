import assert from "node:assert/strict";
import { test } from "node:test";
import { getChronicle, renderChronicle } from "../src/chronicle.js";

function entry(dimension, category, subcategory, completed_work) {
  return {
    classification: "routine",
    lwl_categories: [{ dimension, category, subcategory }],
    completed_work
  };
}

const book = entry("Culture", "fiction", "fantasy", "book");
const piano = entry("Create", "music", "piano");
const flute = entry("Create", "music", "flute");
const language = entry("Learn", "language", "french");
const repeat = (n, item) => Array(n).fill(item);
const row = (activities, year = 2027) => ({
  activity_date: year + "-01-01",
  interpreted_data: JSON.stringify({ activities })
});

async function read(...rows) {
  return getChronicle({ DB: { prepare: () => ({
    all: () => ({ results: [...rows].reverse() })
  }) } });
}

test("only explicit whole works count, with separate annual totals", async () => {
  const jigsaw = entry("Learn", "puzzles", "jigsaw", "jigsaw");
  const project = entry("Create", "textile_crafts", "knitting", "project");
  const old = { ...book, completed_work: undefined, title: "Finished book" };
  const skip = [old, { ...book, classification: "excluded" },
    { ...project, completed_work: "none" }, { ...jigsaw, completed_work: "none" }];
  assert.deepEqual((await read(row(skip))).months, []);
  const both = { ...book, lwl_categories: [...book.lwl_categories,
    { dimension: "Learn", category: "reading" }] };
  const { months } = await read(row([both, ...repeat(20, book),
    ...repeat(21, jigsaw), ...repeat(21, project)]), row([book], 2028));
  assert.deepEqual(months.map(m => m.entries.length), [1, 12]);
  assert.deepEqual(months[1].entries.slice(0, 4).map(e => e.distinctions[0].label),
    ["First book", "5 books", "10 books", "20 books"].map(s => s + " of the year"));
});

test("instruments count independently, language sessions combine, annual reset", async () => {
  const { months } = await read(row([...repeat(9, piano), ...repeat(9, flute),
    ...repeat(9, language)]), row([piano, ...repeat(92, flute),
    entry("Learn", "language", "spanish")]), row(repeat(9, piano), 2028));
  assert.equal(months.length, 1);
  assert.deepEqual(months[0].entries.map(e => e.distinctions[0].label),
    ["10 piano", "10 flute", "25 flute", "50 flute", "100 flute", "10 language study"]
      .map(s => s + " sessions of the year"));
});

test("one Chronicle card retains its narrative, achievement and highlight", async () => {
  const data = await read(row([{ ...book, chronicle_title: "Pages & Places",
    chronicle_narrative: "The last page turned.", classification: "achievement",
    highlights: [{ dimension: "Culture", significance: "noteworthy" }] }]));
  const html = renderChronicle(data);
  assert.equal(data.months[0].entries.length, 1);
  assert.equal(data.months[0].entries[0].distinctions.length, 3);
  assert.match(html, /Pages &amp; Places/);
  assert.match(html, /The last page turned/);
});


import { interpretActivity } from "../src/ai.js";
import { allocateRewards } from "../src/rewards.js";
const running={...entry("Move","endurance","running"),attributes:["Vitality"],dimensions:["Move"],distance_km:4.006,title:"Running",highlights:[]};

test("January benchmark renders once from the matching workout without changing its saved interpretation",async()=>{
  const original={...row([running]),launch_text:"4km time trial for 2027’s Run The Machine weekend.\n\nGarmin workouts\nRunning · 0.6 km · 5 min 0 sec\nRunning · 4.006 km · 24 min 53 sec"};
  const before=JSON.stringify(original);
  const html=renderChronicle(await read(original));
  assert.match(html,/The Opening Gambit/);
  assert.equal(html.match(/Race the Machine · 4 km · 24:53/g).length,1);
  assert.equal(JSON.stringify(original),before);
  assert.deepEqual((await read(row([running]))).months,[]);
  assert.deepEqual((await read({...original,activity_date:"2027-01-02"})).months,[]);
});

test("reported kilometre and mile year bests stay on one run with ordinary rewards",async t=>{
  const input="Annual bests: 1 km in 5:40 and 1 mile in 9:31.";
  const labels=["Annual best · 1 km · 5:40","Annual best · 1 mile · 9:31"];
  t.mock.method(globalThis,"fetch",async()=>Response.json({candidates:[{content:{parts:[{text:JSON.stringify({
    activities:[{...running,development:[],sport_recognition:[
      ...labels.map(label=>({label,quote:input})),{label:"Unsupported record",quote:"I broke the world record"}
    ]}]
  })}]}}]}));
  const result=await interpretActivity(input,{GEMINI_API_KEY:"mock"});
  assert.deepEqual(result.activities[0].sportLabels,labels);
  assert.equal(result.activities[0].distance_km,4.006);
  const cards=(await read(row(result.activities))).months[0].entries;
  assert.equal(cards.length,1);
  assert.deepEqual(cards[0].distinctions.map(d=>d.label),labels);
  assert.deepEqual(allocateRewards(result).map(r=>[r.xp_awarded,r.development_awarded]),[[10,0]]);
});
