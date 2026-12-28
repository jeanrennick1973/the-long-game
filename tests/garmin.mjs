import test from "node:test";
import assert from "node:assert/strict";
import { checkGarmin } from "../src/garmin.js";

test("Garmin only exchanges a configured key on POST and never echoes credentials",async t=>{
  const api=t.mock.method(globalThis,"fetch",async()=>Response.json({access_token:"private-token"}));
  const check=(method,key)=>checkGarmin(method,key,s=>s);
  assert.match(await check("GET","private-key"),/Ready/);
  assert.match(await check("POST"),/Add GARMIN/);
  assert.equal(api.mock.callCount(),0);
  const html=await check("POST","private-key");
  assert.match(html,/Connection verified/);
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
    ["private",200,/unrecognized text/],['"private-12345678901234567890"',200,/token-like/],
    ["eyJhbGciOiJIUzI1NiJ9.eyJwcml2YXRlIjp0cnVlfQ.private",200,/token-like/]
  ]){
    api.mock.mockImplementation(async()=>new Response(body,{status}));
    const result=await run();
    assert.match(result,pattern);
    assert.doesNotMatch(result,/private/);
  }
});
