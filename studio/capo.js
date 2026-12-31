import {tunings,shapes,choices,names,chordOf,keyOf} from './music.js'

// The capo transposes sounding pitches, not the names printed on shape diagrams.
export function shapeName(chord,capo){
 const form=choices.find(c=>c.name===chord);
 return form?names[(form.r-capo+12)%12]+form.kind:'—'
}
export function shapeKey(key,capo){
 const [tonic,quality]=key.split(' '),root=names.indexOf(tonic);
 return root<0?'待確認':names[(root-capo+12)%12]+' '+quality
}
export const capoLabel=c=>c===0?'不夾':'第 '+c+' 格';
const weight=n=>Math.max(.05,n.v??.65)*Math.sqrt(Math.min(n.d??.3,1)+.08);

// Score full-pitch voicings, including bass octaves, against the actual notes.
// Scores rank arrangements only. They cannot establish the physical presence of a capo.
export function estimateSetup(raw,tuning,bpm,beats,origin){
 const opens=tunings[tuning],chunks=new Map(),hist=new Map();
 const key=keyOf(raw);
 let total=0;
 for(const n of raw){
  const k=Math.max(0,Math.floor((n.t-origin)*bpm/(60*beats)+.025));
  if(!chunks.has(k))chunks.set(k,[]);
  chunks.get(k).push(n);
  const w=weight(n);
  total+=w;
  hist.set(n.m,(hist.get(n.m)||0)+w)
 }
 const bars=[];
 for(const group of chunks.values()){
  const chord=chordOf(group);
  if(chord==='—')continue;
  const energy=group.reduce((s,n)=>s+weight(n),0);
  bars.push({chord,group,energy})
 }
 const fullTuning=opens.every((m,s)=>m-opens[0]===tunings.標準調弦[s]-40);
 const detune=opens[0]-40;
 const ranking=[];
 for(let c=0;c<=12;c++){
  const roots=opens.map(m=>m+c);
  let missed=0,open=0,low=0,openStrings=0;
  for(const [m,w] of hist){
   if(m<roots[0])missed+=w;
   if(roots.includes(m)){open+=w;openStrings++}
   if(roots.some(r=>m>=r&&m-r<=4))low+=w
  }
  let coverage=0,fit=0,grounded=0;
  if(fullTuning)for(const {group,chord,energy} of bars){
   coverage+=energy;
   const shape=shapes[shapeName(chord,c+detune)];
   if(!shape)continue;
   const pitches=[...shape].map((f,s)=>f==='x'?-1:roots[s]+Number(f)).filter(m=>m>=0);
   let matched=0;
   for(const n of group)if(pitches.includes(n.m))matched+=weight(n);
   const bass=group.some(n=>n.m===pitches[0]);
   const isOpen=shape.includes('0');
   fit+=matched*(isOpen?1:.65)+(bass?.18:0)*energy;
   if(matched>=.7*energy&&bass&&isOpen)grounded++
  }
  const fraction=x=>x/(total||1);
  const relevant=coverage?Math.min(1,coverage/(total*.65)):0;
  const score=2.4*relevant*fit/(coverage||1)+1.6*fraction(open)+.55*fraction(low)
            -9*fraction(missed)-.023*c+(c===0?.19:0);
  ranking.push({capo:c,score,grounded,openStrings,missed:fraction(missed)})
 }
 ranking.sort((a,b)=>b.score-a.score);
 const best=ranking[0],margin=best.score-ranking[1].score;
 const sparse=raw.length<6||hist.size<4||(!best.grounded&&best.openStrings<3);
 const reliable=!sparse&&best.missed<.035&&margin>.32&&best.grounded>=2;
 const selected=sparse||best.missed>.06?0:best.capo;
 const alternatives=ranking.filter(item=>item.capo!==selected&&item.missed<.04).slice(0,2);
 return {key,selected,reliable,sparse,alternatives,ranking}
}
