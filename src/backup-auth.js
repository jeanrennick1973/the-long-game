import { manualBackup, scheduleStatus } from "./backup.js";
import { BASE_URL } from "./auth.js";

const callback = BASE_URL + "/backup/callback";
const scope = "https://www.googleapis.com/auth/drive.file";
const cookieName = "__Host-tlg_drive";
const encode = s => new TextEncoder().encode(s);
const pack = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unpack = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

function redirect(location, state = "") {
  return new Response(null, { status: 303, headers: {
    Location: location,
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "Set-Cookie": cookieName + "=" + state +
      "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" + (state ? 600 : 0)
  } });
}

// Keep exported D1 data unusable as a Drive credential without the Worker secret.
// Reconnect Drive after rotating the backup OAuth client secret.
async function key(env) {
  const material = await crypto.subtle.importKey("raw",
    encode(env.BACKUP_CLIENT_SECRET), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({
    name: "HKDF", hash: "SHA-256", salt: encode(env.BACKUP_CLIENT_ID),
    info: encode("the-long-game/drive-refresh/v1")
  }, material, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}

class GrantError extends Error {}

// Workers before 2026-12-22 reject redirect: "error". Manual plus response.ok rejects redirects without following them.
async function exchange(env, params) {
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", redirect: "manual",
    body: new URLSearchParams({
      client_id: env.BACKUP_CLIENT_ID.trim(),
      client_secret: env.BACKUP_CLIENT_SECRET.trim(),
      ...params
    })
  });
  if (!response.ok) {
    const { error } = await response.json();
    if (error === "invalid_client") throw new GrantError("client");
    if (error === "invalid_grant" && params.code) throw new GrantError("expired");
    if (error === "redirect_uri_mismatch") throw new GrantError("callback");
    throw new Error("Drive authorization failed");
  }
  const tokens = await response.json();
  if (!tokens.access_token) throw new Error("Missing access token");
  if (tokens.scope != null && !tokens.scope.split(/\s+/).includes(scope)) {
    throw new GrantError("permission");
  }
  return tokens;
}

async function seal(env, token) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv }, await key(env), encode(token));
  return [pack(iv), pack(encrypted)];
}

