import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import worker from "../src/index.js";
import { BASE_URL } from "../src/auth.js";
import { driveAccessToken } from "../src/backup-auth.js";

test("Drive setup requires login, state, offline access and a working Drive API", async t => {
  const db = new DatabaseSync(":memory:");
  const env = {
    GOOGLE_CLIENT_ID: "login", GOOGLE_CLIENT_SECRET: "login-secret",
    BACKUP_CLIENT_ID: "backup", BACKUP_CLIENT_SECRET: "backup-secret",
    SESSION_SECRET: "session", ALLOWED_EMAIL: "owner@example.org",
    DB: { prepare(sql) {
      const stmt = db.prepare(sql);
      return { first: () => stmt.get(), run: () => stmt.run(),
        bind: (...args) => ({ run: () => stmt.run(...args) }) };
    } }
  };
  const get = (path, cookie = "") =>
    worker.fetch(new Request(BASE_URL + path, { headers: { cookie } }), env);
  const cookie = res => res.headers.getSetCookie()[0].split(";")[0];
  const location = res => res.headers.get("Location");
  const scope = "https://www.googleapis.com/auth/drive.file";
  let mode = "ok";
  const mock = t.mock.method(globalThis, "fetch", async (url, options) => {
    if (url.includes("/drive/") || options.body?.get("client_id") === "backup") {
      assert.equal(options.redirect, "manual");
      if (mode === "redirect") return Response.redirect("https://example.org");
    }
    if (url.includes("/userinfo")) return Response.json({email:env.ALLOWED_EMAIL,email_verified:true});
    if (url.includes("/drive/")) return new Response("{}", { status: mode === "disabled" ? 403 : 200 });
    const body = options.body;
    if (body.get("client_id") === "login") return Response.json({access_token:"login-token"});
    assert.equal(body.get("client_id"), "backup");
    if (mode === "client") return Response.json({error:"invalid_client"}, {status:401});
    if (mode === "permission") return Response.json({access_token:"short",scope:"email"});
    if (body.has("refresh_token")) {
      if (mode === "refresh") return Response.json({error:"invalid_grant"}, {status:400});
      assert.equal(body.get("refresh_token"), "offline-secret");
      return Response.json({access_token:"renewed"});
    }
    return Response.json({scope, access_token:"short", refresh_token:mode === "missing" ? null : "offline-secret"});
  });
  assert.equal((await get("/backup/start")).status, 401);
  const login = await get("/auth/login");
  const state = new URL(location(login)).searchParams.get("state");
  const session = cookie(await get("/auth/callback?state=" + state + "&code=test",cookie(login)));
  assert.match(await (await get("/backup?result=connected",session)).text(), /Connect Google Drive/);
  const start = await get("/backup/start",session);
  const params = new URL(location(start)).searchParams;
  assert.equal(params.get("scope"),scope);
  assert.equal(params.get("access_type"),"offline");
  const callback = "/backup/callback?code=test&state=" + params.get("state");
  const cookies = session + "; " + cookie(start);
  assert.match(location(await get(callback,session)), /cancelled/);
  assert.equal(mock.mock.callCount(),2);
  for (const [scenario, result] of [["redirect","exchange"],["client","client"],["permission","permission"],["refresh","refresh"],["missing","offline"],["disabled","drive"],["ok","connected"]]) {
    mode = scenario;
    assert.equal(location(await get(callback,cookies)), "/backup?result=" + result);
  }
  assert.match(await (await get("/backup",session)).text(), /Google Drive connected/);
  assert.ok(!JSON.stringify(db.prepare("SELECT * FROM backup_auth").get()).includes("offline-secret"));
  assert.equal(await driveAccessToken(env),"renewed");
  await assert.rejects(driveAccessToken({...env,BACKUP_CLIENT_SECRET:"changed"}));
  db.close();
});
