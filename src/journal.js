function escapeHtml(value) {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatJournalDate(date) {
  return new Intl.DateTimeFormat("en-CA", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC"
  }).format(new Date(date + "T12:00:00Z"));
}

export async function getJournal(env, page = 1) {
  const pageSize = 30;

  const currentPage =
    Number.isSafeInteger(page) && page > 0
      ? page
      : 1;

  const offset = (currentPage - 1) * pageSize;

  const { results } = await env.DB.prepare(`
    SELECT
      id,
      activity_date,
      original_input,
      created_at
    FROM activity_log
    WHERE character_id = 1
      AND activity_date IN (
        SELECT DISTINCT activity_date
        FROM activity_log
        WHERE character_id = 1
        ORDER BY activity_date DESC
        LIMIT ? OFFSET ?
      )
    ORDER BY
      activity_date DESC,
      created_at ASC,
      id ASC
  `).bind(pageSize + 1, offset).all();

  const grouped = new Map();

  for (const row of results) {
    if (!grouped.has(row.activity_date)) {
      grouped.set(row.activity_date, []);
    }

    grouped.get(row.activity_date).push({
      id: row.id,
      text: row.original_input
    });
  }

  const days = Array.from(grouped.entries())
    .map(([date, entries]) => ({
      date,
      entries
    }));

  return {
    days: days.slice(0, pageSize),
    page: currentPage,
    hasOlder: days.length > pageSize,
    hasNewer: currentPage > 1
  };
}

function renderText(text) {
  const marker = "Garmin workouts\n";
  const start = text.lastIndexOf(marker);
  if (start < 0 || (start !== 0 && !text.slice(0,start).endsWith("\n\n"))) return escapeHtml(text);
  const lines = text.slice(start + marker.length).split("\n");
  if (!lines.every(line => / · \d+ min \d+ sec$/.test(line))) return escapeHtml(text);
  const prose = start ? escapeHtml(text.slice(0,start-2)) : "";
  return prose + '<span class="journal-garmin' + (prose ? ' attached' : '') +
    '"><span>Garmin workouts</span>' + escapeHtml(lines.join("\n")) + '</span>';
}

export function renderJournal(data) {
  const entries = data.days.map(day => `
    <article class="journal-entry">

      <h3 class="journal-date">
        ${formatJournalDate(day.date)}
      </h3>

      <div class="journal-ornament">◆</div>

      ${day.entries.map(entry => `
        <div class="journal-text">${renderText(entry.text)}</div>
      `).join("")}

    </article>
  `).join("");

  return `
    <section class="journal">

      <h2>Journal</h2>

      ${entries || `
        <p class="journal-empty">
          No entries yet.
        </p>
      `}

      <div class="journal-pagination">

        ${data.hasNewer ? `
          <a href="/journal?page=${data.page - 1}">
            ← Newer
          </a>
        ` : "<span></span>"}

        ${data.hasOlder ? `
          <a href="/journal?page=${data.page + 1}">
            Older →
          </a>
        ` : "<span></span>"}

      </div>

    </section>
  `;
}

export const JOURNAL_CSS = `
  .journal {
    margin-top: 28px;
  }

  .journal h2 {
    color: #cda77c;
    font-size: 1.6rem;
    font-weight: normal;
    letter-spacing: 0.08em;
    margin-bottom: 24px;
  }

  .journal-entry {
    background: #20252d;
    border: 1px solid #49433d;
    border-radius: 12px;
    padding: 22px;
    margin-bottom: 20px;
    text-align: left;
  }

  .journal-date {
    color: #cda77c;
    font-size: 1rem;
    font-weight: normal;
    text-align: center;
    margin: 0;
  }

  .journal-ornament {
    color: #79634b;
    font-size: 0.65rem;
    text-align: center;
    margin: 14px 0 18px;
  }

  .journal-text {
    color: #d2d7df;
    font-size: 1rem;
    line-height: 1.75;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .journal-garmin {
    display: block;
    color: #b2bbc6;
    font-size: .9rem;
    line-height: 1.6;
  }

  .journal-garmin.attached {
    border-top: 1px solid #79634b;
    margin-top: 16px;
    padding-top: 12px;
  }

  .journal-garmin > span {
    display: block;
    color: #cda77c;
    margin-bottom: 3px;
  }

  .journal-text + .journal-text {
    margin-top: 18px;
    padding-top: 18px;
    border-top: 1px solid #343943;
  }

  .journal-empty {
    color: #a7adb7;
    font-style: italic;
    padding: 32px 0;
  }

  .journal-pagination {
    display: flex;
    justify-content: space-between;
    margin-top: 24px;
  }

  .journal-pagination a {
    color: #cda77c;
    text-decoration: none;
    font-size: 0.95rem;
  }

  .journal-pagination a:hover {
    text-decoration: underline;
  }
`;

