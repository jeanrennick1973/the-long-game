import { trendLines } from "../static-icons/training.js";
import { trainingHistory } from "./garmin.js";
import { applyProgress } from "./rewards.js";
import { day } from "./workouts.js";

const before=(date,n)=>new Date(Date.parse(date)-86400000*n).toISOString().slice(0,10);

export async function assessTraining(env,now) {
  const date=day(now).slice(0,7)+"-01";
  if(date<"2027-02-01" || !env.GARMIN_API_KEY) return;
  const db=env.DB;
  await db.prepare(`CREATE TABLE IF NOT EXISTS training_reviews(
    review_date TEXT PRIMARY KEY, awards TEXT NOT NULL
  )`).run();
  if(await db.prepare("SELECT 1 FROM training_reviews WHERE review_date=?").bind(date).first()) return;
  const end=before(date,1);
  const rows=await trainingHistory(env.GARMIN_API_KEY,before(date,180),end);
  const tables=await db.prepare("SELECT name FROM sqlite_master WHERE name='garmin_choices'").first();
  const skipped=tables ? (await db.prepare("SELECT id FROM garmin_choices WHERE included=0").all()).results : [];
  const excluded=new Set(skipped.map(r=>r.id));
  const candidates=[];
  trendLines(rows.filter(r=>!excluded.has(r.id)),end,candidates);
  const recent=await db.prepare("SELECT awards FROM training_reviews WHERE review_date>?")
    .bind(before(date,90)).all();
  const cooling=new Set(recent.results.flatMap(r=>JSON.parse(r.awards).map(a=>a.sport)));
  const awards=candidates.filter(a=>!cooling.has(a.sport));
  // The unique month and the guarded attribute update commit or roll back together.
  const writes=[db.prepare("INSERT INTO training_reviews(review_date,awards) VALUES(?,?)")
    .bind(date,JSON.stringify(awards))];
  if(awards.length){
    const v=await db.prepare("SELECT * FROM attributes WHERE character_id=1 AND name='Vitality'").first();
    if(!v) throw Error("Missing Vitality");
    const next=applyProgress(v,0,awards.reduce((sum,a)=>sum+a.units,0));
    writes.push(db.prepare(`UPDATE attributes SET rank=?,level=?,xp=?,banked_development=?,revision=?
      WHERE id=? AND character_id=1`).bind(next.rank,next.level,next.xp,next.banked_development,v.revision+1,v.id));
  }
  await db.batch(writes);
}
