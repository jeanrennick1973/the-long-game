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
          if(row.effort) efforts.push(row);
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
        for(const text of trendLines(efforts,today)){
          const p=document.createElement("p");
          p.textContent=text;
          target.append(p);
        }
      }
    }catch{
      status.textContent="Scan interrupted. Check your connection or sign in again.";
    }finally{
      button.disabled=false;
      button.textContent="Resume check";
    }
  });
})();

// Match by effort and duration only. Pace is the outcome, never a selection criterion.
function trendLines(rows,today) {
  const end=Date.parse(today);
  const date=days=>new Date(end-days*86400000).toISOString().slice(0,10);
  const lines=["Running trends",date(179)+" – "+date(90)+" compared with "+date(89)+" – "+today];
  const median=values=>{
    values.sort((a,b)=>a-b);
    return (values[Math.floor((values.length-1)/2)]+values[Math.floor(values.length/2)])/2;
  };
  function pace(value){
    const s=Math.round(value);
    return Math.floor(s/60)+":"+String(s%60).padStart(2,"0");
  }
  for(const indoor of [false,true]){
    const label=indoor?"Treadmill":"Outdoor";
    const pool=rows.filter(r=>r.treadmill===indoor && r.date>=date(179) && r.date<=today);
    const earlier=pool.filter(r=>r.date<date(89));
    const recent=pool.filter(r=>r.date>=date(89));
    const choices=[];
    for(const a of earlier) for(const b of recent){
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
    const change=Math.round(median(pairs.map(([a,b])=>a.pace-b.pace)));
    const direction=change===0?"No median change":Math.abs(change)+" sec/km "+(change>0?"faster":"slower");
    const consistent=pairs.filter(([a,b])=>Math.round(a.pace)>Math.round(b.pace)).length;
    const typical=i=>pace(median(pairs.map(pair=>pair[i].pace)))+"/km at "+
      Math.round(median(pairs.map(pair=>pair[i].hr)))+" bpm";
    lines.push(label+" · "+pairs.length+" pairs",typical(0)+" → "+typical(1),
      direction+" (median paired change). Faster in "+consistent+" of "+pairs.length+" pairs.");
  }
  lines.push("Runs of at least 20 minutes, matched within 3 bpm and 20% of duration. Each day is used once per surface. Pace includes stops. Hills, weather and intervals can affect the comparison.");
  return lines;
}
