import { annualMilestones } from "./annual-milestones.js";
import { runningMilestones } from "./running-milestones.js";

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatMonth(date) {
  return new Intl.DateTimeFormat("en-CA", {
    month: "long",
    year: "numeric",
    timeZone: "UTC"
  }).format(new Date(date + "T12:00:00Z"));
}

function formatDate(date) {
  return new Intl.DateTimeFormat("en-CA", {
    month: "long",
    day: "numeric",
    timeZone: "UTC"
  }).format(new Date(date + "T12:00:00Z"));
}

function getDistinctions(activity) {
  const distinctions = [];

  const highlights = activity.highlights || [];

  for (const highlight of highlights) {
    const labels = {
      noteworthy: "Noteworthy",
      significant: "Significant",
      exceptional: "Exceptional"
    };

    const symbols = {
      noteworthy: "◆",
      significant: "✦",
      exceptional: "✧"
    };

    const level = highlight.significance;

    if (!Object.hasOwn(labels, level)) {
      continue;
    }

    distinctions.push({
      type: level,
      symbol: symbols[level],
      label: labels[level] + " · " +
        highlight.dimension
    });
  }

  if (activity.classification === "achievement") {
    distinctions.push({
      type: "achievement",
      symbol: "⚔",
      label: "Achievement"
    });
  }

  if (
    activity.reported_achievements?.length > 0 &&
    activity.classification !== "achievement"
  ) {
    distinctions.push({
      type: "milestone",
      symbol: "◇",
      label: "Milestone"
    });
  }

  return distinctions;
}

