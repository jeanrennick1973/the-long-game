// Chronicle recognition only. Each track has its own calendar-year count.
const COMPLETIONS = [1, 5, 10, 20];
const SESSIONS = [10, 25, 50, 100];

export function annualMilestones(activity, counts) {
  if (activity.classification === "excluded") return [];
  const categories = activity.lwl_categories || [];
  const find = (dimension, category) => categories.find(
    c => c.dimension === dimension && c.category === category
  );
  const awards = [];

  function record(key, thresholds, singular, plural) {
    const count = (counts.get(key) || 0) + 1;
    counts.set(key, count);
    if (!thresholds.includes(count)) return;

    const quantity = count === 1 ? "First " + singular : count + " " + plural;
    const label = quantity + " of the year";
    awards.push({
      label,
      title: quantity.charAt(0).toUpperCase() + quantity.slice(1),
      narrative: count === 1
        ? "The first " + singular + " of the year was completed."
        : "The year’s tally reached " + count + " " + plural + "."
    });
  }

  // Old entries have no reliable finish signal. Titles and descriptions
  // may describe a work in progress, so never infer completion from them.
  switch (activity.completed_work) {
    case "book":
      if (find("Learn", "reading") || find("Culture", "fiction")) {
        record("book", COMPLETIONS, "book", "books");
      }
      break;
    case "jigsaw":
      if (find("Learn", "puzzles")?.subcategory === "jigsaw") {
        record("jigsaw", COMPLETIONS, "jigsaw", "jigsaws");
      }
      break;
    case "project":
      if (categories.some(c => c.dimension === "Create")) {
        record("project", COMPLETIONS, "creative project", "creative projects");
      }
      break;
  }

  if (find("Learn", "language")) {
    record("language", SESSIONS, "language study session", "language study sessions");
  }

  const instrument = find("Create", "music")?.subcategory;
  if (instrument) {
    const name = instrument.replaceAll("_", " ");
    record("music:" + instrument, SESSIONS, name + " session", name + " sessions");
  }
  return awards;
}
