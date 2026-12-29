import test from "node:test";
import assert from "node:assert/strict";
import { checkGarmin } from "../src/garmin.js";

test("Garmin only exchanges a configured key on POST and never echoes credentials",async t=>{
  const api=t.mock.method(globalThis,"fetch",async (_,o)=>o.method==="GET"?Response.json([]):Response.json({access_token:"private-token"}));
  const check=(method,key)=>checkGarmin(method,key,s=>s);
  assert.match(await check("GET","private-key"),/Preview recent workouts/);
  assert.match(await check("POST"),/Add GARMIN/);
  assert.equal(api.mock.callCount(),0);
  const html=await check("POST","private-key");
  assert.match(html,/Workout access verified/);
  assert.doesNotMatch(html,/private-/);
  const [url,options]=api.mock.calls[0].arguments;
  assert.equal(new URL(url).origin,"https://personal.connectapi.garmin.com");
  assert.equal(options.redirect,"manual");
  assert.equal(options.headers.Authorization,"ApiKey private-key");
  api.mock.mockImplementation(async()=>new Response("private-key",{status:401}));
  assert.match(await check("POST","private-key"),/HTTP 401/);
  api.mock.mockImplementation(async()=>Response.json({}));
  assert.match(await check("POST","private-key"),/unexpected/);
  api.mock.mockImplementation(async()=>{throw Error("private-key")});
  assert.doesNotMatch(await check("POST","private-key"),/private-|Connection verified/);
});

test("Garmin distinguishes response formats without printing response bodies", async t=>{
  const api=t.mock.method(globalThis,"fetch",async()=>{throw Error("private")});
  const run=()=>checkGarmin("POST","private-key",s=>s);
  assert.match(await run(),/failed while contacting/);
  for(const [body,status,pattern] of [
    ["private",302,/redirected/],["",200,/empty/],["<html>private",200,/web page/],
    ["private",200,/unrecognized text/],['"private-12345678901234567890"',200,/Workout access verified/],
    ["eyJhbGciOiJIUzI1NiJ9.eyJwcml2YXRlIjp0cnVlfQ.private",200,/Workout access verified/]
  ]){
    api.mock.mockImplementation(async (_,o)=>o.method==="GET"?Response.json([]):new Response(body,{status}));
    const result=await run();
    assert.match(result,pattern);
    assert.doesNotMatch(result,/private/);
  }
});

test("preview uses bearer token and limits displayed data",async t=>{
  const jwt="aaaaaaaaaa.bbbbbbbbbb.cccccccccc";
  let status=200;
  const api=t.mock.method(globalThis,"fetch",async (_,o)=>o.method==="POST"
    ? new Response(jwt) : Response.json([{activityId:1,activityName:"private",activityType:{typeKey:"treadmill_running"},
      startTimeLocal:"2026-12-28 10:00",distance:4820,duration:2400},{activityId:2,activityType:{typeKey:"<script>"}}],{status}));
  const run=()=>checkGarmin("POST","secret",s=>s);
  const html=await run();
  const [url,opt]=api.mock.calls[1].arguments;
  assert.equal(url,"https://personal.connectapi.garmin.com/activitylist-service/activities/search/activities?start=0&limit=3");
  assert.equal(opt.headers.Authorization,"Bearer "+jwt);
  assert.equal(opt.redirect,"manual");
  assert.match(html,/2026-12-28 · Treadmill running · 4.82 km · 40 min/);
  assert.doesNotMatch(html,/private|secret|aaaa|script/);
  status=403;
  assert.match(await run(),/Workout request returned HTTP 403/);
});

test("details show measured values, safe splits and partial results without leaking metadata",async t=>{
  const api=t.mock.method(globalThis,"fetch",async (url,o)=>{
    if(o.method==="POST") return Response.json({access_token:"private-token"});
    if(url.includes("activitylist")) return Response.json([
      {activityId:12,distance:3600,duration:1740,activityType:{typeKey:"running"}},
      {activityId:13,averageHR:123},{activityId:"../bad"}]);
    if(url.endsWith("/13")) return new Response("",{status:503});
    return Response.json({activityId:12,locationName:"private",summaryDTO:{
      averageHR:150,maxHR:180,anaerobicTrainingEffect:0,activityTrainingLoad:77,
      laps:[{distance:1000,duration:360,splitType:"<private>"}]}});
  });
  const html=await checkGarmin("POST","key",s=>s);
  assert.equal(api.mock.callCount(),4);
  const [url,opts]=api.mock.calls[2].arguments;
  assert.equal(url,"https://personal.connectapi.garmin.com/activity-service/activity/12");
  assert.equal(opts.headers.Authorization,"Bearer private-token");
  assert.equal(opts.redirect,"manual");
  for(const s of ["Pace 8:03/km","Avg HR 150","Max HR 180","Anaerobic effect 0","Training load 77","Laps (1)","Pace 6:00/km","HTTP 503","Avg HR 123"]) assert.ok(html.includes(s),s);
  assert.doesNotMatch(html,/private|bad/);
});

