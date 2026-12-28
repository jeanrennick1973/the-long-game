const endpoint = "https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token";

export async function checkGarmin(method, secret, page) {
  const show = message => page(`<section class="card"><h2>Garmin Connect</h2>
    <p>${message}</p><p>No workouts are imported by this check.</p>
    <form method="post" action="/profile/garmin">
      <button type="submit">Preview recent workouts</button>
    </form></section>`);
  if (!secret?.trim()) return show("Add GARMIN_API_KEY as a Worker secret first.");
  if (method !== "POST") return show("Check access and preview up to three recent activities.");
  const key = secret.trim().replace(/^ApiKey +/i,"");
  if (/[^!-~]/.test(key)) return show("The saved key contains spaces, line breaks or non-standard characters. Check the copied value.");
  let stage = "contacting Garmin";
  const controller = new AbortController();
  const timer = setTimeout(()=>controller.abort(),20000);
  try {
    const response = await fetch(endpoint,{
      method:"POST", redirect:"manual", signal:controller.signal,
      headers:{Authorization:"ApiKey "+key}
    });
    if (response.status >= 300 && response.status < 400)
      return show("Garmin redirected the request (HTTP "+response.status+"). The key was not forwarded.");
    if (!response.ok) return show("Garmin returned HTTP "+response.status+". Connection unconfirmed.");
    stage = "reading Garmin’s response";
    const body = (await response.text()).trim();
    if (!body) return show("Garmin returned an empty response (HTTP "+response.status+").");
    if (body.startsWith("<")) return show("Garmin returned a web page instead of a token (HTTP "+response.status+").");
    let data;
    try { data = JSON.parse(body); }
    catch {
      // Only accept a bare credential with a compact JWT shape.
      if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(body))
        return show("Garmin returned unrecognized text (HTTP "+response.status+").");
      data = body;
    }
    const token = typeof data==="string" ? data : data?.access_token ?? data?.accessToken;
    if (typeof token!=="string" || !/^[a-zA-Z0-9._~+/-]+=*$/.test(token.trim()))
      return show("Garmin responded but the access token format was unexpected.");
    stage = "requesting recent workouts";
    const list = await fetch("https://personal.connectapi.garmin.com/activitylist-service/activities/search/activities?start=0&limit=3",{
      method:"GET",redirect:"manual",signal:controller.signal,
      headers:{Authorization:"Bearer "+token.trim(),Accept:"application/json"}
    });
    if (!list.ok) return show("Workout request returned HTTP "+list.status+". Access unconfirmed.");
    stage = "reading recent workouts";
    const activities = await list.json().catch(()=>null);
    if (!Array.isArray(activities)) return show("Unexpected workout list format. Access unconfirmed.");
    if (!activities.length) return show("Workout access verified. Garmin returned no activities.");
    if (!activities.every(item=>item?.activityId!=null || item?.activityType?.typeKey))
      return show("Unexpected workout fields. Access unconfirmed.");
    return show("Workout access verified.</p><p>"+activities.slice(0,3).map(summary).join("</p><p>"));
  } catch {
    return show(controller.signal.aborted
      ? "Timed out after 20 seconds while "+stage+"."
      : "Network request failed while "+stage+".");
  } finally {
    clearTimeout(timer);
  }
}

// Only display basic stats. Omit names, routes, notes and heart rate.
function summary(item) {
  const type = item.activityType?.typeKey;
  const label = typeof type==="string" && /^[a-zA-Z_ -]{1,60}$/.test(type)
    ? type.replaceAll("_"," ").replace(/^./,c=>c.toUpperCase()) : "Activity";
  const date = String(item.startTimeLocal ?? "").match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  return [date,label,
    Number.isFinite(item.distance) && item.distance>0 && (item.distance/1000).toFixed(2)+" km",
    Number.isFinite(item.duration) && item.duration>0 && Math.round(item.duration/60)+" min"
  ].filter(Boolean).join(" · ");
}
