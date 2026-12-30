import { launch, paused } from "./launch.js";
import { assessTraining } from "./training.js";
import { homeWorkouts, overnight } from "./workouts.js";
import { checkGarmin, historyCheck } from "./garmin.js";
import { questCheck } from "./quest-check.js";
import { previewQuest, activeQuests, questBoard, offerIfDue, QUEST_CSS } from "./quests.js";
import { PROFILE_CSS, profilePage, reviewProfile } from "./profile.js";
import { runSchedule } from "./backup.js";
import { backupAuth, driveAccessToken } from "./backup-auth.js";
import { recoverSavedEntry } from "./recovery.js";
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

import {
  getJournal,
  renderJournal,
  JOURNAL_CSS
} from "./journal.js";

import {
  getChronicle,
  renderChronicle,
  CHRONICLE_CSS
} from "./chronicle.js";

import { rewardNotice, NOTICE_CSS } from "./reward-notice.js";

function navigation(active) {
  const links = [
    { path: "/", label: "Home" },
    { path: "/character", label: "Character" },
    { path: "/journal", label: "Journal" },
        { path: "/chronicle", label: "Chronicle" },
    { path: "/lwl", label: "LWL" }
  ];

  return `
    <nav class="navigation" aria-label="Main navigation">
      ${links.map(link => `
        <a
          href="${link.path}"
          class="${active === link.path ? "active" : ""}"
          ${active === link.path ? 'aria-current="page"' : ""}
        >
          ${link.label}
        </a>
      `).join("")}
    </nav>
  `;
}

function page(content, status = 200) {
  return new Response(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="theme-color" content="#181c24">
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
  <link rel="icon" type="image/png" href="/apple-touch-icon.png">
  <title>The Long Game</title>
  <style>
    * {
      box-sizing: border-box;
    }

    body {
      margin: 0;
      min-height: 100dvh;
      background: radial-gradient(
        ellipse at center, #292e38, #181c24 75%
      );
      background-attachment: fixed;
      color: #cda77c;
      font-family: Georgia, serif;
      text-align: center;
    }

    main {
      padding: 32px 20px;
      width: 100%;
      max-width: 480px;
      margin: 0 auto;
    }

    svg {
      width: 64px;
      height: 77px;
    }

    h1 {
      font-size: clamp(24px, 5vw, 36px);
      font-weight: normal;
      letter-spacing: 0.18em;
      text-transform: uppercase;
      margin: 18px 0 8px;
    }

    p {
      color: #a7adb7;
      line-height: 1.5;
    }

    .tagline {
      font-style: italic;
      margin: 8px 0 24px;
    }

    .navigation {
      display: flex;
      justify-content: space-evenly;
      align-items: center;
      flex-wrap: wrap;
      gap: 4px;
      border-top: 1px solid #49433d;
      border-bottom: 1px solid #49433d;
      margin: 24px 0 28px;
      padding: 4px 0;
    }

    .navigation a {
      color: #a7adb7;
      text-decoration: none;
      padding: 12px 8px;
      font-size: 0.9rem;
      border-bottom: 2px solid transparent;
      transition: color 0.2s;
    }

    .navigation a:hover {
      color: #e0bf99;
    }

    .navigation a.active {
      color: #cda77c;
      border-bottom-color: #cda77c;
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

    .sign-out {
      margin-top: 36px;
    }

    .sign-out button {
      background: transparent;
      border: none;
      color: #8c939f;
      font-size: 0.85rem;
      padding: 10px;
      margin: 0 auto;
    }

    .sign-out button:hover {
      color: #cda77c;
    }

    .footer {
      margin-top: 36px;
      font-size: 11px;
      letter-spacing: 0.2em;
      color: #777e89;
    }

    ${CHARACTER_CSS}
    ${PROFILE_CSS}
    ${ACTIVITY_CSS}
    ${NOTICE_CSS}
    ${LWL_CSS}
    ${QUEST_CSS}
    ${JOURNAL_CSS}
        ${CHRONICLE_CSS}

  </style>
</head>
<body>
  <main>
    <svg viewBox="0 0 80 96" fill="none"
         stroke="currentColor"
         aria-hidden="true">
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
        "default-src 'none'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'"
    }
  });
}

