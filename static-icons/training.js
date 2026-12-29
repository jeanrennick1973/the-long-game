// Match by effort and duration only. Performance is the outcome, never a selection criterion.
export function trendLines(rows,today,awards=[]) {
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
      pairs.push([a.effort,b.effort,b.date]);
    }
    if(pairs.length<4){
      lines.push(label+" · "+pairs.length+" of 4 matched pairs needed for a comparison.");
      continue;
    }
    const changes=pairs.map(([a,b])=>ride?(b.kph-a.kph)/a.kph:
      power?(b.watts-a.watts)/a.watts:(a.pace-b.pace)/a.pace);
    const improved=changes.filter(n=>n>0).length;
    const percent=median(changes)*100;
    const rate=improved/pairs.length;
    const units=percent>=8-1e-9 ? (rate>=0.8?5:0) : percent>=3-1e-9 && rate>=0.75 ? 1 : 0;
    if(units && changes.some((n,i)=>n>0 && pairs[i][2].slice(0,7)===today.slice(0,7))) {
      awards.push({sport,label,units,percent:Number(percent.toFixed(2)),improved,count:pairs.length,
        measure:ride?"speed":power?"power":"pace"});
    }
    if(ride){
      const speeds=pairs.map(([a,b])=>b.kph-a.kph);
      const typical=i=>median(pairs.map(p=>p[i].km)).toFixed(1)+" km at "+
        median(pairs.map(p=>p[i].kph)).toFixed(1)+" km/h";
      const delta=Number(median(speeds).toFixed(1));
      const change=delta===0?"No median change":Math.abs(delta).toFixed(1)+" km/h "+(delta>0?"faster":"slower");
      lines.push(label+" · "+pairs.length+" pairs","Period medians · "+typical(0)+" → "+typical(1),
        "Median within pairs · "+change+". Faster in "+improved+" of "+pairs.length+" pairs.");
      continue;
    }
    const deltas=pairs.map(([a,b])=>power?b.watts-a.watts:a.pace-b.pace);
    const change=Math.round(median(deltas));
    const direction=change===0?"No median change":Math.abs(change)+(power?
      " W "+(change>0?"higher":"lower"):" sec/"+unit+" "+(change>0?"faster":"slower"));
    const consistent=improved;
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
