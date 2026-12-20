import { handleAuth, validSession } from "./auth.js";

import {
  getCharacter,
  renderCharacter,
  CHARACTER_CSS
} from "./character.js";

import {
  renderActivityForm,
  submitActivity,
  ACTIVITY_CSS
} from "./activity.js";

import {
  getLwlDashboard,
  renderLwlDashboard,
  LWL_CSS
} from "./lwl-dashboard.js";

function page(content, status = 200) {
  return new Response(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#181c24">
  <title>The Long Game</title>
  <style>
    * { box-sizing: border-box; }

    body {
      margin: 0;
      min-height: 100dvh;
      display: grid;
      place-items: center;
      background: radial-gradient(
        ellipse at center, #292e38, #181c24 75%
      );
      color: #cda77c;
      font-family: Georgia, serif;
      text-align: center;
    }

    main {
      padding: 24px;
      width: 100%;
      max-width: 480px;
    }

    svg {
      width: 80px;
      height: 96px;
    }

    h1 {
      font-size: clamp(24px, 5vw, 36px);
      font-weight: normal;
      letter-spacing: 0.18em;
      text-transform: uppercase;
    }

    p {
      color: #a7adb7;
      line-height: 1.5;
    }

    .tagline {
      font-style: italic;
    }

    .button, button {
      display: block;
      width: 100%;
      max-width: 280px;
      margin: 24px auto 0;
      padding: 14px 20px;
      border: 1px solid #cda77c;
      border-radius: 8px;
      background: #cda77c;
      color: #181c24;
      font-family: inherit;
      font-size: 16px;
      text-decoration: none;
      cursor: pointer;
    }

    .secondary {
      background: transparent;
      color: #cda77c;
    }

    .panel {
      border: 1px solid #49433d;
      background: #20252d;
      border-radius: 12px;
      padding: 20px;
      margin-top: 28px;
    }

    .footer {
      margin-top: 48px;
      font-size: 11px;
      letter-spacing: 0.2em;
      color: #777e89;
    }
    ${CHARACTER_CSS}
${ACTIVITY_CSS}
${LWL_CSS}
    
    
  </style>
</head>
<body>
  <main>
    <svg viewBox="0 0 80 96" fill="none"
         stroke="currentColor">
      <path d="M40 5 L72 17 V47 Q72 73 40 90 Q8 73 8 47 V17 Z"
        stroke-width="2"/>
      <path d="M40 16 L61 25 V47 Q61 65 40 78 Q19 65 19 47 V25 Z"
        stroke-width="1"/>
      <path d="M40 29 V64 M27 43 H53"
        stroke-width="2"/>
    </svg>

    <h1>The Long Game</h1>
    <p class="tagline">A life in progress</p>

    ${content}

    <div class="footer">EST. 1973</div>
  </main>
</body>
</html>`, {
    status,
    headers: {
      "Content-Type": "text/html; charset=UTF-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "same-origin",
      "Content-Security-Policy":
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    }
  });
}

export default {
  async fetch(request, env) {
    try {
      const authResponse = await handleAuth(request, env);

      if (authResponse) {
        return authResponse;
      }

      const url = new URL(request.url);
      const authenticated = await validSession(request, env);

      if (!authenticated) {
        if (url.pathname !== "/" ||
            request.method !== "GET") {
          return new Response("Unauthorized", {
            status: 401
          });
        }

        return page(`
          <a class="button" href="/auth/login">
            Sign in with Google
          </a>
          <p>Private access only.</p>
        `);
      }

      if (url.pathname === "/activity" &&
          request.method === "POST") {
        return await submitActivity(request, env);
      }
      
      if (url.pathname === "/" &&
          request.method === "GET") {

        const character = await getCharacter(env);
const lwl = await getLwlDashboard(env);

        return page(`
                    ${renderCharacter(character)}
                    ${renderLwlDashboard(lwl)}

          ${url.searchParams.get("submitted") === "1"
            ? '<p class="submission-notice">Activity recorded. Rewards applied.</p>'
            : url.searchParams.get("submitted") === "interpreted"
            ? '<p class="submission-notice">Activity interpreted. Rewards pending.</p>'
            : url.searchParams.get("submitted") === "pending"
            ? '<p class="submission-notice">Activity saved. AI interpretation pending.</p>'
            : ""}

          ${renderActivityForm()}

          <form method="POST" action="/auth/logout">
            <button class="secondary" type="submit">
              Sign out
            </button>
          </form>
        `);
      }

      return new Response("Not found", {
        status: 404
      });

    } catch (error) {
      console.error("Application error", error);

      return page(
        "<p>Application error. Please try again.</p>",
        500
      );
    }
  }
};
