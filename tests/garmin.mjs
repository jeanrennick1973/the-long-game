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
