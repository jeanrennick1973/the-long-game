const files = "https://www.googleapis.com/drive/v3/files";
const folderType = "application/vnd.google-apps.folder";
const identifier = name => '"' + name.replaceAll('"', '""') + '"';
const schema = `SELECT type,name,tbl_name,sql FROM sqlite_master
  WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*'
  AND name NOT GLOB '_cf_*' AND tbl_name NOT GLOB '_cf_*'
  AND tbl_name <> 'backup_auth' ORDER BY rowid`;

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

export async function manualBackup(env, getToken) {
  let stage = "refresh";
  try {
    const token = await getToken(env);
    stage = "snapshot";
    const bytes = await snapshot(env.DB);
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,"0")).join("");
    stage = "folder";
    const root = await folder(token, "The Long Game — Backups", "root");
    const parent = await folder(token, "Manual", root);
    const name = "The-Long-Game-" + new Date().toISOString().replaceAll(":","-") + ".sql";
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
    return {name, size:bytes.length};
  } catch {
    return {error:stage};
  }
}
