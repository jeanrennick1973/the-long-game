import { objectives } from "../src/quest-objectives.js";
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { DIMENSIONS } from "../src/lwl.js";
import { LWL_CATEGORIES } from "../src/catalogue.js";
import { activeQuests,questBoard,canOffer,weekFor,randomDays,needs,choose,offerIfDue,previewQuest } from "../src/quests.js";
import worker from "../src/index.js";
import { BASE_URL } from "../src/auth.js";

const late="2027-12-20";
const full=DIMENSIONS.flatMap(dimension=>LWL_CATEGORIES[dimension].map(category=>({
  dimension,category,engagement_awarded:10000,highlight_points:5
})));
test("needs follow annual pace with January grace and delayed highlights",()=>{
  assert.deepEqual(needs("2027-01-07",[]),[]);
  assert.deepEqual(needs("2027-01-31",[]),[]);
  const quiet=full.map(e=>({...e,highlight_points:0}));
  assert.deepEqual(needs("2027-02-10",quiet),[]);
  assert.deepEqual(needs(late,full),[]);
  assert.ok(needs(late,quiet).every(c=>c.component==="highlights"));
  const narrow=full.map(e=>e.dimension==="Move"?{...e,category:"endurance"}:e);
  const gaps=needs(late,narrow);
  assert.equal(gaps.length,1);
  assert.equal(gaps[0].dimension,"Move");
  assert.equal(gaps[0].component,"variety");
  assert.ok(!gaps[0].categories.includes("endurance"));
  assert.ok(!gaps[0].categories.includes("rehabilitation"));
  assert.equal(choose([]),null);
});

test("one or two distinct days in a Monday week, even over New Year",()=>{
  assert.equal(weekFor("2027-01-03"),"2026-12-28");
  assert.deepEqual(randomDays("2027-12-27",()=>0),["2027-12-27","2027-12-28"]);
  assert.deepEqual(randomDays("2027-12-27",()=>0.99),["2027-12-31"]);
  const pool=needs(late,[]);
  for (const [n,style,difficulty] of [[0,"specific","modest"],[0.6,"personalized","adventurous"],[0.95,"broad","bold"]]) {
    const q=choose(pool,()=>n);
    assert.equal(q.style,style);
    assert.equal(q.difficulty,difficulty);
  }
});

test("three active quests cap the board and expired quests stay on cooldown",()=>{
  const q={dimension:"Move",category:"strength",expires:"2027-12-21",revisit:"2028-03-01"};
  assert.deepEqual(needs(late,[],[q,q,q]),[]);
  assert.ok(needs(late,[],[q]).every(c=>c.dimension!=="Move"));
  const move=(date,item)=>needs(date,[],[item]).filter(c=>c.dimension==="Move");
  assert.ok(move(late,{...q,completed:late}).length>0);
  const after=move(q.expires,q);
  assert.ok(after.length && after.every(c=>!c.categories.includes("strength")));
  assert.ok(move(q.revisit,q).some(c=>c.categories.includes("strength")));
});

function fixture(t) {
  const db=new DatabaseSync(":memory:");
  t.after(()=>db.close());
  db.exec(`CREATE TABLE character_profile(character_id,data);
    CREATE TABLE lwl_events(character_id,activity_date,dimension,category,subcategory,engagement_awarded,highlight_points,rule_version)`);
  db.prepare("INSERT INTO character_profile VALUES(1,?)").run(JSON.stringify({
    background:"Synthetic",interests:"Pottery",circumstances:[
      {text:"Old context",until:"2026-01-01"},{text:"Current context",until:""}
    ]}));
  const env={GEMINI_API_KEY:"test",DB:{prepare(sql){
    const stmt=db.prepare(sql);
    const bind=(...args)=>({run:()=>stmt.run(...args),first:()=>stmt.get(...args),all:()=>({results:stmt.all(...args)})});
    return {bind,...bind()};
  }}};
  let context;
  const idea={skip:false,title:"<script>Example</script>",invitation:"Try an unfamiliar activity.",objective:"Try a new skill."};
  const api=t.mock.method(globalThis,"fetch",async(_,options)=>{
    context=JSON.parse(JSON.parse(options.body).contents[0].parts[0].text);
    return Response.json({candidates:[{content:{parts:[{text:JSON.stringify(idea)}]}}]});
  });
  return {db,env,api,idea,context:()=>context};
}

