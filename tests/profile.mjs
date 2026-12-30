import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { profilePage, reviewProfile, activeProfile } from "../src/profile.js";
import worker from "../src/index.js";
import { BASE_URL } from "../src/auth.js";

function fixture(t) {
  const sql=new DatabaseSync(":memory:");
  t.after(()=>sql.close());
  sql.exec(`PRAGMA foreign_keys=ON;
    CREATE TABLE character(id INTEGER PRIMARY KEY);
    INSERT INTO character VALUES(1);
    CREATE TABLE lwl_events(character_id,dimension,category,subcategory,activity_date);
    INSERT INTO lwl_events VALUES(1,'Create','music','flute','2027-01-01'),
      (1,'Create','music','flute','2027-01-02'),
      (1,'Create','music','violin','2026-12-31'),
      (1,'Create','music','violin','2027-01-01');`);
  const env={GEMINI_API_KEY:"fake",DB:{prepare(query){
    const stmt=sql.prepare(query);
    const bind=(...args)=>({first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)}),run:()=>({meta:stmt.run(...args)})});
    return {bind,...bind()};
  }}};
  const visit=(body)=>profilePage(new Request(BASE_URL+"/profile",body?{method:"POST",body}:{}),
    env,(text,status=200)=>new Response(text,{status}),"");
  const load=()=>sql.prepare("SELECT * FROM character_profile").get();
  const upload=(data)=>{
    const form=new FormData();
    form.append("action","import");
    form.append("file",new Blob([JSON.stringify(data)]),"profile.json");
    return visit(form);
  };
  return {sql,env,visit,load,upload};
}
const initial={background:"Private note </textarea><script>",interests:"Example",
  circumstances:[{text:"Away",until:"2027-04-30"},{text:"Ongoing",until:""}]};
const monday=new Date("2027-01-04T07:05:00Z");

test("profile import is private, validated and cannot overwrite edits",async t=>{
  const {env,visit,upload,load}=fixture(t);
  Object.assign(env,{GOOGLE_CLIENT_ID:"fake",GOOGLE_CLIENT_SECRET:"fake",SESSION_SECRET:"fake",ALLOWED_EMAIL:"test@example.org"});
  assert.equal((await worker.fetch(new Request(BASE_URL+"/profile"),env)).status,401);
  assert.equal((await worker.fetch(new Request(BASE_URL+"/profile",{method:"POST"}),env)).status,403);
  assert.equal((await upload({...initial,circumstances:[{text:"X",until:"2027-02-30"}]})).status,400);
  assert.equal((await upload(initial)).status,303);
  assert.equal((await upload(initial)).status,409);
  assert.doesNotMatch(await (await visit()).text(),/<script>/);
  assert.equal(activeProfile(initial,"2027-04-30").circumstances.length,2);
  assert.deepEqual(activeProfile(initial,"2027-05-01").circumstances,[initial.circumstances[1]]);
  const form=new URLSearchParams({action:"save",revision:"1",background:"Corrected",interests:"New",circumstance:"Travel",until:""});
  assert.equal((await visit(form)).status,303);
  assert.equal((await visit(form)).status,409);
  assert.equal(load().learning,0);
  assert.equal(JSON.parse(load().data).background,"Corrected");
});

test("only recurring post-launch topics go to review, with explicit acceptance and dismissal",async t=>{
  const {env,visit,upload,load,sql}=fixture(t);
  await upload(initial);
  sql.exec("INSERT INTO lwl_events VALUES(1,'Learn','language','italian','2027-01-02'),(1,'Learn','language','italian','2027-01-03')");
  let sent;
  const api=t.mock.method(globalThis,"fetch",async(_,opts)=>{
    sent=opts.body;
    const ideas=[{index:0,text:"I play flute."},{index:1,text:"I study Italian."}];
    return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(ideas)}]}}]});
  });
  await reviewProfile(env,new Date("2026-12-28T07:05:00Z"));
  assert.equal(api.mock.callCount(),0);
  await reviewProfile(env,monday);
  await reviewProfile(env,monday);
  assert.equal(api.mock.callCount(),1);
  assert.match(sent,/flute/);
  assert.doesNotMatch(sent,/violin|Private note|2027-01/);
  assert.equal(JSON.parse(load().data).interests,initial.interests);
  const form=new URLSearchParams({action:"save",revision:"2",background:"Corrected",interests:"Original",learning:"on"});
  for (const [text,decision] of [["I sometimes play flute.","accept"],["Italian","dismiss"]]) {
    form.append("idea",text);form.append("decision",decision);
  }
  assert.equal((await visit(form)).status,303);
  assert.equal(JSON.parse(load().data).interests,"Original\nI sometimes play flute.");
  assert.equal(load().suggestions,"[]");
  sql.exec("INSERT INTO lwl_events VALUES(1,'Learn','language','italian','2027-01-09')");
  await reviewProfile(env,new Date("2027-01-11T07:05:00Z"));
  assert.equal(api.mock.callCount(),1);
});

test("the December launch script leaves the profile untouched",async t=>{
  const {sql,upload,load}=fixture(t);
  await upload(initial);
  const before=load();
  sql.function("current_timestamp",()=>"2026-12-31 21:00:00");
  sql.exec(`DELETE FROM lwl_events;
    ALTER TABLE lwl_events ADD COLUMN activity_id;
    CREATE TABLE activity_log(id,character_id,activity_date);
    INSERT INTO activity_log VALUES(1,1,'2026-12-31');
    CREATE TABLE achievements(id);
    CREATE TABLE garmin_workouts(id,workout_date);
    CREATE TABLE garmin_choices(id,activity_id,included);
    CREATE TABLE submission_keys(token,activity_id);
    CREATE TABLE activity_retries(activity_id);
    CREATE TABLE reward_log(activity_id);
    CREATE TABLE reward_processing(activity_id);
    CREATE TABLE attributes(name,character_id,rank,level,xp,banked_development,revision);
    INSERT INTO attributes(name,character_id) VALUES('Vitality',1),('Knowledge',1),('Creativity',1),('Spirit',1),('Connection',1);`);
  sql.exec(readFileSync(new URL("../scripts/launch-prepare.sql",import.meta.url),"utf8"));
  sql.exec("INSERT INTO launch_request_2027 VALUES(1,1,0,0)");
  assert.deepEqual(load(),before);
});