test("each workout keeps its own overlapping summaries alongside ordered laps",async t=>{
  const split=(splitType,duration)=>({splitType,duration});
  const items=[{activityId:1,laps:[{duration:35}],splitSummaries:[
    split("INTERVAL_COOLDOWN",301),split("INTERVAL_ACTIVE",1980),
    split("INTERVAL_WARMUP",300),split("RWD_WALK",11),split("RWD_RUN",2570)
  ]},{activityId:2,splitSummaries:[split("INTERVAL_REST",45)]}];
  t.mock.method(globalThis,"fetch",async (url,o)=>o.method==="POST"
    ? Response.json({access_token:"test"}) : Response.json(url.includes("activitylist")?items:{}));
  const html=await checkGarmin("POST","key",s=>s);
  assert.match(html,/Laps \(1\).*totals overlap.*Workout phases.*Warm-up.*5:00.*Active effort.*33:00.*Cooldown.*5:01.*Run\/walk breakdown.*Running.*42:50.*Walking.*0:11/s);
  assert.equal(html.match(/totals overlap/g).length,1);
  assert.equal(html.match(/Workout breakdown/g).length,2);
  assert.match(html,/Walking.*<summary>Activity<\/summary>.*Rest.*0:45/s);
  assert.doesNotMatch(html,/RWD_|INTERVAL_/);
});

import {historyCheck} from "../src/garmin.js";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
test("history checks short pages until empty without exposing raw activity details",async t=>{
  const url="https://example.test/profile/garmin/history";
  const api=t.mock.method(globalThis,"fetch",async (target,o)=>{
    if(o.method==="POST") return new Response("aaaaaaaaaa.bbbbbbbbbb.cccccccccc");
    const start=Number(new URL(target).searchParams.get("start"));
    return Response.json(start>1?[]:[{activityId:start+1,startTimeLocal:"202"+(5-start)+"-02-08 08:15:00",
      activityType:{typeKey:start?"treadmill_running":"running"},distance:21100,elapsedDuration:8040,
      activityName:"private",latitude:45,bestTime5K:1500}]);
  });
  const get=await historyCheck(new Request(url),"secret",s=>s);
  assert.match(get,/Check history/);
  assert.equal(api.mock.callCount(),0);
  const post=async suffix=>(await historyCheck(new Request(url+suffix,{method:"POST"}),"secret")).json();
  assert.ok((await post("?start=-1")).error);
  const page=await post("?start=0");
  assert.equal(page.next,null);
  assert.equal(page.rows.length,2);
  assert.equal(page.rows[1].treadmill,true);
  assert.ok(page.rows.every(r=>r.timed && r.best));
  assert.doesNotMatch(JSON.stringify(page),/latitude|private|secret|aaaa|08:15/);
  api.mock.mockImplementation(async (_,o)=>o.method==="POST"?Response.json({access_token:"test"}):new Response("",{status:429}));
  assert.deepEqual(await post("?start=75"),{rows:[],next:75,error:"Garmin returned HTTP 429."});
});

test("coverage screen deduplicates, filters 2027 and flags repeated pages",async()=>{
  const elements={scan:{addEventListener(_,fn){this.run=fn}},progress:{},coverage:{replaceChildren(){this.lines=[]},append(p){this.lines.push(p.textContent)}}};
  const document={getElementById:id=>elements[id],createElement:()=>({})};
  const row={date:"2024-02-01",id:"1",run:true,timed:true};
  let calls=0;
  runInNewContext(readFileSync(new URL("../static-icons/history.js",import.meta.url),"utf8"),{
    document,setTimeout:fn=>fn(),fetch:async()=>Response.json({rows:[row,row,{...row,date:"2027-01-02",id:"2"}],next:++calls*3})
  });
  await elements.scan.run();
  assert.equal(calls,2);
  assert.match(elements.progress.textContent,/repeated/);
  assert.match(elements.coverage.lines.join(" "),/2024 · 1 workouts · 1 runs/);
  assert.doesNotMatch(elements.coverage.lines.join(" "),/2027/);
});

