export const names='C C♯ D D♯ E F F♯ G G♯ A A♯ B'.split(' ');
export const tunings={'標準調弦':[40,45,50,55,59,64],'Drop D':[38,45,50,55,59,64],'半音降調':[39,44,49,54,58,63],'D Standard':[38,43,48,53,57,62],'Drop C':[36,43,48,53,57,62],'DADGAD':[38,45,50,55,57,62],'Open G':[38,43,50,55,59,62],'Open D':[38,45,50,54,57,62]};
export const shapes={C:'x32010',G:'320003',Am:'x02210',F:'133211',D:'xx0232',Em:'022000',E:'022100',A:'x02220',Dm:'xx0231',Bm:'x24432',B:'x24442',D7:'xx0212',A7:'x02020',E7:'020100',G7:'320001',C7:'x32310',Fmaj7:'xx3210',Am7:'x02010',Em7:'020000'};
export const note=m=>names[m%12]+(Math.floor(m/12)-1);
export function practice(){
 const list=[];
 ['C','G','Am','F','C','Am','G','C'].forEach((ch,b)=>{
  const form=shapes[ch],bass=form[0]=='x'?1:0;
  [bass,2,3,4,5,4,3,2].forEach((s,k)=>{
    let f=Number(form[s]);list.push({m:tunings.標準調弦[s]+f,t:b*3+k*.375,v:.85,d:.65,s,f})
  })
 });
 return list
}
// Render the exact notes of the built-in picking drill for synchronized practice.
export function exerciseWav(list){
 const rate=22050,a=new Float32Array(rate*24);
 for(const n of list){
  const start=Math.round(n.t*rate),w=440*2**((n.m-69)/12)*Math.PI*2;
  for(let j=0;j<rate*1.45&&j+start<a.length;j++){
   const t=j/rate, phase=w*t;
   a[start+j]+=.32*Math.min(1,t*350)*Math.exp(-3.6*t)*(Math.sin(phase)+.5*Math.sin(2*phase)*Math.exp(-2*t)+.31*Math.sin(3.001*phase)*Math.exp(-5*t)+.17*Math.sin(5.01*phase)*Math.exp(-10*t));
  }
 }
 let buffer=new ArrayBuffer(a.length*2+44),v=new DataView(buffer);
 for(const [pos,str] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])Array.from(str).forEach((c,i)=>v.setUint8(pos+i,c.charCodeAt(0)));
 for(const [i,x] of [[4,buffer.byteLength-8],[16,16],[24,rate],[28,rate*2],[40,a.length*2]])v.setUint32(i,x,true);
 for(const [i,x] of [[20,1],[22,1],[32,2],[34,16]])v.setUint16(i,x,true);
 a.forEach((x,i)=>v.setInt16(44+i*2,x*32000,true));return {a,buffer}
}
export function estimateBpm(list){
 const attacks=list.filter((n,i)=>i===0||n.t-list[i-1].t>.07);
 let best=-1,bpm=80;
 for(let b=55;b<=175;b++){
  let score=0;
  for(let i=0;i<attacks.length;i++)for(let j=i+1;j<Math.min(attacks.length,i+9);j++){
   let x=(attacks[j].t-attacks[i].t)*b/60;
   if(x>6)break;
   let y=Math.round(2*x);if(!y)continue;
   score+=Math.exp(-((x-y/2)**2)/.005)*(y%2?.76:1)/Math.sqrt(y);
  }
  score*=1-.16*Math.abs(Math.log(b/96));
  if(score>best){best=score;bpm=b}
 }
 return bpm
}
const profiles=[[6.35,2.23,3.48,2.33,4.38,4.09,2.52,5.19,2.39,3.66,2.29,2.88],[6.33,2.68,3.52,5.38,2.6,3.53,2.54,4.75,3.98,2.69,3.34,3.17]];
export function estimateTonality(list){
 const totals=Array(12).fill(0);
 list.forEach(n=>totals[n.m%12]+=(n.v??.65)*Math.min(n.d??.3,1)**.4);
 const count=totals.filter(Boolean).length;
 if(count<3)return {key:'待確認',reliable:false,candidates:[]};
 const rankings=[];
 profiles.forEach((p,i)=>names.forEach((name,r)=>{
  const avg=p.reduce((a,b)=>a+b)/12;
  const x=p.map(v=>v-avg);
  const score=x.reduce((a,v,k)=>a+totals[(r+k)%12]*v,0)/(Math.hypot(...x)*Math.hypot(...totals)||1);
  rankings.push({key:name+(i?' 小調':' 大調'),score})
 }));
 rankings.sort((a,b)=>b.score-a.score);
 return {key:rankings[0].key,reliable:count>=5&&list.length>=8&&rankings[0].score-rankings[1].score>.075,candidates:rankings.slice(0,3).map(x=>x.key)}
}
export function keyOf(list){return estimateTonality(list).key}
const forms={'':[0,4,7],m:[0,3,7],7:[0,4,7,10],m7:[0,3,7,10],maj7:[0,4,7,11],dim:[0,3,6],sus4:[0,5,7],sus2:[0,2,7]};
export const choices=names.flatMap((name,r)=>Object.keys(forms).map(kind=>({name:name+kind,r,kind,pitches:forms[kind].map(i=>(i+r)%12)})));
export function chordOf(notes){
 if(!notes.length)return '—';
 const low=Math.min(...notes.map(n=>n.m))%12, hist=Array(12).fill(0);
 notes.forEach(n=>hist[n.m%12]+=n.v*Math.min(1,n.d+.2));
 if(hist.filter(Boolean).length<3)return '—';
 const sum=hist.reduce((a,b)=>a+b);
 let best=-1,result='—';
 for(const {name,r,pitches,kind} of choices){
  const hits=pitches.reduce((s,i)=>s+hist[i],0);
  if(!hist[r]||hits/sum<.67||pitches.some(i=>!hist[i]))continue;
  let score=hits/sum+(low===r?.105:0)+hist[r]/sum*.12-(pitches.length-3)*.095-(kind.startsWith('sus')?.06:0);
  if(score>best){best=score;result=name}
 }
 return result
}
export function diagram(chord,tuning,capo){
 const form=choices.find(c=>c.name===chord);
 if(!form)return null;
 if(tuning==='標準調弦'){
  let relative=names[(form.r-capo+12)%12]+form.kind;
  if(shapes[relative]&&capo<=12)return [...shapes[relative]].map(x=>x==='x'?-1:+x)
 }
 const opens=tunings[tuning];
 let best=Infinity,res=null;
 for(let pos=1;pos<=12;pos++){
  const possible=opens.map(m=>[-1,...[0,pos,pos+1,pos+2,pos+3].filter(f=>f+capo<=24&&form.pitches.includes((f+m+capo)%12))]);
  function build(a){
    if(a.length===6){
     let start=a.findIndex(f=>f>=0),played=a.slice(start).map((f,i)=>(opens[start+i]+capo+f)%12);
     if(start<0||a.slice(start).includes(-1)||!form.pitches.every(m=>played.includes(m)))return;
     const held=a.filter(f=>f>0),min=Math.min(...held);
     if(held.length>4&&(held.filter(f=>f!==min).length>3||a.slice(start).includes(0)))return;
     const cost=start*1.8+held.length*.7+pos*.8+(played[0]===form.r?0:3);
     if(cost<best){best=cost;res=a}return
    }
    possible[a.length].forEach(f=>build([...a,f]))
  }
  build([]);if(best<pos*.8)break
 }
 return res
}
// A visible finger near both coordinates takes precedence over a convenient position.
// Source times (not quantized grid locations) select the nearest sampled frame.
export function arrange(list,tuning,capo,bpm,origin,marks=[]){
 const opens=tunings[tuning],step=15/bpm,groups=new Map();
 let j=0;
 for(const n of [...list].sort((a,b)=>a.t-b.t)){
  const k=Math.max(0,Math.round((n.t-origin)/step));
  while(j+1<marks.length&&Math.abs(marks[j+1].t-n.t)<Math.abs(marks[j].t-n.t))j++;
  const frame=marks[j];
  const tips=frame&&Math.abs(n.t-frame.t)<=frame.span?frame.tips:[];
  if(!groups.has(k))groups.set(k,[]);
  groups.get(k).push({n:{...n,k},tips})
 }
 let pos=2,out=[];
 for(const group of groups.values()){
  const locked=group.filter(x=>x.n.manual).map(x=>x.n);
  let states=[{notes:locked,cost:0}];
  for(const {n,tips} of group.filter(x=>!x.n.manual).sort((a,b)=>b.n.v-a.n.v).slice(0,8)){
   const next=[];
   for(const st of states){
    next.push({...st,cost:st.cost+15+n.v*10});
    opens.forEach((m,s)=>{
      const f=n.m-m-capo;
      if(f<0||f+capo>24||st.notes.some(x=>x.s===s))return;
      const held=[...st.notes.map(x=>x.f),f].filter(Boolean);
      if(held.length>1&&Math.max(...held)-Math.min(...held)>5)return;
      if(held.length>4&&held.filter(v=>v!==Math.min(...held)).length>3)return;
      let match=null,distance=Infinity;
      for(const tip of tips){
       const df=Math.abs(f-tip.f),ds=Math.abs(s-tip.s);
       if(!f||df>.85||ds>.8||st.notes.some(x=>x.finger===tip.finger))continue;
       const error=df+ds*.8;
       if(error<distance){match=tip;distance=error}
      }
      let cost=f?Math.min(2,Math.abs(pos-f)*.16)+f*.015:.22;
      if(match)cost-=9-distance*2;
      const last=out.slice(-10).reverse().find(x=>x.s===s);
      if(last&&last.t+last.d>n.t+.08&&last.m!==n.m)cost+=1.35;
      next.push({cost:st.cost+cost,notes:[...st.notes,{...n,f,s,seen:!!match,finger:match?.finger}]})
    })
   }
   states=next.sort((a,b)=>a.cost-b.cost).slice(0,48)
  }
  const picked=states[0].notes;out.push(...picked);
  const held=picked.filter(n=>n.f);
  if(held.length)pos=held.reduce((a,n)=>a+n.f,0)/held.length
 }
 return out
}
export function clean(list){
 const prev=new Map();
 return list.filter((n,i)=>{
  const old=prev.get(n.m);
  prev.set(n.m,n);
  const other=list.slice(Math.max(0,i-7),i+8).some(x=>x.m!==n.m&&Math.abs(x.t-n.t)<.045&&x.v>n.v+.06);
  if(other&&old&&old.t+old.d>=n.t-.035&&n.v<old.v*.94)return false;
  if(other&&n.d<.16&&n.v<.42)return false;
  return true
 })
}