test("two daily checks issue only once and respect active circumstances and expiry",async t=>{
  const {db,env,api,context}=fixture(t);
  const check=time=>offerIfDue(env,new Date(time),()=>0);
  await check("2027-03-01T04:59Z");
  assert.equal(api.mock.callCount(),0);
  await check("2027-03-01T05:05Z");
  await check("2027-03-01T07:05Z");
  assert.equal(api.mock.callCount(),1);
  assert.deepEqual(context().profile.circumstances,[{text:"Current context",until:""}]);
  const q=db.prepare("SELECT * FROM quest_offers").get();
  assert.equal(q.offered,"2027-03-01");
  assert.equal(q.expires,"2027-03-15");
  assert.equal(q.revisit,"2027-05-14");
  await check("2027-03-02T05:05Z");
  assert.equal(db.prepare("SELECT COUNT(*) n FROM quest_offers").get().n,2);
  const first=JSON.parse(q.data);
  assert.equal(first.objective,objectives[first.dimension][first.category]);
  assert.deepEqual(context().avoid,[first.objective]);
  assert.notEqual(context().objective,first.objective);
});

test("no AI call when on track, skips do not trigger a second attempt",async t=>{
  const {env,db,api,idea}=fixture(t);
  for(const e of full) db.prepare("INSERT INTO lwl_events VALUES(1,'2027-01-08',?,?,NULL,?,?,'0.2')")
    .run(e.dimension,e.category,e.engagement_awarded,e.highlight_points);
  const check=day=>offerIfDue(env,new Date(day+"T05:05Z"),()=>0);
  await check("2027-03-01");
  assert.equal(api.mock.callCount(),0);
  db.exec("UPDATE lwl_events SET activity_date='2026-12-31'");
  idea.skip=true;
  await check("2027-03-02");
  await check("2027-03-02");
  assert.equal(api.mock.callCount(),1);
});

test("preview requires login and same origin, escapes text and creates no quest records",async t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-28T14:00Z")});
  const {env,db}=fixture(t);
  Object.assign(env,{GOOGLE_CLIENT_ID:"test",GOOGLE_CLIENT_SECRET:"test",ALLOWED_EMAIL:"test@example.org",SESSION_SECRET:"test"});
  const request=origin=>new Request(BASE_URL+"/profile/quest-preview",{method:"POST",headers:{Origin:origin}});
  assert.equal((await worker.fetch(request(BASE_URL),env)).status,401);
  assert.equal((await worker.fetch(request("https://example.org"),env)).status,403);
  const html=await previewQuest(env,s=>s,"");
  assert.match(html,/&lt;script&gt;/);
  assert.doesNotMatch(html,/<script>/);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name LIKE 'quest_%'").get().n,0);
});

test("each eligible category has a distinct objective defined before personalization",()=>{
  const values=[];
  for (const d of DIMENSIONS) {
    const categories=LWL_CATEGORIES[d].filter(c=>c!=="rehabilitation");
    assert.deepEqual(Object.keys(objectives[d]).sort(),categories.sort());
    for (const c of categories) values.push(objectives[d][c]);
  }
  assert.equal(new Set(values).size,values.length);
});

test("after the observation week preview follows a real gap and ignores AI changes to what counts",async t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-12-20T14:00Z")});
  const {env,db,context,api,idea}=fixture(t);
  for(const event of full) db.prepare("INSERT INTO lwl_events VALUES(1,'2027-12-12',?,?,NULL,?,?,'0.2')")
    .run(event.dimension,event.category,event.engagement_awarded,event.highlight_points);
  await previewQuest(env,s=>s,"");
  assert.equal(api.mock.callCount(),0);
  db.exec("UPDATE lwl_events SET category='reading' WHERE dimension='Learn'");
  idea.objective="Buy a specific album.";
  const html=await previewQuest(env,s=>s,"");
  const {target,objective}=context();
  assert.equal(target.dimension,"Learn");
  assert.equal(target.component,"variety");
  assert.notEqual(target.category,"reading");
  assert.equal(objective,objectives.Learn[target.category]);
  assert.ok(html.includes(objective));
  assert.ok(!html.includes(idea.objective));
});

