(() => {
  const button=document.getElementById("scan");
  const status=document.getElementById("progress");
  const coverage=document.getElementById("coverage");
  const efforts=[];
  const seen=new Set(),years=new Map();
  let start=0,first="",last="",total=0,runs=0,timed=0,best=0;
  function render(){
    coverage.replaceChildren();
    function line(text){
      const p=document.createElement("p");
      p.textContent=text;
      coverage.append(p);
    }
    if(!total) return line("No activities before 2027 found so far.");
    line("History through 2026");
    line(first+" to "+last);
    line(total+" workouts · "+runs+" runs including treadmill");
    line(timed+" runs with distance and elapsed time · "+best+" with best-effort fields");
    for(const [year,y] of [...years].sort(([a],[b])=>b.localeCompare(a))){
      line(year+" · "+y.total+" workouts · "+y.runs+" runs ("+y.indoor+" treadmill)");
    }
  }
  button.addEventListener("click",async()=>{
    button.disabled=true;
    status.textContent="Checking Garmin…";
    try {
      while(start!==null){
        const response=await fetch("/profile/garmin/history?start="+start,{method:"POST",redirect:"error"});
        if(!response.ok) throw Error();
        const {rows=[],next,error}=await response.json();
        const count=seen.size;
        for(const row of rows){
          if(seen.has(row.id)) continue;
          seen.add(row.id);
          if(row.sport) efforts.push(row);
          if(row.date>="2027-01-01") continue;
          if(!first || row.date<first) first=row.date;
          if(row.date>last) last=row.date;
          const year=row.date.slice(0,4);
          if(!years.has(year)) years.set(year,{total:0,runs:0,indoor:0});
          const y=years.get(year);
          total++; y.total++;
          if(row.run){ runs++; y.runs++; }
          if(row.treadmill) y.indoor++;
          if(row.timed) timed++;
          if(row.best) best++;
        }
        render();
        if(error){
          if(Number.isSafeInteger(next)) start=next;
          status.textContent=error+" Scan incomplete. Resume later.";
          return;
        }
        if(next!==null && (seen.size===count || !Number.isSafeInteger(next) || next<=start)){
          status.textContent="Garmin repeated a page. Coverage may be incomplete.";
          return;
        }
        start=next;
        status.textContent="Checked "+seen.size+" activities…";
        if(start!==null) await new Promise(resolve=>setTimeout(resolve,650));
      }
      status.textContent="Reached the end of the available list. No records saved.";
      button.hidden=true;
      const target=document.getElementById("trends");
      if(target && (total || efforts.length)) {
        const today=new Intl.DateTimeFormat("en-CA",{timeZone:"America/Toronto"}).format(new Date());
        const picker=document.createElement("select");
        picker.setAttribute("aria-label","End of comparison period");
        picker.style.cssText="font:inherit;padding:8px;background:#20252d;color:#e0e2e6";
        picker.add(new Option("Through today",today));
        const now=new Date(today);
        for(let i=0;i<12;i++){
          const lastDay=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-i,0));
          const label=lastDay.toLocaleDateString("en-CA",{month:"long",year:"numeric",timeZone:"UTC"});
          picker.add(new Option("Through "+label,lastDay.toISOString().slice(0,10)));
        }
        const draw=()=>{
          target.replaceChildren(picker);
          for(const text of trendLines(efforts,picker.value)){
            const p=document.createElement("p");
            p.textContent=text;
            target.append(p);
          }
        };
        picker.addEventListener("change",draw);
        draw();
      }
    }catch{
      status.textContent="Scan interrupted. Check your connection or sign in again.";
    }finally{
      button.disabled=false;
      button.textContent="Resume check";
    }
  });
})();

