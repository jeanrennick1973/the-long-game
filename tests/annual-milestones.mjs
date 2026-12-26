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