test("quest previews request plain language and secular discovery and skip long invitations",async t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-28T14:00Z")});
  const {env,idea,api}=fixture(t);
  idea.invitation="Try a traditional game from another country. Beginner’s luck is encouraged.";
  const sample=await previewQuest(env,s=>s,"");
  assert.ok(sample.includes(idea.invitation));
  const prompt=JSON.parse(api.mock.calls[0].arguments[1].body).systemInstruction.parts[0].text;
  assert.match(prompt,/Start with a clear action/);
  assert.match(prompt,/Keep cultural discovery secular/);
  assert.match(prompt,/own stated tradition/);
  idea.invitation="Word ".repeat(41);
  assert.match(await previewQuest(env,s=>s,""),/No suitable suggestion/);
});

test("a nature walk stands alone and optional extras stay outside completion",async t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-28T14:00Z")});
  const {env,idea}=fixture(t);
  // Explore, specific, modest, nature.
  const draws=[0.65,0,0,0.2];
  t.mock.method(Math,"random",()=>draws.shift()??0);
  idea.invitation="Walk the boardwalk at Mer Bleue Bog.";
  idea.optionalExtra="Invent a <nickname> for the bog.";
  const html=await previewQuest(env,s=>s,"");
  assert.match(html,/Explore · nature/);
  assert.ok(html.includes(idea.invitation));
  assert.ok(html.includes("What counts</em><p>"+objectives.Explore.nature+"</p>"));
  assert.match(html,/<details><summary>Optional side quest<\/summary><p>Invent a &lt;nickname&gt;/);
  assert.doesNotMatch(objectives.Explore.nature,/never|identify|track|count/i);
  idea.optionalExtra="Word ".repeat(16);
  const simple=await previewQuest(env,s=>s,"");
  assert.doesNotMatch(simple,/Optional side quest/);
  assert.ok(simple.includes(idea.invitation));
});

test("Toronto January is quiet, February offers one variety opportunity, March uses all scores",async t=>{
  const {env,api,context}=fixture(t);
  const check=time=>offerIfDue(env,new Date(time),()=>0);
  await check("2027-02-01T04:59Z");
  assert.equal(api.mock.callCount(),0);
  await check("2027-02-01T05:05Z");
  await check("2027-02-02T05:05Z");
  assert.equal(api.mock.callCount(),1);
  assert.equal(context().target.component,"variety");
  assert.deepEqual([...new Set(needs("2027-02-28",[]).map(c=>c.component))],["variety"]);
  assert.deepEqual([...new Set(needs("2027-03-01",[]).map(c=>c.component))],
    ["engagement","variety","highlights"]);
  assert.deepEqual(needs("2028-01-15",[]),[]);
});

test("random weekly slots respect split weeks and leap years",()=>{
  assert.deepEqual(randomDays("2027-01-11"),[]);
  assert.deepEqual(randomDays("2028-01-31",()=>0),["2028-02-01"]);
  assert.deepEqual(randomDays("2028-02-28",()=>0),["2028-02-28","2028-03-01"]);
  for (const value of [0,0.2,0.49,0.9,0.999]) {
    const days=randomDays("2028-02-28",()=>value);
    assert.ok(days.filter(d=>d.startsWith("2028-02")).length<=1);
    assert.equal(randomDays("2027-02-01",()=>value).length,1);
  }
});

test("late December offers end before January",async t=>{
  const {env,db}=fixture(t);
  await offerIfDue(env,new Date("2027-12-27T05:05Z"),()=>0);
  assert.equal(db.prepare("SELECT expires FROM quest_offers").get().expires,"2028-01-01");
});

test("on-pace years stay quiet and isolated gaps have a spaced monthly cap",()=>{
  const date="2027-05-31";
  assert.equal(canOffer(date,needs(date,full),[]),false);
  const one=[{dimension:"Learn",component:"variety",weight:1}];
  assert.equal(canOffer(date,one,[]),true);
  assert.equal(canOffer(date,one,[{offered:"2027-05-17"}]),true);
  assert.equal(canOffer(date,one,[{offered:"2027-05-01"},{offered:"2027-05-16"}]),false);
  const completed=[{offered:date,completed:date}];
  assert.equal(canOffer("2027-06-01",one,completed),false);
  const mild={dimension:"Explore",component:"engagement",weight:0.2};
  assert.equal(canOffer("2027-06-01",[...one,mild],completed),false);
  assert.equal(canOffer("2027-06-01",[...one,{...mild,weight:0.5}],completed),true);
  assert.equal(canOffer("2027-06-01",[...one,{...mild,component:"highlights",weight:1}],completed),false);
});

