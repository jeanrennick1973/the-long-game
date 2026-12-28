// For trusted Long Game SQL exports only. No network or production connection.
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";

const db = new DatabaseSync(":memory:");
try {
  if (!process.argv[2]) throw Error("Provide the path to a trusted SQL export.");
  const file = readFileSync(process.argv[2]);
  console.log("SHA-256", createHash("sha256").update(file).digest("hex"));
  db.exec("PRAGMA foreign_keys=ON; BEGIN;");
  db.exec(file.toString("utf8"));
  db.exec("COMMIT;");
  if (db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok" ||
      db.prepare("PRAGMA foreign_key_check").get()) throw Error("Integrity check failed.");
  const attributes = db.prepare("SELECT name,rank,level,xp,banked_development FROM attributes ORDER BY name").all();
  if (attributes.map(a=>a.name).join() !== "Connection,Creativity,Knowledge,Spirit,Vitality")
    throw Error("Unexpected attribute list.");
  console.table(attributes);
  console.log(db.prepare("SELECT count(*) AS entries,max(activity_date) AS latest FROM activity_log").get());
  console.log(db.prepare("SELECT count(*) AS rewards FROM reward_log").get());
  console.log(db.prepare("SELECT count(*) AS events FROM lwl_events").get());
  console.log("SQLite restore checks passed. Compare the totals with the expected snapshot.");
} catch (error) {
  console.error("Restore check failed.", error.code || "Check the export path and expected schema.");
  process.exitCode = 1;
} finally {
  db.close();
}