export async function getChronicle(env) {
  const { results } = await env.DB.prepare(`
    SELECT
      id,
      activity_date,
      CASE WHEN activity_date='2027-01-01' THEN original_input END AS launch_text,
      interpreted_data,
      created_at
    FROM activity_log
    WHERE character_id = 1
      AND interpreted_data IS NOT NULL
      AND status IN ('interpreted', 'rewarded')
    ORDER BY
      activity_date DESC,
      created_at DESC,
      id DESC
  `).all();

  const months = new Map();

  let year;
  let stats;
  let counts;

  // Count oldest first, then restore newest-first display order.
  for (const row of results.reverse()) {
    const entryYear = row.activity_date.slice(0, 4);
    if (entryYear !== year) {
      year = entryYear;
      stats = { longest: 0, total: 0 };
      counts = new Map();
    }
    let interpretation;

    try {
      interpretation = JSON.parse(
        row.interpreted_data
      );
    } catch {
      continue;
    }

    if (!Array.isArray(interpretation?.activities)) {
      continue;
    }

    // Read-only recognition for the opening benchmark logged before this rule.
    // Both the named trial and its matching Garmin line must belong to this entry.
    const opening = row.activity_date==="2027-01-01" &&
      /4\s*km?\s+time trial for 2027[’']s (?:Run|Race) The Machine\b/i.test(row.launch_text) &&
      /Garmin workouts\n[\s\S]*?Running · 4(?:\.0\d{0,2})? km · (\d+) min ([0-5]?\d) sec(?:\n|$)/i.exec(row.launch_text);
    const submission = [];
    for (const [index,activity] of interpretation.activities.entries()) {
      if (activity.classification === "excluded") {
        continue;
      }

      const milestones = runningMilestones(activity, stats);
      const recognition = annualMilestones(activity, counts);
      milestones.push(...recognition);
      const distinctions = getDistinctions(activity);
      const sportLabels=[];
      if (Array.isArray(activity.sportLabels)) {
        for(const label of activity.sportLabels) {
          if(typeof label==="string" && label.trim()) sportLabels.push({label});
        }
      }
      for (const quest of interpretation.receipt?.quests || []) {
        if (quest.index===index) distinctions.push({
          type:"quest", symbol:"✦", label:"Quest completed · "+quest.title
        });
      }
      if (milestones.length || sportLabels.length) {
        // Replace the generic milestone marker with specific labels.
        const generic = distinctions.findIndex(d => d.type === "milestone");
        if (generic >= 0) distinctions.splice(generic, 1);
        for (const rule of [...milestones,...sportLabels]) {
          distinctions.push({
            type: "milestone", symbol: "◇", label: rule.label
          });
        }
      }

      if (
        !activity.chronicle_candidate &&
        distinctions.length === 0
      ) {
        continue;
      }

      const monthKey = row.activity_date.slice(0, 7);

      if (!months.has(monthKey)) {
        months.set(monthKey, {
          label: formatMonth(row.activity_date),
          entries: []
        });
      }

      const title =
        activity.chronicle_title?.trim() ||
        (recognition.length && activity.title) ||
        milestones[0]?.title ||
        activity.title ||
        "A Moment Remembered";

      const narrative =
        activity.chronicle_narrative?.trim() ||
        (recognition.length && activity.description) ||
        milestones.map(rule => rule.narrative).join(" ") ||
        activity.description ||
        activity.highlights?.[0]?.reason ||
        "";

      const dimensions = [
        ...new Set(activity.dimensions || [])
      ];

      submission.push({
        date: row.activity_date,
        title,
        narrative,
        dimensions,
        distinctions
      });
    }
    if (opening) {
      const key="2027-01";
      if(!months.has(key)) months.set(key,{label:formatMonth(row.activity_date),entries:[]});
      const existing=submission.find(e=>/(?:machine|4\s*km?\b|time trial)/i.test(e.title+" "+e.narrative));
      const card=existing ?? {date:row.activity_date,title:"The Opening Gambit",
        narrative:"A 4 km time trial on New Year’s Day set the opening benchmark for the year’s racing challenge.",
        dimensions:["Move","Challenge"],distinctions:[]};
      if(!card.distinctions.some(d=>/machine/i.test(d.label))) {
        card.distinctions.push({type:"milestone",symbol:"◇",label:"Race the Machine · 4 km · "+opening[1]+":"+opening[2].padStart(2,"0")});
      }
      if(!existing) submission.unshift(card);
    }
    if (submission.length) {
      const month = months.get(row.activity_date.slice(0, 7));
      month.entries.push(...submission.reverse());
    }
  }

  const tables=await env.DB.prepare("SELECT name FROM sqlite_master WHERE name='training_reviews'").all();
  if(tables.results.some(r=>r.name==="training_reviews")){
    const reviews=await env.DB.prepare("SELECT review_date,awards FROM training_reviews WHERE awards!='[]'").all();
    for(const {review_date:date,awards} of reviews.results){
      const key=date.slice(0,7);
      if(!months.has(key)) months.set(key,{label:formatMonth(date),entries:[]});
      for(const award of JSON.parse(awards)){
        const comparison=award.measure==="speed"?"over similar distances":"at comparable heart rates";
        months.get(key).entries.push({
          date,title:award.label+" · Sustained improvement",
          narrative:"Across "+award.count+" matched pairs, "+award.measure+" improved in "+award.improved+
            ". The median improvement was "+award.percent+"% "+comparison+".",
          dimensions:[],distinctions:[{type:"milestone",symbol:"✦",label:"Vitality · +"+award.units*5+"% Development"}]
        });
      }
    }
  }
  return {
    months: Array.from(months.keys()).sort().reverse().map(key=>months.get(key)).map(month => ({
      ...month, entries: month.entries.reverse().sort((a,b)=>b.date.localeCompare(a.date))
    }))
  };
}

function renderDistinctions(distinctions) {
  return distinctions.map(item => `
    <span class="chronicle-badge ${item.type}">
      ${item.symbol} ${escapeHtml(item.label)}
    </span>
  `).join("");
}

function renderEntry(entry) {
  return `
    <article class="chronicle-entry">

      <div class="chronicle-date">
        ${formatDate(entry.date)}
      </div>

      <h4 class="chronicle-title">
        ${escapeHtml(entry.title)}
      </h4>

      <div class="chronicle-narrative">
        ${escapeHtml(entry.narrative)}
      </div>

      <div class="chronicle-distinctions">
        ${renderDistinctions(entry.distinctions)}
      </div>

    </article>
  `;
}

export function renderChronicle(data) {
  const months = data.months.map(month => `
    <section class="chronicle-month">

      <h3 class="chronicle-month-title">
        ${escapeHtml(month.label)}
      </h3>

      ${month.entries.map(renderEntry).join("")}

    </section>
  `).join("");

  return `
    <section class="chronicle">

      <h2>Chronicle</h2>

      <div class="chronicle-ornament">
        ── ✦ ──
      </div>

      ${months || `
        <p class="chronicle-empty">
          The pages await their first story.
        </p>
      `}

    </section>
  `;
}

export const CHRONICLE_CSS = `
  .chronicle {
    margin-top: 28px;
  }

  .chronicle h2 {
    color: #cda77c;
    font-size: 1.7rem;
    font-weight: normal;
    letter-spacing: 0.12em;
    margin-bottom: 12px;
  }

  .chronicle-ornament {
    color: #8f7556;
    font-size: 0.9rem;
    margin-bottom: 30px;
  }

  .chronicle-month {
    margin-bottom: 36px;
  }

  .chronicle-month-title {
    color: #b6bdc7;
    font-size: 1rem;
    font-weight: normal;
    font-style: italic;
    letter-spacing: 0.06em;
    margin-bottom: 22px;
  }

  .chronicle-entry {
    position: relative;
    text-align: left;
    margin: 0 0 24px 8px;
    padding: 4px 0 12px 22px;
    border-left: 1px solid #65523e;
  }

  .chronicle-entry::before {
    content: "◆";
    position: absolute;
    top: 2px;
    left: -6px;
    color: #cda77c;
    font-size: 11px;
  }

  .chronicle-date {
    color: #929ba8;
    font-size: 0.8rem;
    letter-spacing: 0.06em;
    margin-bottom: 8px;
  }

  .chronicle-title {
    color: #d9b58d;
    font-size: 1.2rem;
    font-weight: normal;
    line-height: 1.35;
    margin: 0 0 10px;
    overflow-wrap: anywhere;
  }

  .chronicle-narrative {
    color: #d2d7df;
    font-size: 0.98rem;
    line-height: 1.7;
    margin-bottom: 14px;
    overflow-wrap: anywhere;
  }

  .chronicle-distinctions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }

  .chronicle-badge {
    display: inline-block;
    font-size: 0.75rem;
    font-style: italic;
    color: #a7adb7;
  }

  .chronicle-badge.noteworthy {
    color: #a4b9ad;
  }

  .chronicle-badge.significant {
    color: #cda77c;
  }

  .chronicle-badge.exceptional {
    color: #ebd09c;
  }

  .chronicle-badge.achievement {
    color: #a7b9d1;
  }

  .chronicle-badge.quest { color:#9cd4bc; }

  .chronicle-badge.milestone {
    color: #b9abcd;
  }

  .chronicle-empty {
    color: #a7adb7;
    font-style: italic;
    padding: 32px 0;
  }
`;

