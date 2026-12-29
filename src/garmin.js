const endpoint = "https://personal.connectapi.garmin.com/personalapitoken-service/personal-api/personal-api-key/token";

export async function checkGarmin(method, secret, page) {
  const show = message => page(`<section class="card"><h2>Garmin Connect</h2>
    <p>${message}</p><p>No workouts are imported by this check.</p>
    <form method="post" action="/profile/garmin">
      <button type="submit">Preview recent workouts with details</button>
    </form></section>`);
  if (!secret?.trim()) return show("Add GARMIN_API_KEY as a Worker secret first.");
  if (method !== "POST") return show("Check access and preview up to three recent activities.");
  return fetchGarmin(secret,show);
}

export function dailyGarmin(secret,date) {
  return fetchGarmin(secret,()=>null,date);
}

async function fetchGarmin(secret,show,date,history) {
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
    if (history) return await history(token.trim(),controller.signal);
    const query = date ? "start=0&limit=30&startDate="+date+"&endDate="+date : "start=0&limit=3";
    stage = "requesting recent workouts";
    const list = await fetch("https://personal.connectapi.garmin.com/activitylist-service/activities/search/activities?"+query,{
      method:"GET",redirect:"manual",signal:controller.signal,
      headers:{Authorization:"Bearer "+token.trim(),Accept:"application/json"}
    });
    if (!list.ok) return show("Workout request returned HTTP "+list.status+". Access unconfirmed.");
    stage = "reading recent workouts";
    const activities = await list.json().catch(()=>null);
    if (!Array.isArray(activities)) return show("Unexpected workout list format. Access unconfirmed.");
    if (date) {
      const selected = new Map();
      for (const item of activities) {
        if (!/^\d+$/.test(String(item?.activityId)) || !String(item.startTimeLocal).startsWith(date) ||
            !/^[a-zA-Z_ -]{1,60}$/.test(item.activityType?.typeKey ?? "") ||
            !(Number.isFinite(item.duration) && item.duration>0)) continue;
        selected.set(String(item.activityId),item);
      }
      return Promise.all([...selected.values()].map(item=>preview(item,token.trim(),controller.signal,true)));
    }
    if (!activities.length) return show("Workout access verified. Garmin returned no activities.");
    if (!activities.every(item=>item?.activityId!=null || item?.activityType?.typeKey))
      return show("Unexpected workout fields. Access unconfirmed.");
    const previews = await Promise.all(activities.slice(0,3).map(item =>
      preview(item,token.trim(),controller.signal)));
    return show("Workout access verified.</p>"+previews.join("")+"<p>Read-only preview");
  } catch {
    return show(controller.signal.aborted
      ? "Timed out after 20 seconds while "+stage+"."
      : "Network request failed while "+stage+".");
  } finally {
    clearTimeout(timer);
  }
}

// Omit names, routes, notes and identifiers.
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

