// Geometry is measured from the nut (0) even when a capo is present.
const ratio=f=>1-2**(-f/12);
const between=(a,b,t)=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});
const length=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
export function fretLine({points:[a,b,c,d],lo,hi},f){
 const u=(ratio(f)-ratio(lo))/(ratio(hi)-ratio(lo));
 return [between(a,c,u),between(b,d,u)]
}
export function gray({data,width,height}){
 const pixels=new Uint8Array(width*height);
 for(let i=0;i<pixels.length;i++)pixels[i]=(data[4*i]*3+data[4*i+1]*6+data[4*i+2])/10;
 return {pixels,width,height}
}
function intensity({width,height,pixels},x,y){
 x=Math.round(x);y=Math.round(y);
 return x<0||y<0||x>=width||y>=height?-1:pixels[y*width+x]
}

// A capo is a broad, connected transverse band with a pair of edges, not a
// single bright fret wire. Require a similar contrast across all six strings.
export function scanBoard(frame,board){
 const hits=[];
 for(let f=board.lo+1;f<=Math.min(12,board.hi);f++){
  const [a,b]=fretLine(board,f-1),[c,d]=fretLine(board,f);
  const gap=length(a,c);
  if(gap<11||length(a,b)<12)continue;
  const n=Math.min(72,Math.round(gap)),rows=[];
  for(let y=0;y<15;y++){
   const p=between(a,b,y/14),q=between(c,d,y/14),row=[];
   for(let i=0;i<=n;i++){
    const pt=between(p,q,i/n);
    row.push(intensity(frame,pt.x,pt.y))
   }
   rows.push(row)
  }
  let best=0,line;
  for(let i=Math.ceil(n*.16);i<n*.8;i++){
   for(let j=i+Math.max(3,Math.ceil(n*.13));j<=Math.min(i+n*.6,n*.94);j++){
    if(i+j<n*.65||i+j>n*1.65)continue;
    let dark=0,light=0,strength=0;
    for(const row of rows){
     const left=row[i-2],right=row[j+1],mid=row[(i+j)>>1];
     if(left<0||right<0||mid<0)continue;
     const contrast=Math.min(Math.abs(left-mid),Math.abs(right-mid));
     if((left-mid)*(right-mid)<=0||contrast<18)continue;
     const spread=Math.max(Math.abs(row[i+1]-mid),Math.abs(row[j-1]-mid));
     if(spread>Math.max(22,contrast*.65))continue;
     if(mid<left)dark++;else light++;
     strength+=Math.min(contrast,80)
    }
    const agree=Math.max(dark,light);
    if(agree<12)continue;
    const score=agree/15+strength/1800+.08*(j-i)/n;
    if(score>best){best=score;line=fretLine(board,f-1+(i+j)/(2*n))}
   }
  }
  if(best>1.13)hits.push({capo:f,score:best,line,board})
 }
 hits.sort((a,b)=>b.score-a.score);
 if(!hits.length||hits.length>1&&hits[0].score-hits[1].score<.085)return null;
 return hits[0]
}

