const $=s=>document.getElementById(s);
let loading;
function loadHands(){
 if(window.Hands)return Promise.resolve();
 if(!loading)loading=new Promise((resolve,reject)=>{
  const script=document.createElement('script');
  script.src='./hand/hands.js';script.onload=resolve;script.onerror=()=>{loading=null;reject(Error('手部模型無法載入。'))};
  document.head.append(script)
 });
 return loading
}
const fretRatio=n=>1-2**(-n/12);
// Invert the four marked string/fret intersections. The width can vary along the neck.
const mix=(a,b,f)=>({x:a.x+(b.x-a.x)*f,y:a.y+(b.y-a.y)*f});
const project=(point,a,b)=>{
 const dx=b.x-a.x,dy=b.y-a.y;
 return ((point.x-a.x)*dx+(point.y-a.y)*dy)/(dx*dx+dy*dy)
};
export function validBoard([a,b,c,d]){
 const corners=[a,c,d,b];
 return corners.every((v,i)=>{
  const x=corners[(i+1)%4],y=corners[(i+2)%4];
  return Math.hypot(x.x-v.x,x.y-v.y)>6 &&
   ((x.x-v.x)*(y.y-x.y)-(x.y-v.y)*(y.x-x.x))*
   ((c.x-a.x)*(b.y-a.y)-(c.y-a.y)*(b.x-a.x))>0
 })
}
export function positions(hands,[a,b,c,d],lo,hi,capo,w,h){
 let candidates=[];
 for(const hand of hands){
  const tips=[];
  for(const i of [8,12,16,20]){
   const pt={x:hand[i].x*w,y:hand[i].y*h};
   let u=.5,v=.5;
   for(let j=0;j<6;j++){
    u=project(pt,mix(a,b,v),mix(c,d,v));
    v=project(pt,mix(a,c,u),mix(b,d,u))
   }
   const ratio=fretRatio(lo)+u*(fretRatio(hi)-fretRatio(lo));
   const f=-12*Math.log2(1-ratio)+.42-capo;
   if(f>.25&&f+capo<=Math.min(24.6,hi+.8)&&u>=-.05&&v>=-.19&&v<=1.19)
    tips.push({f,s:v*5,finger:i/4-1})
  }
  if(tips.length>candidates.length)candidates=tips
 }
 return candidates
}
function seekFrame(video,time){
 if(Math.abs(video.currentTime-time)<.01&&video.readyState>=2)return Promise.resolve();
 return new Promise((resolve,reject)=>{
  const timeout=setTimeout(()=>{video.removeEventListener('seeked',done);reject(Error('無法讀取影片畫面，請換用其他影片格式。'))},7000);
  function done(){clearTimeout(timeout);resolve()}
  video.addEventListener('seeked',done,{once:true});video.currentTime=time
 })
}
export function calibrate({video,origin,raw,duration,capo,modal,close,notice,onClose,applyMarks,checkClamp}){
 if(!video.videoWidth||video.readyState<2)return notice('尚未讀到畫面，請先播放影片。');
 modal('原版還原 · 指板定位',`<p id="explain"></p><canvas id="calibrate"></canvas>
 <div class="row"><label>低格（琴枕為 0）<input id="lo" type="number" min="0" max="20" value="0"></label><label>高格（從琴枕算）<input id="hi" type="number" min="3" max="24" value="12"></label></div>
 <p id="status">僅適合固定鏡頭。請讓兩條琴衍涵蓋移調夾，依序點選最粗與最細弦的交點。可先辨識夾位，再分析手指。</p><progress id="progress" hidden></progress><div class="row"><button id="reset">重選位置</button><button id="checkClamp" disabled>辨識夾位</button><button class="primary" id="scan" disabled>分析手指</button></div>`,true);
 const can=$('calibrate'),ctx=can.getContext('2d'),w=can.width=Math.min(960,video.videoWidth),h=can.height=w*video.videoHeight/video.videoWidth;
 const original=video.currentTime,points=[];
 function paint(){
  ctx.drawImage(video,0,0,w,h);
  const targets=['低格的第 6 弦','低格的第 1 弦','高格的第 6 弦','高格的第 1 弦'];
  $('explain').textContent=points.length<4?'第 '+(points.length+1)+' / 4 點　請點選'+targets[points.length]:'確認六條藍線與琴弦對齊，再開始分析。';
  if(points.length===4){
   const [a,b,c,d]=points;
   ctx.strokeStyle='#80ecff';ctx.lineWidth=1.6;
   for(let i=0;i<6;i++){
    const left=mix(a,b,i/5),right=mix(c,d,i/5);
    ctx.beginPath();ctx.moveTo(left.x,left.y);ctx.lineTo(right.x,right.y);ctx.stroke()
   }
  }
  points.forEach((p,i)=>{ctx.fillStyle='#5054ed';ctx.beginPath();ctx.arc(p.x,p.y,10,0,Math.PI*2);ctx.fill();ctx.strokeStyle='white';ctx.lineWidth=2;ctx.stroke();ctx.fillStyle='white';ctx.font='bold 14px Arial';ctx.fillText(i+1,p.x-4,p.y+5)});
  $('checkClamp').disabled=$('scan').disabled=points.length!==4
 }
 paint();
 $('reset').onclick=()=>{points.length=0;paint()};
 can.onclick=e=>{if(points.length===4)return;let r=can.getBoundingClientRect();points.push({x:(e.clientX-r.left)*w/r.width,y:(e.clientY-r.top)*h/r.height});paint()};
 $('checkClamp').onclick=()=>{
  const lo=$('lo').valueAsNumber,hi=$('hi').valueAsNumber;
  if(!Number.isInteger(lo)||!Number.isInteger(hi)||lo<0||hi>24||hi-lo<3||!validBoard(points)){
   $('status').textContent='請重選相隔至少三格的兩條琴衍。';return
  }
  close();checkClamp({lo,hi,points:points.map(p=>({x:p.x/w,y:p.y/h}))})
 };
 $('scan').onclick=async()=>{
  const lo=$('lo').valueAsNumber,hi=$('hi').valueAsNumber;
  if(!Number.isInteger(lo)||!Number.isInteger(hi)||lo<0||hi>24||hi-lo<3||!validBoard(points))return $('status').textContent='請重選位置。兩格需相隔至少三格，兩端皆從粗弦點到細弦。';
  let cancelled=false,hands,found=[],tipsets=[],maxTime=-1;
  onClose(()=>{cancelled=true;video.currentTime=original});
  $('checkClamp').disabled=$('scan').disabled=$('reset').disabled=$('lo').disabled=$('hi').disabled=true;
  $('progress').hidden=false;$('status').textContent='正在載入手部定位模型…';
  try{
   await loadHands();if(cancelled)return;
   hands=new window.Hands({locateFile:f=>new URL('hand/'+f,location.href).href});
   hands.setOptions({maxNumHands:2,modelComplexity:1,minDetectionConfidence:.4,minTrackingConfidence:.45});
   hands.onResults(r=>{found=r.multiHandLandmarks||[]});
   const span=.065;
   for(const {t} of raw){
    if(cancelled)return;
    if(t<maxTime+span)continue;maxTime=t;
    await seekFrame(video,Math.min(t+.035,duration-.02));if(cancelled)return;
    found=[];await hands.send({image:video});if(cancelled)return;
    let tips=positions(found,points,lo,hi,capo,w,h);
    if(tips.length)tipsets.push({t,span,tips});
    ctx.drawImage(video,0,0,w,h);
    for(const hand of found)for(const id of [8,12,16,20]){
     ctx.fillStyle='#45ffe4';ctx.beginPath();ctx.arc(hand[id].x*w,hand[id].y*h,6,0,Math.PI*2);ctx.fill()
    }
    $('progress').value=t/duration;$('status').textContent='正在比對弦位、琴格與指尖位置 · '+Math.round(100*t/duration)+'%'
   }
   close();
   if(tipsets.length)applyMarks(tipsets);else notice('沒有偵測到指板附近的指尖，已保留原譜。')
  }catch(err){
   if(!cancelled){close();notice('畫面分析失敗，請確認瀏覽器支援 WebGL。已保留原譜。');console.warn(err)}
  }finally{hands?.close()}
 }
}