async function preview(item,token,signal,collect=false) {
  const id = String(item.activityId);
  let detail = {};
  let status = "Summary only";
  if (/^\d+$/.test(id)) {
    try {
      const response = await fetch("https://personal.connectapi.garmin.com/activity-service/activity/"+id,{
        method:"GET",redirect:"manual",signal,
        headers:{Authorization:"Bearer "+token,Accept:"application/json"}
      });
      if (response.ok) {
        const value = await response.json();
        if (value && typeof value==="object" && !Array.isArray(value) &&
            (value.activityId==null || String(value.activityId)===id)) {
          detail = value;
          status = "";
        }
      } else status += " · HTTP "+response.status;
    } catch { /* The list is still usable when details time out. */ }
  }
  const stats = {...item,...detail,...detail.summaryDTO};
  if (collect) {
    // Retain performance data only. No route, timestamps of GPS samples or free text.
    const keys = "distance duration movingDuration elapsedDuration averageSpeed maxSpeed averageHR maxHR averageHeartRate maxHeartRate avgPower averagePower maxPower normPower normalizedPower elevationGain elevationLoss totalAscent totalDescent averageRunningCadenceInStepsPerMinute averageRunCadence averageBikingCadenceInRevPerMinute averageBikeCadence aerobicTrainingEffect trainingEffect anaerobicTrainingEffect activityTrainingLoad trainingLoad vO2MaxValue vo2MaxValue vo2Max avgGroundContactTime avgVerticalOscillation avgVerticalRatio steps calories totalDistance totalDuration totalTimerTime".split(" ");
    const numeric = obj=>Object.fromEntries(keys.filter(k=>Number.isFinite(obj[k])).map(k=>[k,obj[k]]));
    const data = numeric(stats);
    for (const key of ["lapDTOs","laps","splits","splitSummaries"]) {
      if (Array.isArray(stats[key])) data[key]=stats[key].filter(Boolean).map(part=>({
        ...numeric({...part,...part.summaryDTO}),
        splitType:/^[A-Z_ ]{1,60}$/.test(part.splitType ?? "") ? part.splitType : undefined
      }));
    }
    return {id,type:item.activityType.typeKey, label:[item.activityType.typeKey.replaceAll("_"," ").replace(/^./,c=>c.toUpperCase()),
        Number.isFinite(item.distance) && item.distance>0 && (Math.round(item.distance)/1000)+" km",
        Math.floor(item.duration/60)+" min "+Math.floor(item.duration%60)+" sec"
      ].filter(Boolean).join(" · "),
      time:String(item.startTimeLocal).match(/[ T](\d\d:\d\d)/)?.[1] ?? "",data, detailed:!status};
  }
  const rows = metrics(stats,item.activityType?.typeKey);
  const groups = [
    ["Laps",stats.lapDTOs],["Laps",stats.laps],["Splits",stats.splits]
  ];
  const group = groups.find(([,values])=>Array.isArray(values) && values.length);
  let splits = "";
  if (group) {
    const [name,values] = group;
    const parts = values.map((part,i)=>{
      if (!part || typeof part!=="object") return "";
      const kind = (name==="Laps" ? "Lap " : "Split ")+(i+1);
      const fields = metrics({...part,...part.summaryDTO},item.activityType?.typeKey,true);
      return fields.length ? "<p>"+kind+" · "+fields.join(" · ")+"</p>" : "";
    }).join("");
    splits = "<details><summary>"+name+" ("+values.length+")</summary>"+
      (parts || "<p>No recognized split metrics.</p>")+"</details>";
  }
  splits += breakdown(stats.splitSummaries,item.activityType?.typeKey);
  if (!splits) splits = "<p>No lap or split data in this response.</p>";
  return "<details><summary>"+summary(item)+"</summary>"+
    (status ? "<p>"+status+"</p>" : "")+
    (rows.length ? "<p>"+rows.join("<br>")+"</p>" : "<p>No additional metrics available.</p>")+
    splits+"</details>";
}

// Garmin may summarize the same seconds by workout phase and by movement.
const phases = new Map([
  ["INTERVAL_WARMUP","Warm-up"], ["INTERVAL_ACTIVE","Active effort"],
  ["INTERVAL_RECOVERY","Recovery"], ["INTERVAL_REST","Rest"],
  ["INTERVAL_COOLDOWN","Cooldown"]
]);
const movement = new Map([
  ["RWD_RUN","Running"], ["RWD_WALK","Walking"], ["RWD_IDLE","Idle"]
]);

