import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { recoverSavedEntry } from "../src/recovery.js";
import { submitActivity } from "../src/activity.js";

const original = "Played familiar pieces.";
const result = { activities: [{
  title: "Piano", classification: "routine", attributes: ["Creativity"],
  dimensions: ["Create"], highlights: [], development: [],
  lwl_categories: [{dimension:"Create", category:"music", subcategory:"piano"}]
}] };
const response = () => Response.json({
  candidates:[{content:{parts:[{text:JSON.stringify(result)}]}}]
});

function fixture(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE activity_log(id INTEGER PRIMARY KEY, character_id, activity_date,
      original_input, status, interpreted_data, created_at DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE attributes(id INTEGER PRIMARY KEY,character_id,name,rank,level,xp,banked_development,revision);
    INSERT INTO attributes VALUES(1,1,'Creativity','Bronze',7,0,0,0);
    CREATE TABLE reward_processing(activity_id UNIQUE,rule_version);
    CREATE TABLE reward_log(activity_id,attribute_id,xp_awarded,development_awarded,reason,rule_version);
    CREATE TABLE lwl_events(activity_id,activity_index,character_id,activity_date,dimension,category,
      subcategory,base_engagement,engagement_awarded,highlight_points,rule_version);
  `);
  const env = { GEMINI_API_KEY:"mock", DB: {
    prepare(sql) {
      const stmt = db.prepare(sql);
      return { run:()=>stmt.run(), bind(...args) {
        return {
          first:()=>stmt.get(...args),
          all:()=>({results:stmt.all(...args)}),
          run:()=>{
            const {changes,lastInsertRowid}=stmt.run(...args);
            return {meta:{changes,last_row_id:lastInsertRowid}};
          }
        };
      }};
    },
    batch(statements) {
      db.exec("BEGIN");
      try {
        const results=statements.map(s=>s.run());
        db.exec("COMMIT");
        return results;
      } catch (e) {
        db.exec("ROLLBACK");
        throw e;
      }
    }
  }};
  function add(status = "pending", owner = 1) {
    db.prepare(`INSERT INTO activity_log(character_id,activity_date,original_input,status,interpreted_data,created_at)
      VALUES(?,'2026-12-31',?,?,?,datetime('now','-1 day'))`).run(
      owner,original,status,status === "pending" ? null : JSON.stringify(result));
  }
  return {db, env, add, retry:()=>recoverSavedEntry(env),
    due:()=>db.exec("UPDATE activity_retries SET retry_after=0"),
    get:sql=>db.prepare(sql).get()};
}

test("simultaneous opens process once and preserve original date and words",async t=>{
  const {retry,add,get}=fixture(t);
  add();
  const api=t.mock.method(globalThis,"fetch",async()=>response());
  await Promise.all([retry(),retry(),retry()]);
  await retry();
  assert.equal(api.mock.callCount(),1);
  const row=get("SELECT * FROM activity_log");
  assert.equal(row.original_input,original);
  assert.equal(row.status,"rewarded");
  assert.equal(JSON.parse(row.interpreted_data).receipt.ordinary[0].xp,10);
  assert.equal(get("SELECT activity_date FROM lwl_events").activity_date,"2026-12-31");
  assert.equal(get("SELECT xp FROM attributes").xp,10);
  assert.equal(get("SELECT count(*) n FROM reward_log").n,1);
});

test("failed reward batch rolls back and retries without reinterpreting",async t=>{
  const {db,add,retry,get,due}=fixture(t);
  add();
  const api=t.mock.method(globalThis,"fetch",async()=>response());
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON lwl_events BEGIN SELECT RAISE(ABORT,'forced'); END");
  await retry();
  assert.equal(get("SELECT status FROM activity_log").status,"interpreted");
  assert.equal(get("SELECT xp FROM attributes").xp,0);
  db.exec("DROP TRIGGER fail");
  due();
  await Promise.all([retry(),retry()]);
  assert.equal(get("SELECT xp FROM attributes").xp,10);
  assert.equal(api.mock.callCount(),1);
});

test("bounded retries, cooldowns, scope, exhausted entries and cascade cleanup",async t=>{
  const {db,add,retry,get,due}=fixture(t);
  add("pending",2);
  add();
  const api=t.mock.method(globalThis,"fetch",async()=>Response.json({}, {status:503}));
  await retry();
  await retry();
  assert.equal(api.mock.callCount(),1);
  for(let i=0;i<4;i++){due();await retry();}
  assert.equal(api.mock.callCount(),3);
  add("interpreted");
  await retry();
  assert.equal(get("SELECT status FROM activity_log WHERE id=3").status,"rewarded");
  assert.equal(get("SELECT attempts FROM activity_retries WHERE activity_id=2").attempts,3);
  assert.equal(api.mock.callCount(),3);
  db.exec("DELETE FROM activity_log");
  assert.equal(get("SELECT count(*) n FROM activity_retries").n,0);
});

test("live submission gets a grace period and cannot overwrite a recovered receipt",async t=>{
  const {db,env,retry,get}=fixture(t);
  let release,started;
  const ready=new Promise(resolve=>{started=resolve;});
  const api=t.mock.method(globalThis,"fetch",async()=>{
    if (!release) { started(); await new Promise(resolve=>{release=resolve;}); }
    return response();
  });
  const live=submitActivity(new Request("https://example.test/activity",{
    method:"POST",body:new URLSearchParams({submission:crypto.randomUUID(),activity:original})
  }),env);
  await ready;
  await retry();
  assert.equal(api.mock.callCount(),1);
  db.exec("UPDATE activity_log SET created_at=datetime('now','-5 minutes')");
  await retry();
  release();
  await live;
  const row=get("SELECT * FROM activity_log");
  assert.equal(row.status,"rewarded");
  assert.ok(JSON.parse(row.interpreted_data).receipt);
  assert.equal(get("SELECT xp FROM attributes").xp,10);
});

test("untried entries precede retries, then fewest attempts and oldest id win", async t => {
  const {db,add,retry,get,due}=fixture(t);
  add("interpreted");
  db.exec("CREATE TRIGGER fail BEFORE INSERT ON lwl_events BEGIN SELECT RAISE(ABORT,'forced'); END");
  await retry();
  due();
  await retry();
  add("interpreted");
  add("interpreted");
  await retry();
  await retry();
  db.exec("DROP TRIGGER fail");
  due();
  add("interpreted");
  const status=id=>get("SELECT status FROM activity_log WHERE id="+id).status;
  for (const id of [4,2,3,1]) {
    assert.equal(status(id),"interpreted");
    await retry();
    assert.equal(status(id),"rewarded");
  }
  assert.equal(get("SELECT count(*) n FROM reward_log").n,4);
});

test("legacy development activity splits XP across three attributes once", async t => {
  const {db,add,retry,get}=fixture(t);
  add("interpreted");
  db.exec(`INSERT INTO attributes VALUES
    (2,1,'Spirit','Bronze',1,0,0,0),
    (3,1,'Connection','Iron',8,0,0,0)`);
  const legacy = {activities:[{
    ...result.activities[0], attributes:["Creativity","Spirit","Connection"],
    classification:"development", development:undefined,
    dimensions:["Create","Reflect","Connect","Challenge"],
    lwl_categories:[
      {dimension:"Create",category:"music",subcategory:"piano"},
      {dimension:"Reflect",category:"worship",subcategory:null},
      {dimension:"Connect",category:"community",subcategory:null},
      {dimension:"Challenge",category:"personal",subcategory:null}
    ],
    highlights:[{dimension:"Create",significance:"significant"},
      {dimension:"Challenge",significance:"noteworthy"}]
  }]};
  db.prepare("UPDATE activity_log SET interpreted_data=?").run(JSON.stringify(legacy));
  const api=t.mock.method(globalThis,"fetch",async()=>response());
  await retry();
  await retry();
  assert.equal(api.mock.callCount(),0);
  assert.equal(get("SELECT status FROM activity_log").status,"rewarded");
  assert.deepEqual(db.prepare("SELECT xp FROM attributes ORDER BY id").all().map(a=>a.xp),[50,50,50]);
  assert.equal(get("SELECT count(*) n FROM reward_log").n,3);
  assert.equal(get("SELECT sum(highlight_points) n FROM lwl_events").n,7);
});


test("a retry before and after scoring shares one entry and one AI request",async t=>{
  const {db,env,get}=fixture(t);
  const key=crypto.randomUUID();
  const send=(submission=key,activity=original)=>submitActivity(new Request("https://example.test/activity",{
    method:"POST",headers:{Accept:"application/json"},body:new URLSearchParams({submission,activity})
  }),env);
  let release,started;
  const ready=new Promise(resolve=>{started=resolve;});
  const api=t.mock.method(globalThis,"fetch",async()=>{
    if(!release){started();await new Promise(resolve=>{release=resolve;});}
    return response();
  });
  const live=send();
  await ready;
  assert.equal((await (await send()).json()).location,"/?submitted=pending&entry=1");
  assert.equal((await send(key,"Edited text")).status,409);
  release();
  assert.equal((await (await live).json()).location,"/?submitted=1&entry=1");
  assert.equal((await (await send()).json()).location,"/?submitted=1&entry=1");
  assert.equal(api.mock.callCount(),1);
  assert.equal(get("SELECT count(*) n FROM activity_log").n,1);
  assert.equal(get("SELECT count(*) n FROM reward_log").n,1);
  assert.equal(get("SELECT count(*) n FROM lwl_events").n,1);
  assert.equal(get("SELECT xp FROM attributes").xp,10);
  assert.equal((await send("invalid")).status,400);
  await send(crypto.randomUUID());
  assert.equal(get("SELECT xp FROM attributes").xp,20);
  db.exec("DELETE FROM activity_log");
  assert.equal(get("SELECT count(*) n FROM submission_keys").n,0);
});

test("failed key insert rolls back the entry and retry preserves pending status",async t=>{
  const {db,env,get}=fixture(t);
  const submission=crypto.randomUUID();
  const send=()=>submitActivity(new Request("https://example.test/activity",{
    method:"POST",body:new URLSearchParams({submission,activity:original})
  }),env);
  const api=t.mock.method(globalThis,"fetch",async()=>{throw Error("Offline");});
  await send();
  assert.match((await send()).headers.get("Location"),/submitted=pending/);
  db.exec("CREATE TRIGGER stopkey BEFORE INSERT ON submission_keys BEGIN SELECT RAISE(ABORT,'forced'); END");
  await assert.rejects(submitActivity(new Request("https://example.test/activity",{
    method:"POST",body:new URLSearchParams({submission:crypto.randomUUID(),activity:original})
  }),env),/forced/);
  assert.equal(get("SELECT count(*) n FROM activity_log").n,1);
  assert.equal(api.mock.callCount(),1);
});
