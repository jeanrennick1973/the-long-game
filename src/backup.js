const files = "https://www.googleapis.com/drive/v3/files";
const folderType = "application/vnd.google-apps.folder";
const identifier = name => '"' + name.replaceAll('"', '""') + '"';
const schema = `SELECT type,name,tbl_name,sql FROM sqlite_master
  WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*'
  AND name NOT GLOB '_cf_*' AND tbl_name NOT GLOB '_cf_*'
  AND tbl_name NOT IN ('backup_auth','backup_runs') ORDER BY rowid`;

// Use SQLite literals so integer IDs never pass through JavaScript numbers.
// Restore into an empty database, installing triggers only after loading the rows.
export async function snapshot(db) {
  const objects = (await db.prepare(schema).all()).results;
  const tables = objects.filter(o => o.type === "table");
  if (!["activity_log", "attributes"].every(n => tables.some(t => t.name === n)) ||
      tables.some(t => /CREATE VIRTUAL TABLE/i.test(t.sql))) throw Error("schema");
  const info = await db.batch(tables.map(t =>
    db.prepare("PRAGMA table_info(" + identifier(t.name) + ")")));
  const selects = tables.map((t, i) => {
    const columns = info[i].results.map(c => identifier(c.name));
    const literals = columns.map(c =>
      `CASE WHEN typeof(${c})='text' AND instr(${c},char(0))>0
       THEN 'CAST(X'''||hex(${c})||''' AS TEXT)' ELSE quote(${c}) END`);
    return db.prepare("SELECT " + literals.join("||','||") +
      " AS vals FROM " + identifier(t.name));
  });
  const [current, ...data] = await db.batch([db.prepare(schema), ...selects]);
  if (JSON.stringify(current.results) !== JSON.stringify(objects)) throw Error("schema changed");
  const lines = ["PRAGMA defer_foreign_keys=ON;", ...tables.map(t => t.sql + ";")];
  tables.forEach((t,i) => {
    const cols = info[i].results.map(c => identifier(c.name)).join(",");
    const prefix = "INSERT INTO " + identifier(t.name) + "(" + cols + ") VALUES(";
    for (const row of data[i].results) {
      if (typeof row.vals !== "string") throw Error("missing row");
      lines.push(prefix + row.vals + ");");
    }
  });
  for (const o of objects) if (o.type !== "table") lines.push(o.sql + ";");
  return new TextEncoder().encode(lines.join("\n") + "\n");
}

async function drive(url, token, options = {}) {
  const response = await fetch(url, {
    ...options, redirect: "manual",
    headers: { ...options.headers, Authorization: "Bearer " + token }
  });
  if (!response.ok) throw Error("Drive request failed");
  return response;
}

async function folder(token, name, parent) {
  const q = `trashed=false and mimeType='${folderType}' and name='${name}' and '${parent}' in parents`;
  const query = new URLSearchParams({q, fields:"files(id,shared)", spaces:"drive"});
  const list = await (await drive(files + "?" + query, token)).json();
  if (list.files.length > 1 || (list.files.length && list.files[0].shared !== false)) throw Error("ambiguous or shared folder");
  if (list.files.length) return list.files[0].id;
  const created = await drive(files + "?fields=id,shared", token, {
    method:"POST", headers:{"Content-Type":"application/json"},
    body:JSON.stringify({name, mimeType:folderType, parents:[parent]})
  });
  const result = await created.json();
  if (!result.id || result.shared !== false) throw Error("folder unavailable");
  return result.id;
}

export function manualBackup(env, getToken) {
  return upload(env, getToken, "Manual");
}

async function upload(env, getToken, kind, period) {
  let stage = "refresh";
  try {
    const token = await getToken(env);
    stage = "snapshot";
    const bytes = await snapshot(env.DB);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
    stage = "folder";
    const root = await folder(token, "The Long Game — Backups", "root");
    const parent = await folder(token, kind, root);
    const name = period ? scheduledName(kind, period) : "The-Long-Game-" + new Date().toISOString().replaceAll(":","-") + ".sql";
    stage = "upload";
    const start = await drive("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,size,sha256Checksum", token, {
      method:"POST", headers:{"Content-Type":"application/json", "X-Upload-Content-Type":"application/octet-stream"},
      body:JSON.stringify({name,parents:[parent]})
    });
    const target = new URL(start.headers.get("Location"));
    if (target.origin !== "https://www.googleapis.com") throw Error("unexpected upload host");
    const uploaded = await drive(target, token, {
      method:"PUT", headers:{"Content-Type":"application/octet-stream"}, body:bytes
    });
    stage = "verify";
    const file = await uploaded.json();
    if (!file.id || Number(file.size) !== bytes.length || file.sha256Checksum !== hash)
      throw Error("unverified");
    return {name, size:bytes.length, hash, parent, id:file.id};
  } catch {
    return {error:stage};
  }
}