function breakdown(parts,type) {
  if (!Array.isArray(parts)) return "";
  const sections = [
    ["Workout phases",phases,[]], ["Run/walk breakdown",movement,[]],
    ["Other summaries",new Map(),[]]
  ];
  for (const part of parts) {
    if (!part || typeof part!=="object") continue;
    const key = String(part.splitType ?? "").toUpperCase().replaceAll(" ","_");
    const [,labels,rows] = sections.find(([,map])=>map.has(key)) ?? sections[2];
    const fields = metrics({...part,...part.summaryDTO},type,true);
    if (!fields.length) continue;
    const label = labels.get(key) ?? (/^[A-Z_]{1,60}$/.test(key)
      ? key[0]+key.slice(1).toLowerCase().replaceAll("_"," ") : "Segment");
    rows.push({order:[...labels.keys()].indexOf(key),html:
      "<p><strong>"+label+"</strong><br>"+fields.join(" · ")+"</p>"});
  }
  const groups = sections.filter(([, ,rows])=>rows.length);
  if (!groups.length) return "";
  const note = groups.length>1 ? "<p>These totals overlap. Each section describes the same workout.</p>" : "";
  return "<details><summary>Workout breakdown</summary>"+note+
    groups.map(([title,,rows])=>"<h3>"+title+"</h3>"+
      rows.sort((a,b)=>a.order-b.order).map(row=>row.html).join("")).join("")+"</details>";
}

function clock(seconds) {
  const total = Math.round(seconds);
  return Math.floor(total/60)+":"+String(total%60).padStart(2,"0");
}

function metrics(s,type,split=false) {
  const rows=[];
  const add=(label,value,unit="")=>{
    if (Number.isFinite(value)) rows.push(label+" "+Number(value.toFixed(2))+unit);
  };
  const distance=s.distance ?? s.totalDistance;
  const duration=s.duration ?? s.totalDuration ?? s.totalTimerTime;
  if (split) add("Distance",distance," m");
  if (Number.isFinite(duration) && duration>0) {
    rows.push("Time (min:sec) "+clock(duration));
    if (Number.isFinite(distance) && distance>0 && /run|walk|hik/i.test(type))
      rows.push("Pace "+clock(duration*1000/distance)+"/km");
  }
  add("Avg HR",s.averageHR ?? s.averageHeartRate," bpm");
  add("Max HR",s.maxHR ?? s.maxHeartRate," bpm");
  add("Avg power",s.avgPower ?? s.averagePower," W");
  if (split) return rows;
  add("Ascent",s.elevationGain ?? s.totalAscent," m");
  add("Descent",s.elevationLoss ?? s.totalDescent," m");
  add("Avg run cadence",s.averageRunningCadenceInStepsPerMinute ?? s.averageRunCadence," spm");
  add("Avg cycling cadence",s.averageBikingCadenceInRevPerMinute ?? s.averageBikeCadence," rpm");
  add("Max power",s.maxPower," W");
  add("Normalized power",s.normPower ?? s.normalizedPower," W");
  add("Aerobic effect",s.aerobicTrainingEffect ?? s.trainingEffect);
  add("Anaerobic effect",s.anaerobicTrainingEffect);
  add("Training load",s.activityTrainingLoad ?? s.trainingLoad);
  add("VO₂ max estimate",s.vO2MaxValue ?? s.vo2MaxValue ?? s.vo2Max);
  add("Ground contact",s.avgGroundContactTime," ms");
  add("Vertical oscillation",s.avgVerticalOscillation," cm");
  add("Vertical ratio",s.avgVerticalRatio,"%");
  add("Steps",s.steps);
  add("Energy",s.calories," kcal");
  return rows;
}

// Separate from daily imports. No database binding, profile or journal access.
export async function historyCheck(request,secret,page) {
  if (request.method==="GET") return page(`
    <section class="activity-panel">
      <h2>Garmin history &amp; training trends</h2>
      <p>Compare your last 90 days with the previous 90. Nothing is saved or awarded.</p>
      <button id="scan" type="button">Check history and trends</button>
      <p id="progress" role="status"></p>
      <div id="trends"></div>
      <div id="coverage"></div>
    </section>
    <script src="/history.js?v=5" defer></script>`);
  const json=data=>Response.json(data,{headers:{"Cache-Control":"no-store"}});
  const offset=Number(new URL(request.url).searchParams.get("start"));
  if (!Number.isSafeInteger(offset) || offset<0 || offset>1000000) return json({error:"Invalid position."});
  if (!secret?.trim()) return json({error:"Garmin key unavailable."});
  return readHistory(secret,offset,json);
}

