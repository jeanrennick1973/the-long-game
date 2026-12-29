import { getChronicle, renderChronicle } from "../src/chronicle.js";
import { processRewards } from "../src/reward-store.js";
import { renderReceipt } from "../src/reward-notice.js";
import { activeQuests } from "../src/quests.js";
import { retainMatches } from "../src/quest-recognition.js";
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
      return { all:()=>({results:stmt.all()}), first:()=>stmt.get(), run:()=>stmt.run(), bind(...args) {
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

function questFixture(t){
  const f=fixture(t);
  f.db.exec("CREATE TABLE quest_offers(offered TEXT PRIMARY KEY,expires TEXT,revisit TEXT,completed TEXT,data TEXT)");
  const offer={offered:"2027-02-02",expires:"2027-02-16",title:"Keys & Strings",
    invitation:"Try a new guitar technique.",optionalExtra:"Invent a story.",
    objective:"Make music using an unfamiliar instrument, style or technique."};
  f.db.prepare("INSERT INTO quest_offers VALUES(?,?,'2027-04-30',NULL,?)")
    .run(offer.offered,offer.expires,JSON.stringify(offer));
  const words="I improvised at the piano for the first time.";
  const item={...result.activities[0],description:words,quest_matches:[
    {offered:offer.offered,evidence:words},{offered:offer.offered,evidence:words}
  ]};
  const api=t.mock.method(globalThis,"fetch",async()=>Response.json({
    candidates:[{content:{parts:[{text:JSON.stringify({activities:[item]})}]}}]
  }));
  return {...f,api,offer,words};
}

test("equivalent activity completes once with the ordinary scores and one Chronicle entry",async t=>{
  const {env,get,api,offer,words}=questFixture(t);
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-02-10T14:00Z")});
  const send=()=>submitActivity(new Request("https://example.test/activity",{
    method:"POST",body:new URLSearchParams({activity:words,submission:crypto.randomUUID()})
  }),env);
  await send();
  const body=JSON.parse(api.mock.calls[0].arguments[1].body);
  assert.ok(body.systemInstruction.parts[0].text.includes(offer.objective));
  assert.ok(!body.systemInstruction.parts[0].text.includes(offer.invitation));
  assert.ok(!body.systemInstruction.parts[0].text.includes(offer.optionalExtra));
  assert.equal(api.mock.callCount(),1);
  assert.equal(get("SELECT completed FROM quest_offers").completed,"2027-02-10");
  assert.equal((await activeQuests(env)).length,0);
  assert.equal(get("SELECT xp FROM attributes").xp,10);
  assert.equal(get("SELECT banked_development FROM attributes").banked_development,0);
  assert.equal(get("SELECT count(*) n FROM reward_log").n,1);
  assert.equal(get("SELECT highlight_points FROM lwl_events").highlight_points,0);
  const data=JSON.parse(get("SELECT interpreted_data FROM activity_log").interpreted_data);
  assert.deepEqual(data.receipt.quests,[{index:0,title:offer.title}]);
  assert.match(renderReceipt(data.receipt),/Keys &amp; Strings/);
  await send();
  const next=JSON.parse(api.mock.calls[1].arguments[1].body);
  assert.ok(!next.generationConfig.responseSchema.properties.activities.items.properties.quest_matches);
  const chronicle=await getChronicle(env);
  assert.equal(chronicle.months[0].entries.length,1);
  assert.match(renderChronicle(chronicle),/Quest completed · Keys &amp; Strings/);
  assert.equal(get("SELECT xp FROM attributes").xp,20);
});

test("failed reward batch leaves quest open, then recovery uses entry date after expiry",async t=>{
  const {db,get,add,retry,due,words,api}=questFixture(t);
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-02-17T12:00Z")});
  add();
  db.prepare("UPDATE activity_log SET activity_date='2027-02-15',original_input=?").run(words);
  db.exec("CREATE TRIGGER fail BEFORE UPDATE ON quest_offers BEGIN SELECT RAISE(ABORT,'forced'); END");
  await retry();
  assert.equal(get("SELECT status FROM activity_log").status,"interpreted");
  assert.equal(get("SELECT completed FROM quest_offers").completed,null);
  assert.equal(get("SELECT xp FROM attributes").xp,0);
  db.exec("DROP TRIGGER fail");
  due(); await retry();
  assert.equal(get("SELECT completed FROM quest_offers").completed,"2027-02-15");
  assert.equal(api.mock.callCount(),1);
  assert.equal(get("SELECT xp FROM attributes").xp,10);
});

test("a second staged match and out-of-window entries cannot claim the same quest",async t=>{
  const {db,env,add,offer}=questFixture(t);
  for (const date of ["2027-02-01","2027-02-16","2027-02-03","2027-02-04"]){
    add("interpreted");
    const row=db.prepare("SELECT max(id) id FROM activity_log").get();
    db.prepare("UPDATE activity_log SET activity_date=?,interpreted_data=? WHERE id=?")
      .run(date,JSON.stringify({activities:[{...result.activities[0],questOffers:[offer.offered]}]}),row.id);
    await processRewards(row.id,env);
  }
  const rows=db.prepare("SELECT interpreted_data FROM activity_log ORDER BY id").all();
  assert.deepEqual(rows.map(r=>JSON.parse(r.interpreted_data).receipt.quests.length),[0,0,1,0]);
});

test("ignore invented evidence, excluded activities and unknown offers",()=>{
  const offered="2027-02-02";
  const data={receipt:{quests:["fake"]},activities:[
    {classification:"excluded",quest_matches:[{offered,evidence:original}]},
    {questOffers:[offered],quest_matches:[{offered,evidence:"invented"},{offered:"unknown",evidence:original}]}
  ]};
  retainMatches(data,[{offered}],original);
  assert.deepEqual(data,{activities:[{classification:"excluded"},{}]});
});

import { questCheck } from "../src/quest-check.js";
test("private quest rehearsal uses fixed samples and reports only validated matches",async t=>{
  const api=t.mock.method(globalThis,"fetch",async (_,options)=>{
    const body=JSON.parse(options.body);
    const input=body.contents[0].parts[0].text;
    const evidence="I spent this afternoon exploring the wooded trails in Gatineau Park.";
    const item={...result.activities[0],quest_matches:input.includes(evidence)
      ? [{offered:"2027-02-02",evidence}] : []};
    return Response.json({candidates:[{content:{parts:[{text:JSON.stringify({activities:[item]})}]}}]});
  });
  const page=s=>s;
  assert.match(await questCheck("GET","mock",page),/Run both examples/);
  assert.equal(api.mock.callCount(),0);
  const html=await questCheck("POST","mock",page);
  assert.equal(api.mock.callCount(),2);
  assert.match(html,/Pass<\/strong> · Quest recognized/);
  assert.match(html,/Pass<\/strong> · No credit/);
  api.mock.mockImplementation(async()=>{throw new Error("private details")});
  const failure=await questCheck("POST","mock",page);
  assert.match(failure,/Inconclusive/);
  assert.doesNotMatch(failure,/private details|Pass/);
});

import {available,day,overnight,homeWorkouts} from "../src/workouts.js";
function garminFixture(t,date) {
  const f=fixture(t);
  f.env.GARMIN_API_KEY="test";
  const records=[1,2].map(activityId=>({activityId,activityType:{typeKey:"running"},
    startTimeLocal:date+" 0"+activityId+":15:00",distance:3500,duration:1800,latitude:45}));
  const calls=[];
  t.mock.method(globalThis,"fetch",async (url,options)=>{
    calls.push(url);
    if(url.includes("personalapitoken")) return Response.json({access_token:"test"});
    if(url.includes("activitylist")) return Response.json(records);
    if(url.includes("activity-service")) return Response.json({summaryDTO:{averageHR:133,latitude:123}});
    assert.match(JSON.parse(options.body).systemInstruction.parts[0].text,/Merge matching prose/);
    return response();
  });
  const send=(submission=crypto.randomUUID(),chosen=["1"])=>{
    const body=new URLSearchParams({submission,activity:"The run felt good."});
    for(const id of ["1","2"]) body.append("seen",id);
    for(const id of chosen) body.append("workout",id);
    return submitActivity(new Request("https://example.test/activity",{method:"POST",body}),f.env);
  };
  return {...f,send,calls,records};
}

test("Garmin imports, exclusions and manual text save once across tabs, retries and overnight",async t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-01-01T15:00Z")});
  const {env,send,get}=garminFixture(t,day());
  const view=await homeWorkouts(env);
  assert.equal((await view.json()).items.length,2);
  const payload=get("SELECT payload FROM garmin_workouts").payload;
  assert.match(payload,/averageHR/);
  assert.doesNotMatch(payload,/latitude/);
  const key=crypto.randomUUID();
  const results=await Promise.all([send(key),send()]);
  assert.deepEqual(results.map(r=>r.status).sort(),[303,412]);
  assert.equal((await send(key)).status,303);
  assert.equal((await send(key,["2"])).status,412);
  assert.equal((await available(env,day())).workouts.length,0);
  await overnight(env,new Date("2027-01-02T05:05Z"),submitActivity);
  assert.equal(get("SELECT count(*) n FROM activity_log").n,1);
  const row=get("SELECT * FROM activity_log");
  assert.match(row.original_input,/felt good.*01:15.*3\.5 km/s);
  assert.doesNotMatch(row.original_input,/02:15/);
  assert.equal(row.status,"rewarded");
  assert.equal(get("SELECT count(*) n FROM reward_log").n,1);
});

test("overnight handles Toronto rollover, delayed arrivals, no December backfill or repeat",async t=>{
  const {env,get,calls}=garminFixture(t,"2027-01-01");
  await overnight(env,new Date("2027-01-01T05:05Z"),submitActivity);
  assert.equal(calls.length,0);
  for(const hour of ["05","07"]) await overnight(env,new Date("2027-01-03T"+hour+":05Z"),submitActivity);
  assert.equal(get("SELECT count(*) n FROM activity_log").n,1);
  assert.equal(get("SELECT count(*) n FROM garmin_choices").n,2);
  assert.equal(get("SELECT activity_date FROM activity_log").activity_date,"2027-01-01");
});

test("a possible earlier manual run is held for review instead of automatic rewards",async t=>{
  const {env,get,db}=garminFixture(t,"2027-01-01");
  db.prepare("INSERT INTO activity_log(character_id,activity_date,status,interpreted_data) VALUES(1,'2027-01-01','rewarded',?)")
    .run(JSON.stringify({activities:[{title:"Treadmill run",dimensions:["Move"]}]}));
  await overnight(env,new Date("2027-01-02T07:05Z"),submitActivity);
  assert.equal(get("SELECT count(*) n FROM activity_log").n,1);
  assert.ok((await available(env,"2027-01-01")).workouts.every(w=>w.review));
});

test("skip all needs no prose and leaves no entry or overnight reward",async t=>{
  const {env,get}=garminFixture(t,day());
  await homeWorkouts(env);
  const body=new URLSearchParams({activity:"",submission:crypto.randomUUID()});
  body.append("seen","1");
  body.append("seen","2");
  const result=await submitActivity(new Request("https://example.test/activity",{method:"POST",body}),env);
  assert.ok((await result.json()).skipped);
  assert.equal((await available(env,day())).workouts.length,0);
  assert.equal(get("SELECT count(*) n FROM activity_log").n,0);
});

import { assessTraining } from "../src/training.js";
import { trendLines } from "../static-icons/training.js";

function monthlyFixture(t) {
  const f=fixture(t);
  f.env.GARMIN_API_KEY="fixture";
  f.db.exec(`UPDATE attributes SET name='Vitality',xp=2000,banked_development=19;
    CREATE TRIGGER guard BEFORE UPDATE ON attributes WHEN NEW.revision != OLD.revision + 1
    BEGIN SELECT RAISE(ABORT,'revision'); END;`);
  const items=[];
  for(const [type,hr] of [["running",140],["indoor_cycling",120]]){
    for(let i=1;i<=4;i++) for(const current of [false,true]){
      items.push({activityId:items.length+1,startTimeLocal:(current?"2027-01-0":"2026-09-0")+i,
        activityType:{typeKey:type},averageHR:hr,elapsedDuration:current?1710:1800,
        distance:4000,avgPower:current?110:100});
    }
  }
  let fail=false;
  const api=t.mock.method(globalThis,"fetch",async(url,opts)=>{
    if(opts.method==="POST") return Response.json({access_token:"test"});
    if(!url.includes("activitylist")) throw Error("Unexpected API");
    if(new URL(url).searchParams.get("start")==="0") return Response.json(items);
    return fail ? new Response("",{status:429}) : Response.json([]);
  });
  return {...f,api,items,run:(date="2027-02-01T05:05Z")=>assessTraining(f.env,new Date(date)),
    failure:value=>{fail=value}};
}

test("Toronto monthly award runs once with normal level conversion and Chronicle only",async t=>{
  const {api,run,get,env}=monthlyFixture(t);
  await run("2027-02-01T04:59Z");
  assert.equal(api.mock.callCount(),0);
  await run();
  await run("2027-02-02T07:05Z");
  assert.equal(api.mock.callCount(),3);
  assert.match(api.mock.calls[1].arguments[0],/startDate=2026-08-05&endDate=2027-01-31/);
  const v=get("SELECT * FROM attributes");
  assert.deepEqual([v.level,v.xp,v.banked_development,v.revision],[8,0,5,1]);
  for(const table of ["activity_log","reward_log","lwl_events"])
    assert.equal(get("SELECT count(*) n FROM "+table).n,0);
  const html=renderChronicle(await getChronicle(env));
  assert.match(html,/Outdoor running · Sustained improvement/);
  assert.match(html,/Indoor cycling · Sustained improvement/);
  assert.match(html,/\+5% Development/);
  assert.match(html,/\+25% Development/);
});

test("partial history and write failures retry safely, simultaneous schedules cannot double-credit",async t=>{
  const {run,db,get,failure}=monthlyFixture(t);
  failure(true);
  await assert.rejects(run());
  failure(false);
  db.exec("CREATE TRIGGER fail BEFORE UPDATE ON attributes BEGIN SELECT RAISE(ABORT,'forced'); END");
  await assert.rejects(run());
  assert.equal(get("SELECT count(*) n FROM training_reviews").n,0);
  db.exec("DROP TRIGGER fail");
  await Promise.allSettled([run(),run()]);
  assert.equal(get("SELECT count(*) n FROM training_reviews").n,1);
  assert.equal(get("SELECT revision FROM attributes").revision,1);
});

test("cooldown is per environment, ends on day 90 and ignored workouts cannot qualify",async t=>{
  const {run,db,get}=monthlyFixture(t);
  db.exec(`CREATE TABLE training_reviews(review_date TEXT PRIMARY KEY,awards TEXT);
    INSERT INTO training_reviews VALUES('2026-11-04','[{"sport":"road"}]'),('2026-11-03','[{"sport":"indoorBike"}]')`);
  await run();
  const result=JSON.parse(get("SELECT awards FROM training_reviews WHERE review_date='2027-02-01'").awards);
  assert.deepEqual(result.map(a=>a.sport),["indoorBike"]);
  db.exec(`DELETE FROM training_reviews;
    CREATE TABLE garmin_choices(id TEXT,included INTEGER);
    INSERT INTO garmin_choices VALUES ('2',0),('10',0)`);
  await run();
  assert.equal(get("SELECT awards FROM training_reviews").awards,"[]");
});

test("paired percentage boundaries, consistency and current-month evidence",()=>{
  function units(values,month="01"){
    const rows=values.flatMap((n,i)=>[
      {sport:"indoorBike",date:"2026-09-0"+(i+1),effort:{seconds:900,hr:110,watts:100}},
      {sport:"indoorBike",date:(month==="01"?"2027-":"2026-")+month+"-0"+(i+1),effort:{seconds:900,hr:110,watts:100+n}}
    ]);
    const awards=[];
    trendLines(rows,"2027-01-31",awards);
    return awards[0]?.units ?? 0;
  }
  assert.equal(units([3,3,3,0]),1);
  assert.equal(units([2,2,2,2]),0);
  assert.equal(units([8,8,8,8,-1]),5);
  assert.equal(units([8,8,8,0]),0);
  assert.equal(units([10,10,10,10],"12"),0);
  assert.equal(units([-5,-5,-5,-5]),0);
});
