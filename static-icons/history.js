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
        const {trendLines}=await import("/training.js?v=1");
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

