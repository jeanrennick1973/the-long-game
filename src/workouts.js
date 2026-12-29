import { dailyGarmin } from "./garmin.js";

export function day(now=new Date()) {
  return new Intl.DateTimeFormat("en-CA",{timeZone:"America/Toronto"}).format(now);
}

async function tables(db) {
  await db.prepare(`CREATE TABLE IF NOT EXISTS garmin_workouts(
    id TEXT PRIMARY KEY, workout_date TEXT NOT NULL, payload TEXT NOT NULL
  )`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS garmin_choices(
    id TEXT PRIMARY KEY, activity_id INTEGER REFERENCES activity_log(id) ON DELETE CASCADE,
    included INTEGER NOT NULL
  )`).run();
}

function sport(text) {
  return [/run|jog|treadmill|marathon|ran\b/,/cycl|bike|biking|ride|rode|peloton/,/walk|hik/,/row/,/strength|weight|lifting/,/yoga/,/swim|swam/,/ski/,/cardio/]
    .findIndex(re=>re.test(text.toLowerCase()));
}

export async function available(env,date,refresh=true) {
  const db=env.DB;
  await tables(db);
  let synced=true;
  if (refresh) {
    const items=await dailyGarmin(env.GARMIN_API_KEY,date);
    synced=!!items;
    if (items?.length) await db.batch(items.map(item=>db.prepare(`
      INSERT INTO garmin_workouts VALUES (?,?,?)
      ON CONFLICT(id) DO UPDATE SET payload=excluded.payload
      WHERE NOT EXISTS(SELECT 1 FROM garmin_choices WHERE id=excluded.id)
      AND (json_extract(excluded.payload,'$.detailed') OR NOT json_extract(garmin_workouts.payload,'$.detailed'))
    `).bind(item.id,date,JSON.stringify(item))));
  }
  const {results}=await db.prepare(`SELECT payload FROM garmin_workouts w WHERE workout_date=?
    AND NOT EXISTS(SELECT 1 FROM garmin_choices c WHERE c.id=w.id)`).bind(date).all();
  const workouts=results.map(r=>JSON.parse(r.payload)).sort((a,b)=>a.time.localeCompare(b.time));
  if (!workouts.length) return {workouts,synced};
  const entries=await db.prepare(`SELECT a.status,a.interpreted_data,
    (SELECT count(*) FROM garmin_choices c WHERE c.activity_id=a.id AND included=1) AS linked
    FROM activity_log a WHERE character_id=1 AND activity_date=?`).bind(date).all();
  // A possible manual match needs a human decision. Never auto-credit uncertainty.
  const manual=[];
  let pending=false;
  for (const row of entries.results) {
    if (row.status==="pending") { pending=true; continue; }
    const activities=JSON.parse(row.interpreted_data || "{}")?.activities ?? [];
    const moves=activities.filter(a=>a.dimensions?.includes("Move") || a.attributes?.includes("Vitality"));
    if (moves.length>row.linked) manual.push(...moves.map(a=>sport([a.title,a.activity_type,a.description].join(" "))));
  }
  for (const w of workouts) {
    const kind=sport(w.type);
    w.review=pending || manual.some(m=>m===kind || m<0 || kind<0);
  }
  return {workouts,synced};
}

export async function homeWorkouts(env) {
  const headers={"Cache-Control":"no-store"};
  if (!env.GARMIN_API_KEY) return Response.json({items:[]},{headers});
  const {workouts,synced}=await available(env,day());
  return Response.json({synced,items:workouts.map(({id,label,time,review})=>({id,label,time,review}))},{headers});
}

export async function overnight(env,now,submit) {
  if (!env.GARMIN_API_KEY) return;
  const today=day(now);
  for (const offset of [2,1]) {
    const date=new Date(Date.parse(today+"T12:00Z")-offset*86400000).toISOString().slice(0,10);
    if (date<"2027-01-01") continue;
    const {workouts,synced}=await available(env,date);
    if (!synced) continue;
    const ids=workouts.filter(w=>!w.review).map(w=>w.id);
    if (!ids.length) continue;
    const body=new URLSearchParams({activity:"",submission:crypto.randomUUID()});
    for (const id of ids) {body.append("seen",id);body.append("workout",id);}
    await submit(new Request("https://internal.invalid/activity",{method:"POST",body}),env,date);
  }
}