// Match by effort and duration only. Performance is the outcome, never a selection criterion.
function trendLines(rows,today) {
  const end=Date.parse(today);
  const date=days=>new Date(end-days*86400000).toISOString().slice(0,10);
  const lines=["Training trends",date(179)+" – "+date(90)+" compared with "+date(89)+" – "+today];
  const median=values=>{
    values.sort((a,b)=>a-b);
    return (values[Math.floor((values.length-1)/2)]+values[Math.floor(values.length/2)])/2;
  };
  function pace(value){
    const s=Math.round(value);
    return Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
  }
  const sports=[
    ["road","Outdoor running","km"],["treadmill","Treadmill","km"],
    ["indoorBike","Indoor cycling","W"],["bike","Outdoor cycling","km/h"],
    ["virtualBike","Virtual cycling","W"],["erg","Concept2 rowing","500 m"],
    ["row","Outdoor rowing","500 m"],["pool","Pool swimming","100 m"],
    ["openWater","Open-water swimming","100 m"]
  ];
  const start=date(179),pivot=date(89);
  for(const [sport,label,unit] of sports){
    const power=unit==="W", ride=sport==="bike";
    const sessions=rows.filter(r=>(r.sport ?? (r.treadmill?"treadmill":"road"))===sport &&
      r.date>=start && r.date<=today);
    if(!sessions.length && sport!=="road" && sport!=="treadmill") continue;
    const pool=sessions.filter(r=>r.effort && Number.isFinite(ride?r.effort.kph:power?r.effort.watts:r.effort.pace));
    if(sessions.length && !pool.length){
      lines.push(label+(ride?" · No qualifying rides with distance and elapsed time.":
        " · No eligible sessions with heart rate and "+(power?"power.":"distance.")));
      continue;
    }
    const earlier=pool.filter(r=>r.date<pivot);
    const recent=pool.filter(r=>r.date>=pivot);
    const choices=[];
    for(const a of earlier) for(const b of recent){
      if(ride){
        const gap=Math.abs(b.effort.km/a.effort.km-1);
        if(gap<=0.100001) choices.push({a,b,score:gap});
        continue;
      }
      const hr=Math.abs(a.effort.hr-b.effort.hr);
      const duration=Math.abs(b.effort.seconds/a.effort.seconds-1);
      if(hr<=3 && duration<=0.200001) choices.push({a,b,score:hr/3+duration/0.2});
    }
    const used=new Set(),pairs=[];
    for(const {a,b} of choices.sort((x,y)=>x.score-y.score)){
      if(used.has(a.date)||used.has(b.date)) continue;
      used.add(a.date); used.add(b.date);
      pairs.push([a.effort,b.effort]);
    }
    if(pairs.length<4){
      lines.push(label+" · "+pairs.length+" of 4 matched pairs needed for a comparison.");
      continue;
    }
    if(ride){
      const speeds=pairs.map(([a,b])=>b.kph-a.kph);
      const typical=i=>median(pairs.map(p=>p[i].km)).toFixed(1)+" km at "+
        median(pairs.map(p=>p[i].kph)).toFixed(1)+" km/h";
      const delta=Number(median(speeds).toFixed(1));
      const change=delta===0?"No median change":Math.abs(delta).toFixed(1)+" km/h "+(delta>0?"faster":"slower");
      lines.push(label+" · "+pairs.length+" pairs","Period medians · "+typical(0)+" → "+typical(1),
        "Median within pairs · "+change+". Faster in "+speeds.filter(d=>d>0).length+" of "+pairs.length+" pairs.");
      continue;
    }
    const deltas=pairs.map(([a,b])=>power?b.watts-a.watts:a.pace-b.pace);
    const change=Math.round(median(deltas));
    const direction=change===0?"No median change":Math.abs(change)+(power?
      " W "+(change>0?"higher":"lower"):" sec/"+unit+" "+(change>0?"faster":"slower"));
    const consistent=deltas.filter(value=>value>=0.5).length;
    const typical=i=>(power?Math.round(median(pairs.map(pair=>pair[i].watts)))+" W":
      pace(median(pairs.map(pair=>pair[i].pace)))+"/"+unit)+" at "+
      Math.round(median(pairs.map(pair=>pair[i].hr)))+" bpm";
    lines.push(label+" · "+pairs.length+" pairs","Period medians · "+typical(0)+" → "+typical(1),
      "Median within pairs · "+direction+". "+(power?"Higher power":"Faster")+" in "+consistent+" of "+pairs.length+" pairs.");
  }
  lines.push("Minimum sessions · Running 20 min, cycling 15 min, rowing and swimming 10 min. Outdoor rides are matched within 10% of distance. Other sessions are matched within 3 bpm and 20% of duration. Pace and outdoor speed include stops.");
  lines.push("Period medians summarize each group separately. The paired change compares each workout with its match first.");
  return lines;
}
