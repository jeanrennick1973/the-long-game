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
