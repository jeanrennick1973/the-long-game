import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { manualBackup, snapshot } from "../src/backup.js";

function fixture() {
  const db = new DatabaseSync(":memory:");
  db.exec(`CREATE TABLE activity_log(id INTEGER PRIMARY KEY, original_input TEXT);
    CREATE TABLE attributes(id INTEGER PRIMARY KEY, xp INTEGER);
    CREATE TABLE backup_auth(ciphertext TEXT);
    INSERT INTO backup_auth VALUES ('excluded-secret');
    INSERT INTO attributes VALUES (1,766);
    CREATE INDEX attr_xp ON attributes(xp);
    INSERT INTO activity_log VALUES(1,'It''s done. 🎹
Second line');
    INSERT INTO activity_log VALUES(2,NULL);
    CREATE TRIGGER tally AFTER INSERT ON activity_log BEGIN
      UPDATE attributes SET xp=xp+10;
    END;`);
  return {
    prepare(sql) {return {all:()=>({results:db.prepare(sql).all()})};},
    batch: stmts => stmts.map(s => s.all())
  };
}

test("restore journal and XP without replaying triggers or exporting credentials",async () => {
  const sql = new TextDecoder().decode(await snapshot(fixture()));
  assert.doesNotMatch(sql,/backup_auth|excluded-secret/);
  const restored = new DatabaseSync(":memory:");
  restored.exec(sql);
  const rows = restored.prepare("SELECT * FROM activity_log").all();
  assert.equal(rows[0].original_input,"It's done. 🎹\nSecond line");
  assert.equal(rows[1].original_input,null);
  const xp = () => restored.prepare("SELECT xp FROM attributes").get().xp;
  assert.equal(xp(),766);
  restored.exec("INSERT INTO activity_log VALUES(3,'new entry')");
  assert.equal(xp(),776);
  assert.equal(restored.prepare("PRAGMA integrity_check").get().integrity_check,"ok");
});

test("only a private destination and matching Drive checksum succeed",async t => {
  let mode = "ok";
  t.mock.method(globalThis,"fetch", async (url, options) => {
    assert.equal(options.redirect,"manual");
    if (options.method === "PUT") {
      const digest = await crypto.subtle.digest("SHA-256",options.body);
      return Response.json({id:"file",size:String(options.body.length),
        sha256Checksum:mode === "bad" ? "incorrect" : Buffer.from(digest).toString("hex")});
    }
    if (String(url).includes("uploadType")) return new Response(null,
      {headers:{Location:"https://www.googleapis.com/upload/drive/v3/files?upload_id=example"}});
    if (options.method === "POST") return Response.json({id:"created",shared:false});
    return Response.json({files:mode === "shared" ? [{id:"folder",shared:true}] : []});
  });
  const run = () => manualBackup({DB:fixture()}, async () => "test");
  assert.match((await run()).name,/\.sql$/);
  mode = "bad";
  assert.equal((await run()).error,"verify");
  mode = "shared";
  assert.equal((await run()).error,"folder");
});
