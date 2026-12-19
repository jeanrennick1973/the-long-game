const SESSION_AGE = 30 * 24 * 60 * 60;
const SESSION_COOKIE = "tlg_session";
const STATE_COOKIE = "tlg_oauth_state";

export const BASE_URL =
  "https://the-long-game.jean-rennick.workers.dev";

function randomToken() {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(32)),
    b => b.toString(16).padStart(2, "0")
  ).join("");
}

function cookie(name, value, age) {
  return `${name}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
}

function getCookie(request, name) {
  const cookies = request.headers.get("Cookie") || "";
  for (const item of cookies.split(";")) {
    const part = item.trim();
    if (part.startsWith(name + "=")) {
      return part.slice(name.length + 1);
    }
  }
  return "";
}

async function signingKey(secret) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function createSession(email, secret) {
  const payload = btoa(JSON.stringify({
    email,
    expires: Date.now() + SESSION_AGE * 1000
  }));

  const signature = await crypto.subtle.sign(
    "HMAC",
    await signingKey(secret),
    new TextEncoder().encode(payload)
  );

  return payload + "." +
    btoa(String.fromCharCode(
      ...new Uint8Array(signature)
    ));
}

export async function validSession(request, env) {
  try {
    const token = getCookie(request, SESSION_COOKIE);
    const parts = token.split(".");
    if (parts.length !== 2) return false;

    const [payload, signature] = parts;

    const valid = await crypto.subtle.verify(
      "HMAC",
      await signingKey(env.SESSION_SECRET),
      Uint8Array.from(atob(signature),
        c => c.charCodeAt(0)),
      new TextEncoder().encode(payload)
    );

    if (!valid) return false;

    const data = JSON.parse(atob(payload));

    return data.expires > Date.now() &&
      data.email.toLowerCase() ===
      env.ALLOWED_EMAIL.trim().toLowerCase();
  } catch {
    return false;
  }
}

function redirect(location, cookies = [], status = 302) {
  const headers = new Headers({
    Location: location,
    "Cache-Control": "no-store"
  });

  for (const value of cookies) {
    headers.append("Set-Cookie", value);
  }

  return new Response(null, { status, headers });
}

function authError(message, status = 401) {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=UTF-8",
      "Cache-Control": "no-store"
    }
  });
}

export async function handleAuth(request, env) {
  const url = new URL(request.url);

  if (url.origin !== BASE_URL) {
    return authError("Forbidden", 403);
  }

  if (!env.GOOGLE_CLIENT_ID ||
      !env.GOOGLE_CLIENT_SECRET ||
      !env.ALLOWED_EMAIL ||
      !env.SESSION_SECRET) {
    return authError(
      "Authentication configuration incomplete.", 503
    );
  }

  if (url.pathname === "/auth/login" &&
      request.method === "GET") {

    const state = randomToken();

    const google = new URL(
      "https://accounts.google.com/o/oauth2/v2/auth"
    );

    google.search = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: BASE_URL + "/auth/callback",
      response_type: "code",
      scope: "openid email",
      state,
      prompt: "select_account"
    }).toString();

    return redirect(google.toString(), [
      cookie(STATE_COOKIE, state, 600)
    ]);
  }

  if (url.pathname === "/auth/callback" &&
      request.method === "GET") {

    const state = url.searchParams.get("state");
    const code = url.searchParams.get("code");

    if (!state || !code ||
        state !== getCookie(request, STATE_COOKIE)) {
      return authError("Login expired or cancelled.");
    }

    const tokenResponse = await fetch(
      "https://oauth2.googleapis.com/token",
      {
        method: "POST",
        body: new URLSearchParams({
          code,
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          redirect_uri: BASE_URL + "/auth/callback",
          grant_type: "authorization_code"
        })
      }
    );

    if (!tokenResponse.ok) {
      return authError("Google authentication failed.");
    }

    const tokens = await tokenResponse.json();

    const userResponse = await fetch(
      "https://openidconnect.googleapis.com/v1/userinfo",
      {
        headers: {
          Authorization: "Bearer " + tokens.access_token
        }
      }
    );

    if (!userResponse.ok) {
      return authError("Identity verification failed.");
    }

    const user = await userResponse.json();

    if (user.email_verified !== true ||
        !user.email ||
        user.email.toLowerCase() !==
        env.ALLOWED_EMAIL.trim().toLowerCase()) {
      return authError("This account is not authorized.", 403);
    }

    const session = await createSession(
      user.email,
      env.SESSION_SECRET
    );

    return redirect("/", [
      cookie(SESSION_COOKIE, session, SESSION_AGE),
      cookie(STATE_COOKIE, "", 0)
    ]);
  }

  if (request.method === "POST" &&
      request.headers.get("Origin") !== BASE_URL) {
    return authError("Forbidden", 403);
  }

  if (url.pathname === "/auth/logout" &&
      request.method === "POST") {
    return redirect("/", [
      cookie(SESSION_COOKIE, "", 0)
    ], 303);
  }

  return null;
}