const scheduledName = (kind, period) => `The-Long-Game-${kind}-${period}.sql`;
const limits = { Weekly:8, Monthly:12 };

// The two UTC triggers both fall after midnight in Toronto, including DST changes.
// Label each snapshot by the period that just ended.
export function due(now) {
  const local = new Intl.DateTimeFormat("en-CA", {
    timeZone:"America/Toronto", year:"numeric", month:"2-digit", day:"2-digit"
  }).formatToParts(now);
  const part = key => Number(local.find(p => p.type === key).value);
  const yesterday = new Date(Date.UTC(part("year"), part("month")-1, part("day")-1));
  const date = yesterday.toISOString().slice(0,10);
  const jobs = [];
  if (yesterday.getUTCDay() === 0) jobs.push(["Weekly", date]);
  if (part("day") === 1) jobs.push(["Monthly", date.slice(0,7)]);
  if (date.endsWith("-12-31")) jobs.push(["Annual", date.slice(0,4)]);
  return jobs;
}

async function setup(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS backup_runs (
    kind TEXT, period TEXT, status TEXT, started INTEGER,
    file_id TEXT, parent TEXT, digest TEXT, PRIMARY KEY(kind,period)
  )`).run();
}

export async function scheduleStatus(db) {
  if (!await db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='backup_runs'").first())
    return "";
  const rows = (await db.prepare("SELECT kind,period,status FROM backup_runs WHERE status<>'archived' ORDER BY started DESC LIMIT 6").all()).results;
  return rows.filter(r => ["Weekly","Monthly","Annual"].includes(r.kind) &&
    /^\d{4}(-\d\d){0,2}$/.test(r.period)).map(r =>
    `<p>${r.kind} · ${r.period} · ${r.status === "verified" ? "Verified" :
      r.status === "running" ? "In progress" : "Failed"}</p>`).join("");
}

// Only previously verified scheduled files qualify. Leave moved, renamed,
// modified or shared files untouched. Never permanently delete a file.
async function prune(db, token, kind, parent) {
  if (!Object.hasOwn(limits,kind)) return;
  const {results} = await db.prepare(`SELECT * FROM backup_runs
    WHERE kind=? AND status='verified' AND parent=?
    ORDER BY period DESC LIMIT 3 OFFSET ?`).bind(kind,parent,limits[kind]).all();
  for (const row of results) {
    const url = files + "/" + encodeURIComponent(row.file_id);
    const file = await (await drive(url+"?fields=name,shared,parents,trashed,sha256Checksum",token)).json();
    if (!file.trashed && file.shared === false && file.parents?.includes(parent) &&
        file.name === scheduledName(kind,row.period) && file.sha256Checksum === row.digest) {
      await drive(url,token,{method:"PATCH",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({trashed:true})});
    }
    await db.prepare("UPDATE backup_runs SET status='archived' WHERE kind=? AND period=?")
      .bind(kind,row.period).run();
  }
}

export async function runSchedule(env, getToken, now) {
  const jobs = due(now);
  if (!jobs.length) return;
  const db = env.DB;
  await setup(db);
  const failures = [];
  for (const [kind,period] of jobs) {
    const claim = await db.prepare(`INSERT INTO backup_runs(kind,period,status,started)
      VALUES(?,?,'running',?) ON CONFLICT(kind,period) DO UPDATE SET
      status='running',started=excluded.started WHERE status='failed'
      OR (status='running' AND started < excluded.started-1800000)`)
      .bind(kind,period,Date.now()).run();
    if (!claim.meta.changes) continue;
    const result = await upload(env,getToken,kind,period);
    if (result.error) {
      failures.push(kind+" "+result.error);
      await db.prepare("UPDATE backup_runs SET status='failed' WHERE kind=? AND period=?")
        .bind(kind,period).run();
      continue;
    }
    await db.prepare(`UPDATE backup_runs SET status='verified',file_id=?,parent=?,digest=?
      WHERE kind=? AND period=?`).bind(result.id,result.parent,result.hash,kind,period).run();
    if (Object.hasOwn(limits,kind)) {
      try {
        await prune(db,await getToken(env),kind,result.parent);
      } catch {
        failures.push(kind+" retention");
      }
    }
  }
  if (failures.length) throw Error("Scheduled backup failed: "+failures.join(", "));
}
