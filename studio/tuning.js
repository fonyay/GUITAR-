import {tunings,note,estimateBpm} from './music.js';
import {estimateSetup} from './capo.js';

// Pitch evidence can suggest a playable setup but cannot prove which strings were open.
// A deliberately recorded six-string open sweep is much more informative than a song.
export function estimateTuning(raw,capoMode='auto',frames=[]){
 const candidates=[];
 const caps=capoMode==='auto'?Array.from({length:13},(_,i)=>i):[Number(capoMode)];
 const eligible=raw.filter(n=>n.v>=.35&&n.d>=.11).sort((a,b)=>a.t-b.t);
 const hist=new Map();
 // A fretted attack gives independent evidence of the open pitch on that
 // specific string. Only use tips close to a single string and a single fret.
 const contacts=[];
 let frameIndex=0;
 for(const n of eligible){
  while(frameIndex+1<frames.length&&Math.abs(frames[frameIndex+1].t-n.t)<Math.abs(frames[frameIndex].t-n.t))frameIndex++;
  const frame=frames[frameIndex];
  if(!frame||Math.abs(n.t-frame.t)>frame.span)continue;
  const pairs=frame.tips.filter(x=>x.s>=-.32&&x.s<=5.32&&Math.abs(x.s-Math.round(x.s))<.32&&x.f>.6&&Math.abs(x.f-Math.round(x.f))<.42)
    .map(x=>({s:Math.round(x.s),root:n.m-Math.round(x.f)}));
  if(pairs.length)contacts.push(pairs)
 }

 for(const n of eligible){
   const item=hist.get(n.m)||{count:0,weight:0,last:-Infinity};
   if(n.t-item.last>.16){item.count++;item.last=n.t}
   item.weight+=n.v*Math.min(n.d,1);
   hist.set(n.m,item)
 }
 // Avoid treating a transient subharmonic from a single attack as low-string evidence.
 const lows=[...hist.entries()].filter(([,x])=>x.count>=2).map(([m])=>m);
 const low=lows.length?Math.min(...lows):null;
 const singles=[];
 for(const n of eligible){
   const last=singles.at(-1);
   if(last&&n.t-last.t<.075){last.multi=true;continue}
   singles.push({m:n.m,t:n.t,multi:false})
 }
 const sweeps=new Map();
 for(let i=0;i+6<=singles.length;i++){
   const a=singles.slice(i,i+6);
   if(a.some((n,k)=>n.multi||(k&&n.t-a[k-1].t>2.5)))continue;
   const pitches=a.map(n=>n.m);
   if(new Set(pitches).size!==6)continue;
   if(pitches[0]>pitches.at(-1))pitches.reverse();
   if(!pitches.every((m,k)=>!k||m>pitches[k-1]))continue;
   const k=pitches.join(',');sweeps.set(k,(sweeps.get(k)||0)+1)
 }
 for(const [tuning,opens] of Object.entries(tunings)){
   for(const c of caps){
     const pitches=opens.map(m=>m+c);
     const sweepCount=sweeps.get(pitches.join(','))||0;
     let openWeight=0,missWeight=0,total=0,openCount=0;
     for(const [m,{weight}] of hist){
       total+=weight;
       if(pitches.includes(m)){openWeight+=weight;openCount++}
       if(m<pitches[0]||m>opens[5]+24)missWeight+=weight
     }
     const miss=missWeight/(total||1);
     // Open-pitch occurrences are weak evidence; a fret can sound exactly the same.
     const matched=new Set();
     let seen=0;
     for(const group of contacts){
      const tip=group.find(x=>pitches[x.s]===x.root);
      if(tip){seen++;matched.add(tip.s)}
     }
     const repeated=pitches.filter(m=>hist.get(m)?.count>=2).length;
     const coverage=openWeight/(total||1);
     const rank=sweepCount*20+coverage*1.8+openCount*.1+repeated*.13-miss*12+
       (contacts.length>=5?2.8*seen/contacts.length:0);
     candidates.push({tuning,capo:c,sweepCount,openCount,miss,rank,pitches,seen,strings:matched.size,repeated,coverage})
   }
 }
 candidates.sort((a,b)=>b.rank-a.rank||a.capo-b.capo||Number(b.tuning==='標準調弦')-Number(a.tuning==='標準調弦'));
 const best=candidates[0];
 const sweepCandidates=candidates.filter(x=>x.sweepCount&&x.sweepCount===best.sweepCount&&x.miss<.05&&(!low||low>=x.pitches[0]));
 if(sweepCandidates.length){
   sweepCandidates.sort((a,b)=>Number(b.tuning==='標準調弦')-Number(a.tuning==='標準調弦')||a.capo-b.capo||b.rank-a.rank);
   const pick=sweepCandidates[0];
   const distinct=[...new Set(sweepCandidates.map(x=>x.tuning))];
   return {selected:pick.tuning,capoHint:pick.capo,kind:'sweep',ambiguous:distinct.length>1,alternatives:sweepCandidates.slice(0,4),low}
 }
 const distinctPool=pool=>pool.filter((x,i)=>pool.findIndex(y=>y.tuning===x.tuning)===i).slice(0,4);
 const supported=candidates.filter(x=>x.miss<.055&&(!low||x.pitches[0]<=low));
 const fingerMatches=supported.filter(x=>x.seen>=5&&x.strings>=2&&x.seen>=contacts.length*.5)
  .sort((a,b)=>b.seen-a.seen||b.rank-a.rank);
 if(fingerMatches.length){
  const pick=fingerMatches[0];
  const second=supported.find(x=>x.pitches.join()!=pick.pitches.join()&&x.seen>pick.seen-2);
  if(!second)return {selected:pick.tuning,capoHint:pick.capo,kind:'fingers',matches:pick.seen,ambiguous:false,alternatives:distinctPool([pick,...supported]),low}
 }
 // Repeated open-pitch clusters can also appear in non-scalar picking.
 const consistent=supported.filter(x=>x.repeated>=4&&x.coverage>.62&&x.miss<.01&&x.pitches[0]===low);
 if(eligible.length>=10&&consistent.length){
  const pick=consistent[0];
  const rival=supported.find(x=>x.pitches.join()!=pick.pitches.join());
  if(!rival||pick.rank-rival.rank>.14){
   const same=consistent.filter(x=>x.pitches.join()===pick.pitches.join());
   return {selected:pick.tuning,capoHint:pick.capo,kind:'pattern',matches:pick.repeated,
    ambiguous:same.length>1,alternatives:distinctPool([pick,...supported]),low}
  }
 }
 // A repeated bass below E2 (or below the selected capo's lowest standard note)
 // supports a lower tuning, but cannot identify the complete six-string setup.
 const standardMin=tunings.標準調弦[0]+(capoMode==='auto'?0:Number(capoMode));
 const viable=candidates.filter(x=>low!==null&&x.pitches[0]<=low&&x.miss<.08);
 if(low!==null&&low<standardMin&&viable.length){
   // A low-note match narrows the possibilities; do not claim tuning certainty.
   const reduced=viable.filter(x=>x.pitches[0]===low);
   const pool=reduced.length?reduced:viable;
   const pick=pool[0];
   return {selected:pick.tuning,capoHint:pick.capo,kind:'low',ambiguous:true,alternatives:pool.filter((x,i)=>pool.findIndex(y=>y.tuning===x.tuning)===i).slice(0,4),low}
 }
 const fallback=candidates.find(x=>x.tuning==='標準調弦'&&x.capo===(capoMode==='auto'?0:Number(capoMode)));
 return {selected:'標準調弦',capoHint:null,kind:'unknown',ambiguous:true,alternatives:distinctPool([fallback,...supported]),low}
}
export function tuningMessage(report){
 if(report.kind==='voicing')return '有 '+report.matches+' 個小節的低音與開放和弦按法相符。相同音高仍可能來自不同調弦。';
 if(report.kind==='fingers')return report.matches+' 個起音與指尖的弦位和格數相符，已依畫面與音高重排。';
 if(report.kind==='pattern')return '有 '+report.matches+' 條弦的候選空弦音重複出現，已比對低音音域。'+(report.ambiguous?'有等效調弦和夾位，請核對。':'仍可能是按弦音，請核對。');
 if(report.kind==='sweep')return report.ambiguous?'有成組音高線索，但調弦與 Capo 有等效組合，請核對。':'成組音高符合六條空弦；這仍是推估，請核對影片或空弦。';
 if(report.kind==='low')return '偵測到重複低音 '+note(report.low)+'，低於目前標準調弦範圍。暫用可排譜的特殊調弦，仍有其他可能。';
 return '音訊不足以確認空弦音高；暫用標準調弦，特殊調弦也可能成立。';
}