function readHistory(secret,offset,json,range="") {
  return fetchGarmin(secret,error=>json({error}),null,async(token,signal)=>{
    const rows=[];
    let next=offset;
    for(let i=0;i<5;i++){
      const response=await fetch("https://personal.connectapi.garmin.com/activitylist-service/activities/search/activities?start="+next+"&limit=100"+range,{
        headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal,redirect:"manual"
      });
      if (!response.ok) return json({rows,next,error:"Garmin returned HTTP "+response.status+"."});
      const items=await response.json();
      if (!Array.isArray(items)) return json({rows,next,error:"Unexpected activity list."});
      if (!items.length) return json({rows,next:null});
      for (const item of items) {
        const date=String(item?.startTimeLocal ?? "").slice(0,10);
        const id=String(item?.activityId);
        if (!/^\d+$/.test(id) || !/^\d{4}-\d{2}-\d{2}$/.test(date))
          return json({rows,next,error:"Missing activity ID or date."});
        const type=String(item.activityType?.typeKey ?? "").toLowerCase();
        const treadmill=type.includes("treadmill");
        const run=treadmill || /(^|_)running($|_)/.test(type);
        const sport=trendSports.get(type);
        const effort=trainingEffort(item,sport);
        rows.push({id,date,run,treadmill,sport,effort,
          timed:run && Number.isFinite(item.elapsedDuration) && item.elapsedDuration>0 &&
            Number.isFinite(item.distance) && item.distance>0,
          best:run && Object.keys(item).some(k=>/^best(?:Time|Effort)/i.test(k) && Number.isFinite(item[k]) && item[k]>0)});
      }
      next+=items.length;
    }
    return json({rows,next});
  });
}

// Separate environments and measuring methods. A workout summary cannot
// establish a fastest segment, a strength rep record or a technical skill.
const trendSports=new Map([
  ["running","road"],["street_running","road"],["treadmill_running","treadmill"],
  ["cycling","bike"],["road_biking","bike"],["indoor_cycling","indoorBike"],
  ["virtual_ride","virtualBike"],["indoor_rowing","erg"],["rowing","row"],
  ["lap_swimming","pool"],["pool_swimming","pool"],["open_water_swimming","openWater"]
]);

function trainingEffort(item,sport) {
  const hr=item.averageHR ?? item.averageHeartRate;
  const seconds=item.elapsedDuration;
  const minimum=["road","treadmill"].includes(sport)?1200:
    ["bike","indoorBike","virtualBike"].includes(sport)?900:600;
  if (!sport || !Number.isFinite(seconds) || seconds<minimum) return;
  if (sport==="bike") {
    if (!Number.isFinite(item.distance) || item.distance<=0) return;
    return {km:item.distance/1000,kph:item.distance*3.6/seconds};
  }
  if (!Number.isFinite(hr) || hr<=0 || (item.duration>0 && item.duration<seconds*0.95)) return;
  if (["indoorBike","virtualBike"].includes(sport)) {
    const watts=item.avgPower ?? item.averagePower ?? item.averageWatts;
    if (Number.isFinite(watts) && watts>0) return {hr,seconds,watts};
    return;
  }
  if (!Number.isFinite(item.distance) || item.distance<=0) return;
  const metres=["erg","row"].includes(sport)?500:["pool","openWater"].includes(sport)?100:1000;
  return {hr,seconds,pace:seconds*metres/item.distance};
}

// Only complete scans can trigger awards. A failed page leaves the month retryable.
export async function trainingHistory(secret,start,end) {
  const range="&startDate="+start+"&endDate="+end;
  const seen=new Set(), efforts=[];
  let offset=0;
  for(let batch=0;batch<5;batch++){
    const page=await readHistory(secret,offset,value=>value,range);
    if(page.error) throw Error("Incomplete Garmin assessment");
    for(const row of page.rows){
      if(seen.has(row.id)) throw Error("Unstable Garmin pagination");
      seen.add(row.id);
      if(row.effort && row.date>=start && row.date<=end) efforts.push(row);
    }
    if(page.next===null) return efforts;
    offset=page.next;
  }
  throw Error("Garmin scan exceeded assessment limit");
}