test("a highlight gap alone yields only two generation calls in five weeks",async t=>{
  const {env,db,api,idea}=fixture(t);
  for(const e of full) db.prepare("INSERT INTO lwl_events VALUES(1,'2027-01-08',?,?,NULL,?,0,'0.2')")
    .run(e.dimension,e.category,e.engagement_awarded);
  for (const d of ["01","08","15","22","29"]) {
    idea.title="Quest "+d;
    await offerIfDue(env,new Date("2027-03-"+d+"T05:05Z"),()=>0);
  }
  assert.equal(api.mock.callCount(),2);
  assert.deepEqual(db.prepare("SELECT offered FROM quest_offers ORDER BY offered").all()
    .map(q=>q.offered),["2027-03-01","2027-03-15"]);
});

test("scheduled offer is displayed through its last Toronto day, with no extra calls on reads",async t=>{
  const {env,db,api,idea}=fixture(t);
  t.mock.method(Math,"random",()=>0.16);
  const now=new Date("2027-02-02T05:05Z");
  assert.deepEqual(await activeQuests(env,now),[]);
  idea.optionalExtra="No <extra> equipment.";
  await worker.scheduled({scheduledTime:now.getTime()},env);
  const quests=await activeQuests(env,now);
  assert.equal(quests.length,1);
  const html=questBoard(quests,now);
  assert.match(html,/Available through February 15/);
  assert.match(html,/No &lt;extra&gt; equipment/);
  assert.doesNotMatch(html,/<script>/);
  assert.equal((await activeQuests(env,new Date("2027-02-16T04:59:59Z"))).length,1);
  assert.equal((await activeQuests(env,new Date("2027-02-16T05:00Z"))).length,0);
  db.exec("UPDATE quest_offers SET completed='2027-02-02'");
  assert.equal((await activeQuests(env,now)).length,0);
  assert.equal(api.mock.callCount(),1);
});

test("LWL and the private board show only current offers, in expiry order",async t=>{
  const {env,db,api}=fixture(t);
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-03-10T16:00Z")});
  Object.assign(env,{GOOGLE_CLIENT_ID:"test",GOOGLE_CLIENT_SECRET:"test",
    SESSION_SECRET:"local",ALLOWED_EMAIL:"test@example.org"});
  const get=(path,cookie="")=>worker.fetch(new Request(BASE_URL+path,{headers:{cookie}}),env);
  assert.equal((await get("/quests")).status,401);
  api.mock.mockImplementation(async url=>Response.json(url.includes("userinfo")
    ? {email_verified:true,email:env.ALLOWED_EMAIL} : {access_token:"test"}));
  const start=await get("/auth/login");
  const state=new URL(start.headers.get("Location")).searchParams.get("state");
  const cookieOf=res=>res.headers.getSetCookie()[0].split(";")[0];
  const cookie=cookieOf(await get("/auth/callback?state="+state+"&code=test",cookieOf(start)));
  assert.match(await (await get("/quests",cookie)).text(),/No quests at the moment/);
  db.exec("CREATE TABLE quest_offers(offered,expires,completed,data)");
  const insert=(title,start,end,completed=null)=>db.prepare("INSERT INTO quest_offers VALUES(?,?,?,?)")
    .run(start,end,completed,JSON.stringify({title,dimension:"Learn",category:"reading",
      objective:"Read something unfamiliar.",invitation:"Try a different subject."}));
  insert("Later","2027-03-09","2027-03-23");
  insert("Sooner","2027-03-01","2027-03-15");
  insert("Expired","2027-02-24","2027-03-10");
  insert("Done","2027-03-03","2027-03-17","2027-03-08");
  insert("Future","2027-03-11","2027-03-25");
  const html=await (await get("/quests",cookie)).text();
  assert.ok(html.indexOf("Sooner")>=0 && html.indexOf("Sooner")<html.indexOf("Later"));
  assert.doesNotMatch(html,/Expired|Done|Future/);
  assert.match(await (await get("/lwl",cookie)).text(),/Quest Board · 2 active/);
  assert.doesNotMatch(await (await get("/",cookie)).text(),/Quest Board/);
  assert.equal(api.mock.callCount(),2);
});

test("January board stays quiet without requiring quest tables",async()=>{
  const now=new Date("2027-01-15T12:00Z");
  const cards=await activeQuests({},now);
  assert.match(questBoard(cards,now),/January is for finding your rhythm/);
});