// Locate parallel string / neck edges using a sparse line accumulator.
function neckAxes(frame){
 const {width:w,height:h,pixels:g}=frame,D=Math.ceil(Math.hypot(w,h)),strips=[],edges=[];
 for(let y=1;y<h-1;y+=2)for(let x=1;x<w-1;x+=2){
  const i=y*w+x,gx=g[i+1]-g[i-1],gy=g[i+w]-g[i-w],weight=Math.abs(gx)+Math.abs(gy);
  if(weight<32)continue;
  edges.push({x,y,gx,gy,weight:Math.min(weight,130)})
 }
 if(edges.length<110)return [];
 const hist=new Float32Array(2*D+5);
 for(let angle=-84;angle<=84;angle++){
  const cos=Math.cos(angle*Math.PI/180),sin=Math.sin(angle*Math.PI/180);
  hist.fill(0);
  for(const e of edges){
   if(Math.abs(e.gx*cos+e.gy*sin)>.39*e.weight)continue;
   hist[D+Math.round(e.y*cos-e.x*sin)]+=e.weight
  }
  const peaks=[];
  for(let i=2;i<hist.length-2;i++){
   const s=hist[i-1]+hist[i]+hist[i+1];
   if(s>900&&hist[i]>=hist[i-1]&&hist[i]>hist[i+1])peaks.push({v:i-D,s})
  }
  peaks.sort((a,b)=>b.s-a.s);peaks.length=Math.min(12,peaks.length);
  for(let i=0;i<peaks.length;i++)for(let j=i+1;j<peaks.length;j++){
   const p=peaks[i],q=peaks[j],size=Math.abs(p.v-q.v);
   if(size<16||size>Math.min(190,D*.3))continue;
   const centre=(p.v+q.v)/2;
   const inner=peaks.filter(k=>Math.abs(k.v-centre)<size*.43);
   const strength=Math.sqrt(p.s*q.s)*(1+.11*Math.min(6,inner.length));
   strips.push({centre,size,angle,cos,sin,strength})
  }
 }
 const keep=[];
 for(const a of strips.sort((a,b)=>b.strength-a.strength)){
  if(keep.some(b=>Math.abs(a.angle-b.angle)<2&&Math.abs(a.centre-b.centre)<5&&Math.abs(a.size-b.size)<9))continue;
  keep.push(a);if(keep.length===30)break
 }
 return keep
}

// Look for a nut and a sequence of narrow metal frets with progressively
// decreasing spacing. Checking both directions handles mirrored recordings.
export function locateBoard(frame){
 const {width:w,height:h}=frame;
 let best=null;
 for(const {cos,sin,centre,size} of neckAxes(frame)){
  const point=(t,v)=>({x:t*cos-v*sin,y:t*sin+v*cos});
  const first=Math.floor(Math.min(0,h*sin)),last=Math.ceil(w*cos+Math.max(0,h*sin));
  const values=new Float32Array(last-first+1);
  for(let t=first;t<=last;t++){
   let total=0;
   for(let i=-5;i<=5;i++){
    const p=point(t,centre+i*size*.075);
    const value=intensity(frame,p.x,p.y);
    if(value<0){total=0;break}
    total+=value
   }
   values[t-first]=total/11
  }
  const peaks=[];
  for(let i=5;i<values.length-5;i++){
   const v=values[i];
   if(v<82||v<values[i-1]||v<=values[i+1])continue;
   const prominence=v-Math.max(Math.min(values[i-3],values[i-5]),Math.min(values[i+3],values[i+5]));
   if(prominence>=24)peaks.push({i,prominence})
  }
  if(peaks.length<7||peaks.length>100)continue;
  const strengthAt=new Float32Array(values.length);
  for(const p of peaks)strengthAt[p.i]=Math.min(1,p.prominence/80);
  for(const nut of peaks)for(const far of peaks){
   const span=far.i-nut.i;
   if(Math.abs(span)<Math.max(90,size*2.4))continue;
   for(const num of [6,8,10,12]){
    const scale=span/ratio(num),spacing=Math.abs(scale)*ratio(1);
    if(spacing<Math.max(14,size*.38)||spacing>size*1.65)continue;
    const tolerance=Math.max(2,Math.min(4,Math.round(spacing*.085)));
    let count=0,score=0,high=0,early=0;
    for(let f=1;f<=14;f++){
     const index=Math.round(nut.i+scale*ratio(f));
     let value=0;
     for(let delta=-tolerance;delta<=tolerance;delta++)
      value=Math.max(value,(strengthAt[index+delta]||0)*(1-.09*Math.abs(delta)));
     if(value){count++;score+=value;high=f;if(f<=4)early++}
    }
    if(count<6||early<2||count<.67*high)continue;
    let previous=0;
    for(let k=1;k<=3;k++){
     const expected=Math.round(nut.i+scale*ratio(-k));
     for(let i=-tolerance;i<=tolerance;i++)if(strengthAt[expected+i]){previous++;break}
    }
    const rank=count+score*.55+.4*strengthAt[nut.i]-previous*1.5;
    if(best&&rank<=best.rank)continue;
    const pair=f=>[-.43,.43].map(r=>point(nut.i+first+scale*ratio(f),centre+r*size));
    best={points:[...pair(0),...pair(high)],lo:0,hi:high,rank}
   }
  }
 }
 return best
}

