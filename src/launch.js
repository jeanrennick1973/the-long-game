import { manualBackup } from "./backup.js";
import { driveAccessToken } from "./backup-auth.js";

// Kept identical to the rehearsed console scripts by tests.
export const reviewSQL=`SELECT count(*) AS entries, min(activity_date) AS earliest,
       max(activity_date) AS latest, max(id) AS last_id,
       (SELECT count(*) FROM garmin_workouts) AS workouts,
       (SELECT count(*) FROM garmin_choices) AS choices,
       (SELECT min(workout_date) FROM garmin_workouts) AS first_workout,
       (SELECT max(workout_date) FROM garmin_workouts) AS last_workout,
       (SELECT count(*) FROM submission_keys) AS submissions,
       (SELECT count(*) FROM reward_processing) AS processed,
       (SELECT count(*) FROM reward_log) AS rewards,
       (SELECT count(*) FROM lwl_events) AS events,
       (SELECT count(*) FROM activity_retries) AS retries,
       (SELECT count(*) FROM achievements) AS achievements
FROM activity_log;`;
export const tableSQL=`CREATE TABLE launch_request_2027 (
  expected_count INTEGER NOT NULL,
  expected_last_id INTEGER NOT NULL,
  expected_workouts INTEGER NOT NULL,
  expected_choices INTEGER NOT NULL
);`;
export const triggerSQL=`CREATE TRIGGER prepare_launch_2027 AFTER INSERT ON launch_request_2027
BEGIN
  -- Toronto is UTC-5 on these dates. Refuse early, late and repeated requests.
  SELECT CASE WHEN CURRENT_TIMESTAMP < '2026-12-30 05:00:00'
    OR CURRENT_TIMESTAMP >= '2027-01-01 05:00:00'
    OR (SELECT count(*) FROM launch_request_2027) <> 1
    THEN RAISE(ABORT,'Review Toronto launch date and request') END;

  SELECT CASE WHEN
    (SELECT count(*) FROM garmin_workouts) <> NEW.expected_workouts OR
    (SELECT count(*) FROM garmin_choices) <> NEW.expected_choices OR
    EXISTS (SELECT 1 FROM garmin_workouts WHERE workout_date IS NULL
      OR workout_date NOT BETWEEN '2026-12-01' AND '2026-12-31'
      OR date(workout_date,'+0 days') IS NOT workout_date) OR
    EXISTS (SELECT 1 FROM garmin_choices c
      LEFT JOIN garmin_workouts w ON w.id=c.id
      LEFT JOIN activity_log a ON a.id=c.activity_id
      WHERE w.id IS NULL OR c.included NOT IN (0,1)
        OR (c.activity_id IS NULL AND c.included<>0)
        OR (c.activity_id IS NOT NULL AND a.activity_date IS NOT w.workout_date))
    THEN RAISE(ABORT,'Review Garmin dates, choices and counts') END;

  SELECT CASE WHEN
    NEW.expected_count < 1 OR
    (SELECT count(*) FROM activity_log) <> NEW.expected_count OR
    (SELECT max(id) FROM activity_log) IS NOT NEW.expected_last_id OR
    EXISTS (SELECT 1 FROM activity_log WHERE character_id IS NOT 1
      OR activity_date IS NULL OR activity_date NOT BETWEEN '2026-12-01' AND '2026-12-31'
      OR date(activity_date,'+0 days') IS NOT activity_date)
    THEN RAISE(ABORT,'Review the test entry range') END;

  SELECT CASE WHEN
    (SELECT count(*) FROM character) <> 1 OR
    NOT EXISTS(SELECT 1 FROM character WHERE id=1) OR
    (SELECT count(*) FROM attributes) <> 5 OR
    (SELECT count(DISTINCT name) FROM attributes WHERE character_id=1
      AND name IN ('Vitality','Knowledge','Creativity','Spirit','Connection')) <> 5 OR
    EXISTS (SELECT 1 FROM achievements)
    THEN RAISE(ABORT,'Review character and achievement data') END;

  DELETE FROM garmin_choices;
  DELETE FROM garmin_workouts;
  DELETE FROM activity_retries WHERE activity_id IN (SELECT id FROM activity_log);
  DELETE FROM reward_log WHERE activity_id IN (SELECT id FROM activity_log);
  DELETE FROM reward_processing WHERE activity_id IN (SELECT id FROM activity_log);
  DELETE FROM lwl_events WHERE character_id=1 AND activity_id IN (SELECT id FROM activity_log);
  DELETE FROM activity_log WHERE character_id=1;

  UPDATE attributes SET
    rank=CASE name WHEN 'Connection' THEN 'Iron' ELSE 'Bronze' END,
    level=CASE name WHEN 'Vitality' THEN 3 WHEN 'Knowledge' THEN 5
      WHEN 'Creativity' THEN 7 WHEN 'Spirit' THEN 1 WHEN 'Connection' THEN 8 END,
    xp=0, banked_development=0, revision=revision+1
  WHERE character_id=1;

  SELECT CASE WHEN changes() <> 5 OR
    EXISTS (SELECT 1 FROM activity_retries) OR EXISTS (SELECT 1 FROM reward_log) OR
    EXISTS (SELECT 1 FROM reward_processing) OR EXISTS (SELECT 1 FROM lwl_events) OR
    EXISTS (SELECT 1 FROM garmin_workouts) OR EXISTS (SELECT 1 FROM garmin_choices) OR
    EXISTS (SELECT 1 FROM submission_keys) OR EXISTS (SELECT 1 FROM activity_log)
    THEN RAISE(ABORT,'Unexpected rows remain') END;
END;`;