// Explicit settings win. A visually detected clamp must leave the measured
// bass in range. If it conflicts, keep its preview but use the audio estimate.
export function resolveSetup(list,t,c,visual=null){
 const choose=mode=>{
  const report=t==='auto'?estimateTuning(list,mode):null;
  // Full-octave chord evidence is useful even without an open-string sweep.
  if(report?.kind==='unknown'&&list.length>=12){
   const bpm=estimateBpm(list);
   const base=estimateSetup(list,'標準調弦',bpm,4,list[0].t);
   const entry=mode==='auto'?base.ranking[0]:base.ranking.find(x=>x.capo===Number(mode));
   if(entry.grounded>=3&&entry.missed<.025&&entry.score>2.85&&
      (mode!=='auto'||base.reliable)){
    report.kind='voicing';report.capoHint=entry.capo;report.matches=entry.grounded;
    report.alternatives[0]={tuning:'標準調弦',capo:entry.capo}
   }
  }
  const selected=report?.selected||t;
  const opens=tunings[selected],min=opens[0]+(mode==='auto'?0:Number(mode));
  const playable=list.filter(n=>n.m>=min&&n.m<=opens[5]+24);
  return {report,selected,playable,visualUsed:false}
 };
 if(c!=='auto'||!visual)return choose(c);
 const fixed=choose(String(visual.capo));
 const min=tunings[fixed.selected][0]+visual.capo;
 const strong=list.filter(n=>n.v>=.35&&n.d>=.11);
 const excluded=strong.filter(n=>n.m<min);
 if(!fixed.playable.length||excluded.length>Math.max(1,strong.length*.045)||
    excluded.some((n,i)=>excluded.some((m,j)=>i!==j&&m.m===n.m&&Math.abs(m.t-n.t)>.16)))return choose('auto');
 return {...fixed,visualUsed:true}
}