export default {
  async scheduled(event, env) {
    const now = new Date(event.scheduledTime);
    try {
      await runSchedule(env, driveAccessToken, now);
    } finally {
      await overnight(env,now,submitActivity).catch(()=>console.warn("Garmin sync deferred."));
      await assessTraining(env,now).catch(()=>console.warn("Monthly training assessment deferred."));
      await reviewProfile(env, now).catch(() => console.warn("Profile review deferred."));
      await offerIfDue(env, now).catch(() => console.warn("Quest generation deferred."));
    }
  },

  async fetch(request, env, ctx) {
    try {
      const authResponse = await handleAuth(request, env);

      if (authResponse) {
        return authResponse;
      }

      const url = new URL(request.url);

      const authenticated =
        await validSession(request, env);

      if (!authenticated) {
        if (
          url.pathname !== "/" ||
          request.method !== "GET"
        ) {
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

      if (url.pathname === "/launch-2027" && ["GET","POST"].includes(request.method)) {
        return await launch(request,env,page);
      }
      if (["/","/activity","/workouts"].includes(url.pathname) && await paused(env.DB)) {
        if (url.pathname === "/workouts") return Response.json({items:[]});
        if (url.pathname === "/activity") return new Response("Logging resumes January 1.",{status:412});
        return page(navigation("/")+"<p>Ready for January 1. Logging opens at midnight in Toronto.</p>");
      }

      if (url.pathname === "/workouts" && request.method === "POST") {
        return await homeWorkouts(env);
      }

      if (url.pathname === "/profile/garmin/history" && ["GET","POST"].includes(request.method)) {
        return await historyCheck(request,env.GARMIN_API_KEY,page);
      }

      if (url.pathname === "/profile/garmin" && ["GET","POST"].includes(request.method)) {
        return await checkGarmin(request.method, env.GARMIN_API_KEY, page);
      }

      if (url.pathname === "/profile/quest-check" && ["GET","POST"].includes(request.method)) {
        return await questCheck(request.method, env.GEMINI_API_KEY, page);
      }

      if (url.pathname === "/quests" && request.method === "GET") {
        const now = new Date();
        return page(navigation("/lwl") + questBoard(await activeQuests(env, now), now));
      }

      if (url.pathname === "/profile/quest-preview" && request.method === "POST") {
        return await previewQuest(env, page, navigation("/character"));
      }

      if (url.pathname === "/profile") {
        return await profilePage(request, env, page, navigation("/character"));
      }

      if (url.pathname === "/backup" || url.pathname.startsWith("/backup/")) {
        return await backupAuth(request, env, page);
      }

      if (
        url.pathname === "/activity" &&
        request.method === "POST"
      ) {
        return await submitActivity(request, env);
      }

      if (
        url.pathname === "/" &&
        request.method === "GET"
      ) {
        // Only signed-in Home views trigger background recovery.
        if (ctx?.waitUntil) {
          ctx.waitUntil(recoverSavedEntry(env).catch(() => {
            console.warn("Unable to check saved activities for recovery.");
          }));
        }

        const submitted = url.searchParams.get("submitted");
        const notice = ["1","pending","interpreted"].includes(submitted)
          ? await rewardNotice(env, url.searchParams.get("entry"))
          : "";

        return page(`
          ${navigation("/")}

          ${notice}

          ${renderActivityForm()}

          <form
            class="sign-out"
            method="POST"
            action="/auth/logout"
          >
            <button type="submit">
              Sign out
            </button>
          </form>
        `);
      }

      if (
        url.pathname === "/character" &&
        request.method === "GET"
      ) {
        const character = await getCharacter(env);

        return page(`
          ${navigation("/character")}
          ${renderCharacter(character)}
          <a class="button secondary" href="/profile">Character Profile</a>
        `);
      }

      if (
        url.pathname === "/journal" &&
        request.method === "GET"
      ) {
        const requestedPage = Number(
          url.searchParams.get("page") || 1
        );

        const journalPage =
          Number.isSafeInteger(requestedPage) &&
          requestedPage > 0 &&
          requestedPage <= 10000
            ? requestedPage
            : 1;

        const journal = await getJournal(
          env,
          journalPage
        );

        return page(`
          ${navigation("/journal")}
          ${renderJournal(journal)}
        `);
      }

            if (
        url.pathname === "/chronicle" &&
        request.method === "GET"
      ) {
        const chronicle = await getChronicle(env);

        return page(`
          ${navigation("/chronicle")}
          ${renderChronicle(chronicle)}
        `);
      }

      if (
        url.pathname === "/lwl" &&
        request.method === "GET"
      ) {
        const [lwl, quests] = await Promise.all([getLwlDashboard(env), activeQuests(env)]);

        return page(`
          ${navigation("/lwl")}
          ${renderLwlDashboard(lwl, quests.length)}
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