const windowOpen=now=>now>=Date.parse("2026-12-30T05:00:00Z") && now<Date.parse("2027-01-01T05:00:00Z");
const marker="SELECT 1 FROM sqlite_master WHERE type='table' AND name='launch_completed_2027'";
export async function paused(db,now=Date.now()){
  return windowOpen(now) && !!await db.prepare(marker).first();
}

const expected={Vitality:["Bronze",3],Knowledge:["Bronze",5],Creativity:["Bronze",7],
  Spirit:["Bronze",1],Connection:["Iron",8]};
async function verify(db){
  const counts=await db.prepare(reviewSQL).first();
  if(Object.values(counts).some(v=>v!==null && v!==0)) return false;
  const {results}=await db.prepare("SELECT * FROM attributes WHERE character_id=1").all();
  return results.length===5 && Object.entries(expected).every(([name,[rank,level]])=>
    results.some(a=>a.name===name && a.rank===rank && a.level===level && a.xp===0 && a.banked_development===0));
}

export async function launch(request,env,page,backup=()=>manualBackup(env,driveAccessToken)){
  if(!windowOpen(Date.now())) return page("<p>Launch window closed.</p>",403);
  const db=env.DB;
  const show=body=>page('<section class="activity-panel" style="overflow-wrap:anywhere"><h2>January 2027</h2>'+body+'</section>');
  const done=await paused(db);
  const form=request.method==="POST"?await request.formData():null;
  if(!done){
    const counts=await db.prepare(reviewSQL).first();
    const {entries,last_id,workouts,choices,earliest,latest,first_workout,last_workout,achievements}=counts;
    if(!entries || achievements || [earliest,latest,first_workout,last_workout].some(d=>d && !/^2026-12-\d\d$/.test(d)))
      return show("<p>Reset blocked. Review dates, entry count and achievements in D1.</p>");
    const signature=Object.values(counts).join("|");
    if(!form) return show(`<p>${entries} December entries · ${workouts} cached workouts · ${choices} workout choices</p>
      <p>Review your <a href="/journal">Journal</a> first. Close other Home tabs.</p>
      <p>This permanently clears all December entries, rewards, LWL events and cached workouts after a verified Drive backup. Your profile, connections and Garmin account stay intact.</p>
      <p>Logging resumes January 1 at midnight in Toronto.</p>
      <form method="post"><input type="hidden" name="review" value="${signature}">
      <button name="action" value="reset">Back up and reset test data</button></form>`);
    if(form.get("action")!=="reset" || form.get("review")!==signature)
      return show("<p>Data changed. Reopen this page to review it again.</p>");
    const before=await backup();
    if(!before.hash || before.error) return show("<p>Backup verification failed. Nothing was cleared.</p>");
    try {
      if(Object.values(await db.prepare(reviewSQL).first()).join("|")!==signature)
        return show("<p>Counts changed during backup. Nothing was cleared.</p>");
      await db.batch([
        db.prepare(tableSQL),db.prepare(triggerSQL),
        db.prepare("INSERT INTO launch_request_2027 VALUES(?,?,?,?)").bind(entries,last_id,workouts,choices),
        db.prepare("DROP TABLE launch_request_2027"),
        db.prepare("CREATE TABLE launch_completed_2027 (id INTEGER PRIMARY KEY, original TEXT, clean TEXT)"),
        db.prepare("INSERT INTO launch_completed_2027 VALUES(1,?,NULL)").bind(before.name)
      ]);
    } catch {
      return show("<p>Reset could not be confirmed. Reopen this page to check its status.</p><p>Verified backup · "+before.name+"</p>");
    }
  }
  const state=await db.prepare("SELECT * FROM launch_completed_2027 WHERE id=1").first();
  const original="<p>Before · "+state.original+"</p>";
  if(!await verify(db)) return show(original+"<p>Reset recorded but verification failed. Check D1 before continuing.</p>");
  let clean=state.clean;
  if(!clean && form && (!done || form.get("action")==="backup")){
    const after=await backup();
    if(after.hash && !after.error){
      clean=after.name;
      await db.prepare("UPDATE launch_completed_2027 SET clean=? WHERE id=1").bind(clean).run();
    }
  }
  return show("<p>Reset verified. All five starting attributes match, with zero XP and development. Logging resumes January 1.</p>"+original+
    (clean?"<p>After · "+clean+"</p><p>Both Drive backups verified.</p>":
    '<p>Clean backup pending.</p><form method="post"><button name="action" value="backup">Back up clean state</button></form>'));
}