async function save(env, values) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS backup_auth (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    nonce TEXT NOT NULL, ciphertext TEXT NOT NULL
  )`).run();
  await env.DB.prepare(`INSERT OR REPLACE INTO backup_auth
    (id, nonce, ciphertext) VALUES (1, ?, ?)`).bind(...values).run();
}

export async function driveAccessToken(env) {
  const row = await env.DB.prepare(
    "SELECT nonce, ciphertext FROM backup_auth WHERE id = 1").first();
  if (!row) throw new Error("Drive not connected");
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: unpack(row.nonce) }, await key(env), unpack(row.ciphertext));
  const tokens = await exchange(env, {
    grant_type: "refresh_token", refresh_token: new TextDecoder().decode(decrypted)
  });
  return tokens.access_token;
}

// Called only after the Worker's origin and signed-in session checks.
export async function backupAuth(request, env, page) {
  const { pathname, searchParams } = new URL(request.url);
  if (pathname === "/backup/manual" && request.method === "POST") {
    const result = await manualBackup(env, driveAccessToken);
    if (result.error) return redirect("/backup?result=" + result.error);
    return page(`<section class="panel"><h2>Backup verified</h2>
      <p>The Long Game — Backups → Manual</p>
      <p style="overflow-wrap:anywhere">${result.name}</p>
      <p>${result.size.toLocaleString("en-CA")} bytes · SHA-256 matched</p>
      <a class="button" href="/backup">Backup settings</a></section>`);
  }
  if (request.method !== "GET") return new Response(null, { status: 405 });
  if (!env.BACKUP_CLIENT_ID || !env.BACKUP_CLIENT_SECRET) {
    return page("<p>Backup credentials are missing in Cloudflare.</p>", 503);
  }
  if (pathname === "/backup/start") {
    const state = crypto.randomUUID();
    const query = new URLSearchParams({
      client_id: env.BACKUP_CLIENT_ID.trim(), redirect_uri: callback, response_type: "code",
      scope, state, access_type: "offline", prompt: "consent"
    });
    return redirect("https://accounts.google.com/o/oauth2/v2/auth?" + query, state);
  }
  if (pathname === "/backup/callback") {
    const state = searchParams.get("state");
    const cookies = (request.headers.get("Cookie") || "").split(/;\s*/);
    const code = searchParams.get("code");
    if (!state || !cookies.includes(cookieName + "=" + state) || !code) {
      return redirect("/backup?result=cancelled");
    }
    let step = "exchange";
    try {
      const tokens = await exchange(env, {
        code, redirect_uri: callback, grant_type: "authorization_code"
      });
      if (!tokens.refresh_token) return redirect("/backup?result=offline");
      // Verify unattended access and Drive API availability before replacing a grant.
      step = "refresh";
      const refreshed = await exchange(env, {
        grant_type: "refresh_token", refresh_token: tokens.refresh_token
      });
      step = "drive";
      const check = await fetch("https://www.googleapis.com/drive/v3/about?fields=kind", {
        headers: { Authorization: "Bearer " + refreshed.access_token }, redirect: "manual"
      });
      if (!check.ok) return redirect("/backup?result=drive");
      step = "encrypt";
      const values = await seal(env, refreshed.refresh_token || tokens.refresh_token);
      step = "storage";
      await save(env, values);
      return redirect("/backup?result=connected");
    } catch (error) {
      // Never expose provider messages, authorization codes or tokens.
      const reason = error instanceof GrantError ? error.message : step;
      return redirect("/backup?result=" + reason);
    }
  }
  if (pathname !== "/backup") return new Response(null, { status: 404 });
  const table = await env.DB.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='backup_auth'").first();
  const saved = table && await env.DB.prepare("SELECT 1 FROM backup_auth WHERE id=1").first();
  const result = searchParams.get("result");
  const message = new Map([
    ["snapshot", "Could not build the SQL export from D1."],
    ["folder", "Could not open a private backup folder. Check for duplicate or shared folders."],
    ["upload", "Google Drive upload failed."],
    ["verify", "Upload could not be verified. Keep the original database intact."],
    ["cancelled", "Authorization cancelled or expired. Please try again."],
    ["offline", "Offline access was not granted. Please reconnect."],
    ["drive", "Check that the Google Drive API is enabled in your Personal mode project."],
    ["client", "Google rejected the backup client credentials. Check that BACKUP_CLIENT_ID and BACKUP_CLIENT_SECRET belong to the same Personal mode client."],
    ["expired", "Google rejected the authorization code. Start a new connection below."],
    ["callback", "Google rejected the redirect URI. Check the backup callback address."],
    ["permission", "Google Drive file access was not granted. Reconnect and allow file access."],
    ["exchange", "The initial Google token exchange failed."],
    ["refresh", "Google could not renew the token for offline access."],
    ["encrypt", "The Worker could not encrypt the Drive authorization."],
    ["storage", "The Worker could not save the encrypted authorization in D1."],
    ["failed", "Please start a fresh connection below."]
  ]).get(result);
  const status = saved
    ? "Google Drive connected. Weekly, monthly and annual backups are scheduled."
    : "Allow The Long Game to manage the backup files it creates in your Drive.";
  return page(`<section class="panel"><h2>Google Drive backups</h2>
    <p>${message || status}</p>
    ${saved ? await scheduleStatus(env.DB) : ""}
    ${saved ? `<p>Save a readable SQL copy of your game and journal in your private Drive. Drive credentials are excluded.</p>
      <form method="POST" action="/backup/manual"><button type="submit">Back up now</button></form>` : ""}
    <a class="button secondary" href="/backup/start">${saved ? "Reconnect" : "Connect"} Google Drive</a>
    <a class="button secondary" href="/">Home</a></section>`);
}
