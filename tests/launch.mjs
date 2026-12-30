import worker from "../src/index.js";
import { BASE_URL } from "../src/auth.js";
import { readFileSync } from "node:fs";
import { snapshot } from "../src/backup.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { submitActivity } from "../src/activity.js";
import { getJournal } from "../src/journal.js";
import { getChronicle } from "../src/chronicle.js";
import { getCharacter } from "../src/character.js";
import { getLwlDashboard } from "../src/lwl-dashboard.js";

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE character(id INTEGER PRIMARY KEY,birth_date);
    INSERT INTO character VALUES(1,'1973-06-20');
    CREATE TABLE activity_log(id INTEGER PRIMARY KEY, character_id, activity_date,
      original_input, status, interpreted_data, created_at DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE attributes(id INTEGER PRIMARY KEY,character_id,name,rank,level,xp,banked_development,revision);
    CREATE TABLE reward_processing(activity_id UNIQUE REFERENCES activity_log(id),rule_version);
    CREATE TABLE reward_log(activity_id REFERENCES activity_log(id),attribute_id,xp_awarded,development_awarded,reason,rule_version);
    CREATE TABLE lwl_events(activity_id REFERENCES activity_log(id),activity_index,character_id,activity_date,dimension,category,
      subcategory,base_engagement,engagement_awarded,highlight_points,rule_version);
    INSERT INTO attributes VALUES (1,1,'Vitality','Bronze',3,0,0,1),
      (2,1,'Knowledge','Bronze',5,0,0,1),(3,1,'Creativity','Bronze',7,0,0,1),
      (4,1,'Spirit','Bronze',1,0,0,1),(5,1,'Connection','Iron',8,0,0,1);
  `);
  const env = {GEMINI_API_KEY:"mock", DB:{
    prepare(sql) {
      const stmt = db.prepare(sql);
      const bind = (...args) => ({
        all:()=>({results:stmt.all(...args)}), first:()=>stmt.get(...args),
        run:()=>{const {changes,lastInsertRowid}=stmt.run(...args);
          return {meta:{changes,last_row_id:lastInsertRowid}};}
      });
      return {bind,...bind()};
    },
    batch(statements) {
      db.exec("BEGIN");
      try {const results=statements.map(s=>s.run()); db.exec("COMMIT"); return results;}
      catch(error){db.exec("ROLLBACK"); throw error;}
    }
  }};
  return {db,env};
}

test("Toronto midnight renews annual milestones and LWL while preserving progress and journal", async t => {
  const {db,env} = fixture(t);
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-01-01T04:59:59Z")});
  const run = {title:"5 km run",classification:"routine",attributes:["Vitality"],
    distance_km:5, dimensions:["Move"],highlights:[],development:[],
    lwl_categories:[{dimension:"Move",category:"endurance",subcategory:"running"}]};
  let activities = [run];
  t.mock.method(globalThis,"fetch",async()=>Response.json({
    candidates:[{content:{parts:[{text:JSON.stringify({activities})}]}}]
  }));
  async function submit(text) {
    const response = await submitActivity(new Request("https://example.org/activity",
      {method:"POST",body:new URLSearchParams({submission:crypto.randomUUID(),activity:text})}),env);
    assert.match(response.headers.get("Location"),/submitted=1/);
  }
  const xp = async () => (await getCharacter(env)).attributes[0].xp;
  await submit("Ran 5 km.");
  const old = await getLwlDashboard(env);
  assert.equal(old.year,"2026");
  assert.ok(old.scores.some(s=>s.total>0));
  assert.equal(await xp(),35);
  t.mock.timers.tick(1000);
  const next = await getLwlDashboard(env);
  assert.equal(next.year,"2027");
  assert.ok(next.scores.every(s=>s.total===0));
  assert.equal(await xp(),35);
  await submit("Ran 5 km.");
  assert.equal(await xp(),70);
  assert.deepEqual((await getLwlDashboard(env)).scores,old.scores);
  await submit("Ran another 5 km.");
  assert.equal(await xp(),80);
  assert.equal((await getChronicle(env)).months.length,2);
  activities = [];
  await submit("Yesterday was quiet.");
  assert.equal(await xp(),80);
  const {days}=await getJournal(env);
  assert.deepEqual(days.map(d=>d.date),["2027-01-01","2026-12-31"]);
  assert.equal(days[0].entries.at(-1).text,"Yesterday was quiet.");
  assert.equal(db.prepare("SELECT count(*) n FROM lwl_events").get().n,3);
});

const script = name => readFileSync(new URL("../scripts/"+name+".sql",import.meta.url),"utf8");
function rehearsal(t) {
  const {db,env} = fixture(t);
  db.function("current_timestamp",()=>"2026-12-31 22:00:00");
  db.exec(`
    CREATE TRIGGER attribute_revision_guard BEFORE UPDATE ON attributes FOR EACH ROW
      WHEN NEW.revision != OLD.revision + 1 BEGIN SELECT RAISE(ABORT,'Attribute revision conflict'); END;
    CREATE TABLE achievements(id INTEGER PRIMARY KEY AUTOINCREMENT, character_id INTEGER NOT NULL REFERENCES character(id),
      activity_id INTEGER REFERENCES activity_log(id), achievement_key TEXT NOT NULL,title TEXT NOT NULL,
      description TEXT,category TEXT NOT NULL,scope TEXT NOT NULL,scope_key TEXT NOT NULL,
      achieved_date TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(character_id,achievement_key,scope,scope_key));
    CREATE TABLE activity_retries(activity_id INTEGER REFERENCES activity_log(id) ON DELETE CASCADE,
      stage TEXT,attempts INTEGER,retry_after INTEGER,PRIMARY KEY(activity_id,stage));
    CREATE TABLE submission_keys(token TEXT PRIMARY KEY NOT NULL,
      activity_id INTEGER NOT NULL UNIQUE REFERENCES activity_log(id) ON DELETE CASCADE);
    CREATE TABLE character_profile(character_id INTEGER PRIMARY KEY REFERENCES character(id),data TEXT);
    INSERT INTO character_profile VALUES(1,'{"interests":"test profile"}');
    CREATE TABLE garmin_workouts(id TEXT PRIMARY KEY,workout_date TEXT NOT NULL,payload TEXT NOT NULL);
    CREATE TABLE garmin_choices(id TEXT PRIMARY KEY,activity_id INTEGER REFERENCES activity_log(id) ON DELETE CASCADE,included INTEGER NOT NULL);
    CREATE TABLE backup_auth(id INTEGER PRIMARY KEY,ciphertext TEXT);
    CREATE TABLE backup_runs(kind TEXT,period TEXT,status TEXT);
    INSERT INTO backup_auth VALUES(1,'placeholder');
    INSERT INTO backup_runs VALUES('Weekly','2026-12-27','verified');
    INSERT INTO activity_log(id,character_id,activity_date,original_input,status,interpreted_data)
      VALUES(1,1,'2026-12-19','Test','rewarded','{"activities":[]}'),
            (4,1,'2026-12-27','Test retry','pending',NULL);
    INSERT INTO garmin_workouts VALUES('1','2026-12-19','{}'),('2','2026-12-19','{}'),
      ('3','2026-12-27','{}'),('4','2026-12-30','{}');
    INSERT INTO garmin_choices VALUES('1',1,1),('2',1,0),('3',NULL,0);
    INSERT INTO submission_keys VALUES('sample-key',1);
    INSERT INTO activity_retries VALUES(4,'pending',1,0);
    INSERT INTO reward_log VALUES(1,1,10,0,'Test','0.1');
    INSERT INTO reward_processing VALUES(1,'0.1');
    INSERT INTO lwl_events VALUES(1,0,1,'2026-12-19','Move','endurance','running',100,100,0,'0.2');
    UPDATE attributes SET rank='Silver',level=0,xp=5,banked_development=27,revision=revision+1
      WHERE name IN ('Vitality','Creativity','Knowledge');
  `);
  return {db,env};
}
const request = "INSERT INTO launch_request_2027 VALUES(2,4,4,3)";
const review = db => ({...db.prepare(script("launch-review")).get()});
async function restoreCopy(t, db) {
  const data = await snapshot({
    prepare(sql) { return {all:()=>({results:db.prepare(sql).all()})}; },
    batch:queries=>queries.map(q=>q.all())
  });
  const sql = new TextDecoder().decode(data);
  assert.doesNotMatch(sql,/backup_auth|backup_runs|launch_request_2027/);
  const copy = new DatabaseSync(":memory:");
  t.after(()=>copy.close());
  copy.exec("PRAGMA foreign_keys=ON; BEGIN;"+sql+"\nCOMMIT;");
  assert.equal(copy.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
  assert.equal(copy.prepare("PRAGMA foreign_key_check").get(),undefined);
  return copy;
}

test("restore both sides of launch, retain backup state and score a fresh entry",async t=>{
  const {db,env}=rehearsal(t);
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-01-01T05:01:00Z")});
  const before=review(db);
  assert.equal((await getCharacter(env)).rank,"Silver");
  const oldCopy=await restoreCopy(t,db);
  assert.deepEqual(review(oldCopy),before);
  assert.equal(before.workouts,4);
  assert.equal(before.choices,3);
  db.exec(script("launch-prepare"));
  assert.deepEqual(review(db),before);
  db.exec(request);
  assert.throws(()=>db.exec(request));
  db.exec("DROP TABLE launch_request_2027");
  assert.equal(db.prepare("SELECT count(*) n FROM submission_keys").get().n,0);
  assert.equal(db.prepare("SELECT ciphertext FROM backup_auth").get().ciphertext,"placeholder");
  assert.equal(db.prepare("SELECT status FROM backup_runs").get().status,"verified");
  const current=await getCharacter(env);
  assert.equal(current.rank,"Bronze");
  assert.equal(current.age,53);
  assert.deepEqual(current.attributes.map(a=>[a.name,a.rank,a.level,a.revision]),[
    ["Vitality","Bronze",3,3],["Knowledge","Bronze",5,3],["Creativity","Bronze",7,3],
    ["Spirit","Bronze",1,2],["Connection","Iron",8,2]]);
  assert.ok(current.attributes.every(a=>a.xp===0 && a.banked_development===0));
  assert.deepEqual((await getChronicle(env)).months,[]);
  assert.deepEqual((await getJournal(env)).days,[]);
  assert.ok((await getLwlDashboard(env)).scores.every(s=>s.total===0));
  const clean=await restoreCopy(t,db);
  for(const store of [oldCopy,db,clean]) {
    assert.equal(store.prepare("SELECT data FROM character_profile").get().data,'{"interests":"test profile"}');
  }
  assert.deepEqual(review(clean),{entries:0,earliest:null,latest:null,last_id:null,
    workouts:0,choices:0,first_workout:null,last_workout:null,submissions:0,
    processed:0,rewards:0,events:0,retries:0,achievements:0});
  assert.throws(()=>clean.exec("UPDATE attributes SET xp=100"),/revision conflict/);
  t.mock.method(globalThis,"fetch",async()=>Response.json({
    candidates:[{content:{parts:[{text:JSON.stringify({activities:[{
      title:"Piano",classification:"routine",attributes:["Creativity"],development:[],highlights:[],
      dimensions:["Create"],lwl_categories:[{dimension:"Create",category:"music",subcategory:"piano"}]
    }]})}]}}]
  }));
  await submitActivity(new Request("https://example.org/activity",
    {method:"POST",body:new URLSearchParams({submission:crypto.randomUUID(),activity:"Played familiar pieces."})}),env);
  assert.equal(review(db).rewards,1);
  assert.equal(review(db).events,1);
  assert.equal((await getCharacter(env)).attributes[2].xp,10);
});

test("reset rejects unexpected data, stale counts and late failures atomically",t=>{
  const {db}=rehearsal(t);
  db.exec(script("launch-prepare"));
  for (const change of [
    "UPDATE garmin_workouts SET workout_date='2027-01-01' WHERE id='4'",
    "UPDATE garmin_workouts SET workout_date='2026-12-20' WHERE id='1'",
    "UPDATE garmin_choices SET id='orphan' WHERE id='3'",
    "INSERT INTO garmin_choices VALUES('4',NULL,0)",
    "INSERT INTO garmin_workouts VALUES('5','2026-12-31','{}')",
    "UPDATE activity_log SET activity_date='2027-01-01'",
    "UPDATE activity_log SET character_id=2",
    "INSERT INTO activity_log(id,character_id,activity_date) VALUES(9,1,'2026-12-31')",
    "UPDATE attributes SET name='Unknown',revision=revision+1 WHERE id=1",
    "INSERT INTO achievements(character_id,achievement_key,title,category,scope,scope_key,achieved_date) VALUES(1,'x','x','x','x','x','2026-12-31')",
    "CREATE TRIGGER fail_late BEFORE UPDATE ON attributes WHEN OLD.id=5 BEGIN SELECT RAISE(ABORT,'forced'); END"
  ]) {
    db.exec("SAVEPOINT scenario;"+change);
    const before=review(db);
    assert.throws(()=>db.exec(request),/Review|forced/);
    assert.deepEqual(review(db),before);
    assert.equal(db.prepare("SELECT sum(xp) n FROM attributes").get().n,15);
    db.exec("ROLLBACK TO scenario; RELEASE scenario");
  }
  assert.throws(()=>db.exec("INSERT INTO launch_request_2027 VALUES(2,3,4,3)"),/Review/);
});

test("launch pages are private and render correctly before the first entry",async t=>{
  const {env}=fixture(t);
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-01-01T05:00:00Z")});
  Object.assign(env,{GOOGLE_CLIENT_ID:"test",GOOGLE_CLIENT_SECRET:"test",
    SESSION_SECRET:"local-only",ALLOWED_EMAIL:"test@example.org"});
  t.mock.method(globalThis,"fetch",async url=>Response.json(url.includes("userinfo")
    ? {email_verified:true,email:env.ALLOWED_EMAIL} : {access_token:"test"}));
  const get = (path,cookie="")=>worker.fetch(new Request(BASE_URL+path,{headers:{cookie}}),env);
  const cookieOf = res=>res.headers.getSetCookie()[0].split(";")[0];
  const start=await get("/auth/login");
  const state=new URL(start.headers.get("Location")).searchParams.get("state");
  const cookie=cookieOf(await get("/auth/callback?state="+state+"&code=mock",cookieOf(start)));
  for (const [path,expected] of Object.entries({
    "/":/What did you do today/, "/character":/Bronze Rank/, "/journal":/No entries yet/,
    "/chronicle":/The pages await their first story/, "/lwl":/2027/
  })) {
    if (path!=="/") assert.equal((await get(path)).status,401);
    const res=await get(path,cookie);
    assert.equal(res.status,200);
    const html=await res.text();
    assert.match(html,expected);
    if (path==="/") assert.doesNotMatch(html,/Bronze Rank|0\.00 \/ 100/);
    if (path==="/lwl") assert.equal(html.match(/0\.00 \/ 100/g)?.length,8);
  }
});

test("launch window follows Toronto midnight and blocks repeated use",t=>{
  const {db}=rehearsal(t);
  db.exec(script("launch-prepare"));
  for(const [utc,allowed] of [
    ["2026-12-30 04:59:59",false],["2026-12-30 05:00:00",true],
    ["2027-01-01 04:59:59",true],["2027-01-01 05:00:00",false]
  ]){
    db.function("current_timestamp",()=>utc);
    db.exec("SAVEPOINT clock");
    if(allowed){
      db.exec(request);
      assert.throws(()=>db.exec(request),/Toronto/);
    }else assert.throws(()=>db.exec(request),/Toronto/);
    db.exec("ROLLBACK TO clock; RELEASE clock");
    assert.equal(review(db).workouts,4);
  }
});

import { calculateDimensionScore, DIMENSIONS, getEngagementAward, getQuarterStart } from "../src/lwl.js";
import { LWL_CATEGORIES } from "../src/catalogue.js";
import { allocateRewards } from "../src/rewards.js";
import { interpretActivity } from "../src/ai.js";

test("all eight LWL dimensions reach the component limits and repetition resets quarterly",()=>{
  assert.equal(DIMENSIONS.length,8);
  for(const dimension of DIMENSIONS){
    const events=LWL_CATEGORIES[dimension].map(category=>({dimension,category,
      engagement_awarded:12000,highlight_points:10}));
    const s=calculateDimensionScore(dimension,events);
    assert.deepEqual([s.engagement,s.variety,s.highlights,s.total],[50,30,20,100]);
    assert.equal(calculateDimensionScore(dimension,[]).total,0);
  }
  assert.equal(getQuarterStart("2027-03-31"),"2027-01-01");
  assert.equal(getQuarterStart("2027-04-01"),"2027-04-01");
  assert.deepEqual([49,50,100].map(n=>getEngagementAward("Move","routine",100,n)),[100,50,25]);
  assert.deepEqual([4,5,15].map(n=>getEngagementAward("Learn","language",500,n)),[500,250,125]);
  for(const d of ["Explore","Challenge"]) assert.equal(getEngagementAward(d,"test",500,100),500);
});

test("AI response handling keeps the strongest supported tier per attribute and excludes ineligible media",async t=>{
  const item={title:"Piano",classification:"routine",attributes:["Creativity"],dimensions:["Create"],
    highlights:[],lwl_categories:[{dimension:"Create",category:"music",subcategory:"piano"}]};
  const activities=[item,{...item,development:[
    {attribute:"Creativity",tier:"practice",evidence:"Practised the passage"},
    {attribute:"Creativity",tier:"improvement",evidence:"Reached tempo"},
    {attribute:"Creativity",tier:"mastery",evidence:" "},
    {attribute:"Vitality",tier:"major",evidence:"Wrong attribute"}
  ]},{...item,media_status:"excluded",title:"Background TV"}];
  t.mock.method(globalThis,"fetch",async()=>Response.json({
    candidates:[{content:{parts:[{text:JSON.stringify({activities})}]}}]
  }));
  const result=await interpretActivity("Played piano twice, reached tempo the second time. TV on in background.",
    {GEMINI_API_KEY:"mock"},undefined,"2027-01-01");
  assert.deepEqual(allocateRewards(result).map(r=>[r.attribute,r.xp_awarded,r.development_awarded]),
    [["Creativity",10,0],["Creativity",10,5]]);
  assert.equal(result.activities[2].classification,"excluded");
});

import { launch,paused,reviewSQL,triggerSQL,tableSQL } from "../src/launch.js";

test("private launch uses rehearsed SQL, fails closed and only retries the clean backup",async t=>{
  assert.equal(tableSQL+"\n\n"+triggerSQL,script("launch-prepare").slice(script("launch-prepare").indexOf("CREATE TABLE")).trim());
  assert.equal(reviewSQL,script("launch-review").trim());
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-30T23:00Z")});
  const {db,env}=rehearsal(t);
  db.function("current_timestamp",()=>"2026-12-30 23:00:00");
  // D1 defers statement compilation until the batch is executed.
  const prepare=env.DB.prepare;
  env.DB.prepare=sql=>{
    const deferred=(...args)=>({run:()=>prepare(sql).bind(...args).run()});
    return {first:()=>prepare(sql).first(),all:()=>prepare(sql).all(),bind:deferred,...deferred()};
  };
  const before=review(db);
  let calls=0;
  const backup=async()=>++calls===1||calls===3?{error:"verify"}:{hash:"verified",name:"backup-"+calls};
  const send=(action,review="")=>launch(new Request(BASE_URL+"/launch-2027",action?
    {method:"POST",body:new URLSearchParams({action,review})}:{}),env,s=>s,backup);
  const token=(await send()).match(/name="review" value="([^"]+)"/)[1];
  assert.match(await send("reset","old"),/Data changed/);
  assert.equal(calls,0);
  assert.match(await send("reset",token),/Nothing was cleared/);
  assert.deepEqual(review(db),before);
  assert.match(await send("reset",token),/Clean backup pending/);
  assert.equal(review(db).entries,0);
  assert.ok(await paused(env.DB));
  assert.match(await send("reset",token),/Clean backup pending/);
  assert.equal(calls,3);
  assert.match(await send("backup"),/Both Drive backups verified/);
  assert.match(await send(),/backup-2.*backup-4/);
  assert.equal(calls,4);
  t.mock.timers.tick(Date.parse("2027-01-01T05:00Z")-Date.now());
  assert.equal(await paused(env.DB),false);
  assert.match(await send("reset",token),/closed/);
});
