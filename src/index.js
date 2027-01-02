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

      if (["/api/stridelab/status","/api/stridelab/activities"].includes(url.pathname)) {
        return await slbActivities(request,env);
      }

      const authenticated =
        await validSession(request, env);

      if (!authenticated) {
        if (url.pathname === "/stridelab/connect" && request.method === "GET") {
          return slbPage("<p>Sign in to The Journey first, then reopen this connection page.</p><p><a href=\"/\">Open The Journey</a></p>",401);
        }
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

      if (url.pathname === "/stridelab/connect") {
        return await slbConnect(request,env);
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



// StrideLab has read-only access to recent Garmin summaries. No journal or
// training database access, no Garmin credentials in responses.
// Same-origin form submissions must retain Origin for handleAuth CSRF validation.
const SLB_HEADERS={"Cache-Control":"no-store, private","X-Content-Type-Options":"nosniff","Referrer-Policy":"same-origin"};
const slbJson=(value,status=200)=>Response.json(value,{status,headers:SLB_HEADERS});
const slbHex=bytes=>Array.from(new Uint8Array(bytes),x=>x.toString(16).padStart(2,"0")).join("");
async function slbDigest(token){
  return slbHex(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(token)));
}
function slbPage(content,status=200){
  return new Response(`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>StrideLab connection</title><style>body{font:16px system-ui;margin:40px auto;max-width:640px;padding:0 20px;color:#17283c}button{font:inherit;padding:12px 18px;border:0;border-radius:8px;background:#1265e9;color:#fff}input{box-sizing:border-box;width:100%;font:16px monospace;padding:12px;margin:12px 0}a{color:#1265e9}</style><h1>Connect StrideLab</h1>${content}<p><a href="/">Return to The Journey</a></p></html>`,{status,headers:{...SLB_HEADERS,"Content-Type":"text/html; charset=utf-8","Content-Security-Policy":"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'"}});
}
async function slbConnect(request,env){
  if(request.method==="GET"){
    if(!env.GARMIN_API_KEY?.trim())return slbPage("<p>Garmin is not configured in The Journey.</p>",503);
    return slbPage('<p>Generate a private access token allowing StrideLab to read your recent Garmin workouts. Your Garmin key remains in The Journey.</p><p>Generating another token replaces the previous StrideLab token on all computers. It does not change your Garmin key.</p><form method="post" action="/stridelab/connect"><button type="submit">Generate StrideLab token</button></form>');
  }
  if(request.method!=="POST")return slbPage("<p>Method not allowed.</p>",405);
  if(!env.GARMIN_API_KEY?.trim())return slbPage("<p>Garmin is not configured in The Journey.</p>",503);
  const token="slb_"+slbHex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS stridelab_bridge_access (id INTEGER PRIMARY KEY CHECK(id=1), token_hash TEXT NOT NULL)").run();
  await env.DB.prepare("INSERT OR REPLACE INTO stridelab_bridge_access (id, token_hash) VALUES (1, ?)").bind(await slbDigest(token)).run();
  return slbPage(`<p>Copy this token into StrideLab on your Mac or PC. Save it privately if you will need it on a second computer. It cannot be recovered from this page later.</p><label>StrideLab token<input readonly value="${token}" autocomplete="off" spellcheck="false"></label><p>Your Garmin connection in The Journey is unchanged.</p>`);
}
async function slbAuthorized(request,env){
  const auth=request.headers.get("Authorization")||"";
  if(!/^Bearer slb_[0-9a-f]{64}$/.test(auth))return false;
  try{
    const record=await env.DB.prepare("SELECT token_hash FROM stridelab_bridge_access WHERE id=1 AND token_hash=?").bind(await slbDigest(auth.slice(7))).first();
    return !!record;
  }catch{return false;}
}
function slbDate(value){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(value||""))return null;
  const ms=Date.parse(value+"T00:00:00Z");
  return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===value?ms:null;
}
const SLB_NUMBERS=("distance duration movingDuration elapsedDuration averageSpeed maxSpeed averageHR maxHR averageHeartRate maxHeartRate avgPower averagePower averageWatts maxPower normPower normalizedPower elevationGain elevationLoss totalAscent totalDescent averageRunningCadenceInStepsPerMinute averageRunCadence averageBikingCadenceInRevPerMinute averageBikeCadence aerobicTrainingEffect trainingEffect anaerobicTrainingEffect activityTrainingLoad trainingLoad calories totalDistance totalDuration totalTimerTime").split(" ");
function slbSummary(item){
  const id=String(item?.activityId??"");
  const type=item?.activityType?.typeKey;
  const stamp=item?.startTimeLocal;
  if(!/^\d+$/.test(id)||typeof type!=="string"||!/^[a-zA-Z_ -]{1,60}$/.test(type)||typeof stamp!=="string"||!/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/.test(stamp))throw Error("Unexpected Garmin activity identity");
  return {activityId:id, activityType:{typeKey:type},startTimeLocal:stamp,
    activityName:typeof item.activityName==="string"?item.activityName.slice(0,250):type,
    ...Object.fromEntries(SLB_NUMBERS.filter(k=>Number.isFinite(item[k])).map(k=>[k,item[k]]))};
}
async function slbActivities(request,env){
  if(request.method!=="GET")return slbJson({error:"Method not allowed."},405);
  if(!await slbAuthorized(request,env))return slbJson({error:"StrideLab token is missing or invalid."},401);
  if(!env.GARMIN_API_KEY?.trim())return slbJson({error:"Garmin is not configured in The Journey."},503);
  const url=new URL(request.url);
  if(url.pathname==="/api/stridelab/status")return slbJson({ok:true});
  const start=url.searchParams.get("start"),end=url.searchParams.get("end"),a=slbDate(start),b=slbDate(end);
  const now=Date.now(),day=86400000;
  if(a===null||b===null||a>b||b-a>29*day||a<now-32*day||b>now+2*day)return slbJson({error:"Choose a recent date range of at most 30 days."},400);
  const secret=env.GARMIN_API_KEY.trim().replace(/^ApiKey +/i,"");
  if(!secret||/[^!-~]/.test(secret))return slbJson({error:"Garmin key configuration is invalid."},503);
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),22000);
  try {
    const tokenResponse=await fetch("https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token",{method:"POST",redirect:"manual",signal:controller.signal,headers:{Authorization:"ApiKey "+secret}});
    if(!tokenResponse.ok)return slbJson({error:"Garmin authentication failed (HTTP "+tokenResponse.status+")."},502);
    const raw=(await tokenResponse.text()).trim();
    let response;
    try{response=JSON.parse(raw)}catch{response=raw}
    const token=typeof response==="string"?response:response?.access_token??response?.accessToken;
    if(typeof token!=="string"||!/^[a-zA-Z0-9._~+/-]+=*$/.test(token.trim()))return slbJson({error:"Garmin token response was unexpected."},502);
    const items=[],seen=new Set();
    let offset=0;
    for(let page=0;page<20;page++){
      const query=new URLSearchParams({start:String(offset),limit:"100",startDate:start,endDate:end});
      const result=await fetch("https://personal.connectapi.garmin.com/activitylist-service/activities/search/activities?"+query,{redirect:"manual",signal:controller.signal,headers:{Authorization:"Bearer "+token.trim(),Accept:"application/json"}});
      if(!result.ok)return slbJson({error:"Garmin activities request failed (HTTP "+result.status+")."},502);
      const rows=await result.json();
      if(!Array.isArray(rows))return slbJson({error:"Unexpected Garmin activity list."},502);
      if(!rows.length)return slbJson({items});
      for(const row of rows){
        const item=slbSummary(row),date=item.startTimeLocal.slice(0,10);
        if(seen.has(item.activityId))return slbJson({error:"Repeated Garmin activity page; no partial import."},502);
        seen.add(item.activityId);
        if(date>=start&&date<=end)items.push(item);
      }
      offset+=rows.length;
    }
    return slbJson({error:"Garmin activity limit reached; no partial import."},502);
  }catch{return slbJson({error:"Garmin activity retrieval did not complete. Try again."},502)}
  finally{clearTimeout(timer)}
}

