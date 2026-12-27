import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { due, runSchedule, scheduleStatus } from "../src/backup.js";

test("Toronto boundaries, including DST and year end", () => {
  assert.deepEqual(due(new Date("2026-12-28T04:59Z")),[]);
  assert.deepEqual(due(new Date("2026-12-28T05:05Z")),[["Weekly","2026-12-27"]]);
  assert.deepEqual(due(new Date("2027-03-15T05:05Z")),[["Weekly","2027-03-14"]]);
  assert.deepEqual(due(new Date("2027-11-08T07:05Z")),[["Weekly","2027-11-07"]]);
  assert.deepEqual(due(new Date("2024-01-01T05:05Z")),
    [["Weekly","2023-12-31"],["Monthly","2023-12"],["Annual","2023"]]);
});

test("retry only failed uploads and retire only verified scheduled copies", async t => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE activity_log(id INTEGER); CREATE TABLE attributes(xp INTEGER)");
  const DB = {
    prepare(sql) {
      const stmt = db.prepare(sql);
      const bound = (...args) => ({
        run:()=>({meta:stmt.run(...args)}),first:()=>stmt.get(...args),
        all:()=>({results:stmt.all(...args)})
      });
      return {...bound(),bind:bound};
    },
    batch: stmts => stmts.map(s=>s.all())
  };
  const stored = new Map(), trashed = [];
  let name,fail=true;
  t.mock.method(globalThis,"fetch",async (url,opts)=>{
    const dest = new URL(url);
    const id = decodeURIComponent(dest.pathname.split("/").pop());
    if (dest.searchParams.has("q")) return Response.json({files:[{id:"p",shared:false}]});
    if (opts.method === "POST") {
      name = JSON.parse(opts.body).name;
      return new Response(null,{headers:{Location:"https://www.googleapis.com/upload"}});
    }
    if (opts.method === "PUT") {
      if (fail && name.includes("Monthly")) return new Response(null,{status:503});
      assert.ok(!stored.has(name));
      const hash = Buffer.from(await crypto.subtle.digest("SHA-256",opts.body)).toString("hex");
      const file = {id:name,name,parents:["p"],shared:false,sha256Checksum:hash,size:opts.body.length};
      stored.set(name,file);
      return Response.json(file);
    }
    if (opts.method === "PATCH") {
      assert.deepEqual(JSON.parse(opts.body),{trashed:true});
      trashed.push(id);
    }
    return Response.json(stored.get(id));
  });
  const run = date => runSchedule({DB},async () => "token",new Date(date));
  await assert.rejects(run("2024-01-01T05:05Z"),/Monthly upload/);
  assert.equal(stored.size,2);
  assert.match(await scheduleStatus(DB),/Monthly · 2023-12 · Failed/);
  fail=false;
  await run("2024-01-01T07:05Z");
  await run("2024-01-01T07:05Z");
  assert.equal(stored.size,3);
  for (let i=1;i<=8;i++) await run(Date.UTC(2024,0,1+7*i,5,5));
  assert.deepEqual(trashed,["The-Long-Game-Weekly-2023-12-31.sql"]);
  for (let i=1;i<=12;i++) await run(Date.UTC(2024,i,1,5,5));
  assert.ok(trashed.includes("The-Long-Game-Monthly-2023-12.sql"));
  assert.ok(!trashed.some(n=>n.includes("Annual")));
  db.close();
});