test("running trends compare separate surfaces and dates only at similar effort",()=>{
  const source=readFileSync(new URL("../static-icons/history.js",import.meta.url),"utf8");
  const compare=runInNewContext(source.slice(source.indexOf("function trendLines"))+";trendLines");
  const row=(date,pace,hr=140,seconds=1800,treadmill=false)=>({date,treadmill,effort:{pace,hr,seconds}});
  const rows=[];
  for(let i=1;i<=4;i++) rows.push(row("2026-08-0"+i,480),row("2026-12-0"+i,460));
  rows.push(row("2026-12-04",220),row("2026-08-06",480),row("2026-12-06",320,156),
    row("2026-12-07",300,140,3600),row("2026-12-08",310,140,1800,true));
  const lines=compare(rows,"2026-12-28").join(" ");
  assert.match(lines,/Outdoor running · 4 pairs/);
  assert.match(lines,/20 sec\/km faster/);
  assert.match(lines,/Treadmill · 0 of 4/);
  assert.doesNotMatch(compare(rows.slice(0,6),"2026-12-28").join(" "),/faster/);
});

test("Garmin uses cycling watts, rowing 500 m and swim 100 m without mixing equipment",async t=>{
  const items=[];
  for(const [type,first,second] of [["indoor_cycling",120,135],["indoor_rowing",6000,7200],["lap_swimming",1500,1800]]){
    for(let i=1;i<=4;i++) for(const month of ["08","12"]){
      const value=month==="08"?first:second;
      items.push({activityId:items.length+1,startTimeLocal:"2026-"+month+"-0"+i,activityType:{typeKey:type},
        elapsedDuration:1800,averageHR:135,...(type==="indoor_cycling"?{avgPower:value}:{distance:value})});
    }
  }
  items.push({...items[0],activityId:99,activityType:{typeKey:"cycling"},avgPower:null,distance:15000});
  items.push({...items[0],activityId:100,activityType:{typeKey:"strength_training"}});
  t.mock.method(globalThis,"fetch",async(url,o)=>o.method==="POST"?Response.json({access_token:"test"}):
    Response.json(new URL(url).searchParams.get("start")==="0"?items:[]));
  const {rows}=await (await historyCheck(new Request("https://example.test/",{method:"POST"}),"test")).json();
  assert.equal(rows.at(-1).effort,undefined);
  const source=readFileSync(new URL("../static-icons/history.js",import.meta.url),"utf8");
  const compare=runInNewContext(source.slice(source.indexOf("function trendLines"))+";trendLines");
  const text=compare(rows.filter(r=>r.sport),"2026-12-28").join(" ");
  for(const str of ["15 W higher","25 sec/500 m faster","20 sec/100 m faster","Outdoor cycling · 0 of 4"]) assert.ok(text.includes(str),text);
});

test("outdoor speed uses similar distances without HR or power and Concept2 accepts ten minutes",async t=>{
  const items=[];
  function add(type,date,distance,elapsedDuration,extra={}){
    items.push({activityId:items.length+1,startTimeLocal:date,activityType:{typeKey:type},distance,elapsedDuration,...extra});
  }
  for(let i=1;i<=4;i++){
    add("cycling","2026-08-0"+i,10000,1800);
    add("road_biking","2026-12-0"+i,10500,1350,{averageHR:170,avgPower:100});
  }
  add("cycling","2026-08-05",20000,3600);
  add("cycling","2026-12-05",23000,3600);
  add("indoor_rowing","2026-12-01",2000,600,{averageHR:130});
  add("indoor_cycling","2026-12-02",10000,900,{averageHR:130});
  t.mock.method(globalThis,"fetch",async(url,o)=>o.method==="POST"?Response.json({access_token:"test"}):
    Response.json(new URL(url).searchParams.get("start")==="0"?items:[]));
  const {rows}=await (await historyCheck(new Request("https://example.test/",{method:"POST"}),"test")).json();
  assert.deepEqual(rows[1].effort,{km:10.5,kph:28});
  assert.equal(rows.at(-2).effort.pace,150);
  assert.equal(rows.at(-1).effort,undefined);
  const source=readFileSync(new URL("../static-icons/history.js",import.meta.url),"utf8");
  const compare=runInNewContext(source.slice(source.indexOf("function trendLines"))+";trendLines");
  const text=compare(rows,"2026-12-28").join(" ");
  assert.match(text,/Outdoor cycling · 4 pairs.*8.0 km\/h faster/);
  assert.match(text,/Concept2 rowing/);
});