export function aggregate(hits,count){
 const valid=hits.filter(Boolean);
 const grouped=new Map();
 for(const hit of valid){
  const group=grouped.get(hit.capo)||[];
  group.push(hit);grouped.set(hit.capo,group)
 }
 const [top,next]=[...grouped.values()].sort((a,b)=>b.length-a.length);
 if(!top||top.length<Math.max(3,Math.ceil(count*.5))||next?.length>=top.length-1)return null;
 return {...top.sort((a,b)=>b.score-a.score)[0],matches:top.length,count}
}

function waitFor(video,event,signal,action){
 return new Promise((resolve,reject)=>{
  const finish=error=>{
   clearTimeout(timer);video.removeEventListener(event,done);
   video.removeEventListener('error',fail);signal.removeEventListener('abort',fail);
   if(error)reject(Error('讀取影片畫面失敗'));else resolve()
  };
  const done=()=>finish(false),fail=()=>finish(true);
  const timer=setTimeout(fail,3500);
  signal.addEventListener('abort',fail,{once:true});
  video.addEventListener(event,done,{once:true});video.addEventListener('error',fail,{once:true});
  action()
 })
}
export async function inspectCapo(file,duration,signal,progress,calibration=null){
 if(!window.HTMLVideoElement||!window.CanvasRenderingContext2D||signal.aborted)return null;
 const video=document.createElement('video'),url=URL.createObjectURL(file);
 const canvas=document.createElement('canvas'),hits=[];
 try{
  video.muted=true;video.playsInline=true;video.preload='auto';
  await waitFor(video,'loadeddata',signal,()=>{video.src=url});
  const scale=Math.min(1,800/Math.max(video.videoWidth,video.videoHeight));
  const w=canvas.width=Math.round(video.videoWidth*scale),h=canvas.height=Math.round(video.videoHeight*scale);
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  if(!ctx||!w||!h)return null;
  const board=calibration&&{...calibration,points:calibration.points.map(p=>({x:p.x*w,y:p.y*h}))};
  const times=Array.from({length:6},(_,i)=>duration*(i+.35)/6);
  for(const t of times){
   signal.throwIfAborted();
   progress('正在比對指板與移調夾　'+(hits.length+1)+' / '+times.length);
   await waitFor(video,'seeked',signal,()=>{video.currentTime=t});
   ctx.drawImage(video,0,0,w,h);
   const frame=gray(ctx.getImageData(0,0,w,h)),neck=board||locateBoard(frame);
   const result=neck&&scanBoard(frame,neck);
   if(result){
    const [a,b]=result.line;
    const stretch=(p,q)=>between(p,q,-.36);
    const u=stretch(a,b),v=stretch(b,a);
    ctx.lineWidth=3;ctx.strokeStyle='#33f4ca';ctx.shadowColor='#081933';ctx.shadowBlur=3;
    ctx.beginPath();ctx.moveTo(u.x,u.y);ctx.lineTo(v.x,v.y);ctx.stroke();
    ctx.shadowBlur=0;
    result.preview=canvas.toDataURL('image/jpeg',.84)
   }
   hits.push(result?{...result,t,width:w,height:h,calibrated:!!board}:null)
  }
  return aggregate(hits,times.length)
 }catch{return null}
 finally{video.removeAttribute('src');video.load();URL.revokeObjectURL(url)}
}
