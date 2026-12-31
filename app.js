import icons from './icons.js'
import {names,tunings,choices,practice,exerciseWav,estimateBpm,chordOf,diagram,arrange,note,estimateTonality} from './music.js'
const $=s=>document.getElementById(s),video=$('media'),pop=$('popup');
const icon=k=>`<i><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${icons[k]}</svg></i>`;
document.querySelectorAll('[data-i]').forEach(el=>el.outerHTML=icon(el.dataset.i));
const row=(n,fn)=>Array.from({length:n},(_,i)=>fn(i)).join(''),fmt=t=>[Math.floor(t/60),Math.floor(t%60)].map(v=>String(v).padStart(2,'0')).join(':');
let src,notes=[],raw=[],chords=[],bars=0,steps=16,origin=0,duration=24,bpm=80,meter=4,tuning='標準調弦',capo=0,marks=[],demo=true,hasVideo=false,editing=false,zoom=100,loop=null,page=0,cur=-1,overrides={},peaks=[],timer,cleanup=null,docName='木吉他指彈練習',userKey='',dirty=false;
let inputNotes=[],keyReport,tuningReport=null,autoTune=true;
const step=()=>15/bpm,start=b=>origin+b*steps*step(),root=s=>tunings[tuning][s]+capo;
function notice(message){clearTimeout(timer);$('toast').textContent=message;$('toast').hidden=false;timer=setTimeout(()=>$('toast').hidden=true,4000)}
function modal(title,body,wide=false){
 video.pause();if(cleanup)cleanup();cleanup=null;
 $('popTitle').textContent=title;$('content').innerHTML=body;pop.classList.toggle('wide',wide);
 if(!pop.open)pop.showModal()
}
function close(){if(cleanup)cleanup();cleanup=null;pop.close()}
$('close').onclick=close;pop.oncancel=e=>{e.preventDefault();close()};
function setSource(blob,samples,selectedKey=''){
 sourceFile=blob;
 // Keep concert key independent of the notes playable at a particular capo.
 keyReport=estimateTonality(inputNotes.filter(n=>n.m>=36&&n.m<=88));
 video.pause();if(src)URL.revokeObjectURL(src);
 video.src=src=URL.createObjectURL(blob);video.playbackRate=parseFloat($('speed').value);
 $('cover').hidden=hasVideo;$('vision').hidden=!hasVideo;
 $('duration').textContent=fmt(duration);$('name').textContent=docName;$('badge').textContent=demo?'範例':'初稿';
 const block=Math.max(1,Math.floor(samples.length/1800));peaks=[];
 for(let i=0;i<samples.length;i+=block){
  let p=0;for(let j=i;j<Math.min(i+block,samples.length);j+=3)p=Math.max(Math.abs(samples[j]),p);
  peaks.push(p)
 }
 const peak=Math.max(...peaks)||1;peaks=peaks.map(v=>Math.pow(v/peak,.62));
 dirty=false;userKey=selectedKey;overrides={};marks=[];loop=null;editing=false;page=0;
 refreshReference();rebuild()
}
function rebuild(preserve=false){
 assessment=estimateSetup(raw,tuning,bpm,meter,origin);
 if(autoCapo)capo=visualUsed?capture.capo:(tuningReport?.capoHint??assessment.selected);
 steps=meter*4;
 notes=demo&&tuning==='標準調弦'&&!capo&&bpm===80&&!marks.length?raw.map((n,i)=>({...n,k:i*2})):arrange(preserve?notes:raw,tuning,capo,bpm,origin,marks);
 // Ignore sub-grid encoder padding unless the last partial bar contains notes.
 bars=Math.max(1,Math.ceil((duration-origin-Math.min(.1,step()/2))/(steps*step())),1+Math.floor((notes.at(-1)?.k||0)/steps));
 chords=Array.from({length:bars},(_,b)=>overrides[b]??chordOf(notes.filter(n=>Math.floor(n.k/steps)===b)));
 updateAnalysis();$('tempo').innerHTML=bpm+' <span>BPM</span>';$('meter').textContent=meter+' / 4';
 $('tuning').textContent=tuning+(capo?' · Capo '+capo:'');
 page=0;cur=-1;loop=null;syncButtons();renderChords();paper()
}
function chart(form){
 if(!form)return '<span class="chart" style="font-size:13px;padding-top:26px;color:#737d92">待確認</span>';
 const offset=Math.max(0,Math.max(...form)-4);
 return `<svg class="chart" viewBox="-3 0 94 86" aria-hidden="true">
 ${row(6,i=>`<path d="M${14+i*13} 19v60" stroke="#7b8499" stroke-width="1"/>`)}
 ${row(5,i=>`<path d="M14 ${19+i*15}h65" stroke="${i||offset?'#7b8499':'#3a4157'}" stroke-width="${i||offset?1:3}"/>`)}
 ${offset?`<text x="-2" y="31">${offset+1}</text>`:''}
 ${form.map((f,i)=>f>0?`<circle cx="${14+i*13}" cy="${11.5+(f-offset)*15}" r="5.25" fill="#5355ed"/>`:f===0?`<circle cx="${14+i*13}" cy="8" r="3.4" stroke="#48536b" stroke-width="1.35" fill="none"/>`:`<path d="M${11+i*13} 5l6 6m0-6-6 6" stroke="#48536b" stroke-width="1.5"/>`).join('')}</svg>`
}
function renderChords(){
 $('chords').innerHTML=chords.slice(page,page+4).map((c,i)=>`<button class="chord ${cur===page+i?'selected':''}" data-index="${page+i}" title="第 ${page+i+1} 小節">${c}${shiftFor(capo)&&c!=='—'?'<span class="shapeCaption">'+shapeName(c,shiftFor(capo))+' 指型</span>':''}${chart(diagram(c,tuning,capo))}</button>`).join('');
 $('range').textContent=`${page+1}–${Math.min(page+4,bars)} / ${bars}`;
 $('back').disabled=!page;$('forward').disabled=page+4>=bars
}
$('back').onclick=()=>{page-=4;renderChords()};$('forward').onclick=()=>{page+=4;renderChords()};
$('chords').onclick=e=>{let el=e.target.closest('[data-index]');if(el){let b=+el.dataset.index;editing?editChord(b):seek(start(b))}};
const fingers=['未指定','食指','中指','無名指','小指','拇指'];
function evidence(n){
 if(n.manual)return '手動確認'+(n.finger?' · '+fingers[n.finger]:'');
 if(n.seen)return '畫面推估 · '+fingers[n.finger];
 return demo?'練習範例':'音訊推估 · 待核對'
}
function paper(){
 quickState();
 const visual=notes.filter(n=>n.seen).length,confirmed=notes.filter(n=>n.manual).length;
 $('sourceStats').textContent=demo?'範例譜 · 匯入演奏影片後可定位指板':
   '畫面推估 '+visual+'　音訊推估 '+(notes.length-visual-confirmed)+'　已確認 '+confirmed;
 $('review').disabled=notes.length===0;

 const w=$('paper').clientWidth-72;
 const count=Math.max(1,Math.min(6,Math.floor(w/(236*zoom/100))));
 let html='',dense=notes.some(n=>n.k%2);
 const grouped=Array.from({length:bars},()=>[]);notes.forEach((n,i)=>grouped[Math.floor(n.k/steps)].push({...n,id:i}));
 const per=dense?Math.max(1,Math.floor(count*.72)):count;
 for(let b=0;b<bars;b+=per){
  html+=`<div class="system"><div class="labels">${row(6,i=>`<b style="top:${i*20}%">${i===0&&names[root(5)%12]==='E'?'e':names[root(5-i)%12]}</b>`)}</div>`;
  for(let j=b;j<Math.min(bars,b+per);j++){
   html+=`<div class="bar"><div class="barhead"><span>${j+1}</span><button class="harmony" data-chord="${j}" title="${editing?'修正和弦':'跳至小節'}">${chords[j]}</button></div>
   <div class="staff" id="b${j}" data-bar="${j}">${grouped[j].map(n=>`<button class="fret ${n.manual?'manual':n.seen?'seen':''}" data-note="${n.id}" data-k="${n.k}" title="${note(n.m)} · 第 ${6-n.s} 弦 ${n.f} 格 · ${evidence(n)}" style="left:${(n.k%steps+.85)*100/steps}%;top:${(5-n.s)*20}%">${n.f}</button>`).join('')}</div></div>`
  }
  html+='</div>'
 }
 $('paper').innerHTML=html+'<div class="marker" id="cursor"></div>';
 $('zoom').textContent=zoom+'%';$('less').disabled=zoom<=75;$('more').disabled=zoom>=175;
 cur=-1;lastK=-1;tick()
}
let lastK=-1;
function drawWave(time){
 const c=$('wave'),w=Math.floor(c.clientWidth*2);if(!w||!peaks.length)return;
 if(c.width!==w)c.width=w;let ctx=c.getContext('2d');ctx.clearRect(0,0,w,100);
 const x=time/duration*w;
 for(let i=0;i<w;i+=7){
  const h=4+peaks[Math.floor(i/w*peaks.length)]*88;
  ctx.fillStyle=i<=x?'#5156ee':'#b9c1df';ctx.beginPath();ctx.roundRect(i,(100-h)/2,4,h,2);ctx.fill()
 }
 ctx.fillStyle='#5054ed';ctx.fillRect(x,0,3,100)
}
function tick(){
 let t=video.currentTime;
 if(loop!==null&&!video.paused&&(t>=start(loop+1)-.012||t<start(loop)-.04)){video.currentTime=t=start(loop)}
 const frac=t/duration*100;
 $('clock').textContent=fmt(t)+'  /  '+fmt(duration);$('now').textContent=fmt(t);
 $('timeline').value=frac*10;$('timeline').style.setProperty('--pct',frac+'%');drawWave(t);
 let k=Math.max(0,(t-origin)/step()),b=Math.min(bars-1,Math.floor((k+.0001)/steps));
 if(cur!==b){
  cur=b;page=Math.floor(b/4)*4;renderChords();
  const staff=$('b'+b);staff.appendChild($('cursor'));
  if(!video.paused&&staff.getBoundingClientRect().bottom>innerHeight+10)staff.scrollIntoView({block:'center',behavior:'smooth'})
 }
 $('cursor').style.left=Math.min(99,Math.max(0,(k-b*steps+.85)*100/steps))+'%';
 const nearest=Math.floor(k+.16);
 if(lastK!==nearest){
  document.querySelectorAll('.fret.on').forEach(el=>el.classList.remove('on'));
  document.querySelectorAll('[data-k="'+nearest+'"]').forEach(el=>el.classList.add('on'));lastK=nearest
 }
}
function seek(t){
 video.currentTime=Math.max(0,Math.min(t,duration-.005));if(loop!==null)loop=Math.min(bars-1,Math.max(0,Math.floor((t-origin+.001)/(step()*steps))));
 tick()
}
function toggle(){if(video.paused){if(video.ended)seek(loop===null?0:start(loop));video.play().catch(()=>notice('瀏覽器無法播放此格式，請改用 MP4 或 WAV。'))}else video.pause()}
function syncButtons(){
 $('play').innerHTML=$('screenplay').innerHTML=icon(video.paused?'play':'pause');
 $('repeat').classList.toggle('active',loop!==null);$('edit').classList.toggle('active',editing);
 $('edit').innerHTML=editing?icon('check')+'完成':icon('square-pen')+'編輯';
 $('hint').hidden=!editing&&!marks.length;
 $('hint').textContent=editing?'點數字換弦、改格或刪除。點空白弦線新增音符，點和弦名稱修正和弦。':'綠色表示畫面中的指尖接近該弦與琴格，底線表示手動確認。點「核對指法」可逐音檢查。'
}
let frame;
function animate(){tick();if(!video.paused)frame=requestAnimationFrame(animate)}
video.onplay=()=>{syncButtons();cancelAnimationFrame(frame);animate()};video.onpause=()=>{syncButtons();tick()};
video.onended=()=>{if(loop!==null){seek(start(loop));toggle()}};
video.onloadedmetadata=()=>{video.playbackRate=parseFloat($('speed').value);tick()};
$('play').onclick=$('cover').onclick=video.onclick=$('screenplay').onclick=toggle;
$('speed').onchange=()=>video.playbackRate=parseFloat($('speed').value);
$('timeline').oninput=e=>seek(+e.target.value*duration/1000);
function scrub(e){let box=$('wave').getBoundingClientRect();seek((e.clientX-box.left)/box.width*duration)}
$('wave').onpointerdown=e=>{e.currentTarget.setPointerCapture(e.pointerId);scrub(e)};
$('wave').onpointermove=e=>{if(e.currentTarget.hasPointerCapture(e.pointerId))scrub(e)};
$('prev').onclick=()=>seek(start(Math.max(0,cur-1)));$('next').onclick=()=>seek(start(Math.min(bars-1,cur+1)));
$('repeat').onclick=()=>{loop=loop===null?cur:null;syncButtons();notice(loop===null?'已關閉循環':'循環播放第 '+(loop+1)+' 小節')};
$('sound').onclick=()=>{video.muted=!video.muted;$('sound').innerHTML=icon(video.muted?'volume-x':'volume-2')};
$('full').onclick=()=>document.fullscreenElement?document.exitFullscreen():$('player').requestFullscreen?.().catch(()=>notice('此瀏覽器不支援全螢幕'));
$('less').onclick=()=>{zoom-=25;paper()};$('more').onclick=()=>{zoom+=25;paper()};
$('edit').onclick=()=>{video.pause();editing=!editing;syncButtons()};
document.addEventListener('keydown',e=>{if(!$('workspace').hidden&&!pop.open&&e.code==='Space'&&!e.target.matches('select,input,button')){e.preventDefault();toggle()}});
window.addEventListener('resize',()=>paper());
$('paper').onclick=e=>{
 let target=e.target.closest('button,.staff');if(!target)return;
 if(target.dataset.chord!=null){let b=+target.dataset.chord;return editing?editChord(b):seek(start(b))}
 let id=target.dataset.note;
 if(id!=null){let n=notes[id];seek(n.t);if(editing)editNote(n,+id);else if(!demo)reviewNote(+id);return}
 const r=target.getBoundingClientRect(),b=+target.dataset.bar;
 const k=b*steps+Math.min(steps-1,Math.max(0,Math.round((e.clientX-r.left)/r.width*steps-.85)));
 seek(origin+k*step());if(editing)editNote({k,s:5-Math.round((e.clientY-r.top)/r.height*5),f:0,t:k*step()+origin},-1)
}
const options=(list,sel)=>list.map(c=>`<option ${c===sel?'selected':''}>${c}</option>`).join('');
const apply=(txt='儲存')=>`<p id="problem"></p><button id="save" class="primary">${txt}</button>`;
function editChord(b){
 modal('修正第 '+(b+1)+' 小節和弦',`<label>和弦名稱<select id="newChord">${options(['—',...choices.map(o=>o.name)],chords[b])}</select></label><p>只更新和弦名稱與指法圖，保留六線譜上的音符。</p>${apply()}`);
 $('save').onclick=()=>{overrides[b]=chords[b]=$('newChord').value;dirty=true;close();paper()}
}

function reviewNote(index){
 const n=notes[index];if(!n)return;

 video.pause();seek(n.t);
 const alts=tunings[tuning].map((pitch,s)=>({s,f:n.m-pitch-capo})).filter(a=>a.f>=0&&a.f+capo<=24);
 const at=()=>video.currentTime.toFixed(3)+' 秒';
 const time=n.t.toFixed(3);
 modal('核對指法 · '+note(n.m)+'　'+(index+1)+' / '+notes.length,`
  <p>起音 ${time} 秒　·　${evidence(n)}　·　第 ${6-n.s} 弦 ${n.f} 格</p>
  ${hasVideo?'<canvas id="still"></canvas><div class="row"><button id="earlier">−40 ms</button><span id="stamp"></span><button id="later">＋40 ms</button></div>':'<p>這段音訊沒有演奏畫面。請依你知道的原指法選擇同音弦位。</p>'}
  <label>同音弦位<select id="alternatives">${alts.map(a=>{
   const blocked=notes.some(x=>x!==n&&x.k===n.k&&x.s===a.s);
   return `<option value="${a.s}" ${a.s===n.s?'selected':''} ${blocked?'disabled':''}>第 ${6-a.s} 弦 · ${a.f} 格${blocked?'（已占用）':''}</option>`
  }).join('')}</select></label>
  <label>按弦手指<select id="finger">${options(fingers,fingers[n.finger||0])}</select></label>
  <div class="row"><button id="before">上一音</button><button class="primary" id="confirmNote">確認指法</button><button id="after">下一音</button></div>`,hasVideo);
 if(hasVideo){
  const can=$('still'),context=can.getContext('2d');
  function show(){
   if(video.readyState<2)return;
   can.width=video.videoWidth;can.height=video.videoHeight;context.drawImage(video,0,0);
   $('stamp').textContent=at()
  }
  video.addEventListener('seeked',show);show();
  cleanup=()=>{video.removeEventListener('seeked',show);seek(n.t)};
  $('earlier').onclick=()=>seek(video.currentTime-.04);
  $('later').onclick=()=>seek(video.currentTime+.04)
 }
 const selected=()=>alts.find(a=>a.s===+$('alternatives').value);
 $('alternatives').onchange=()=>{$('finger').selectedIndex=0;$('finger').disabled=!selected().f};
 $('finger').disabled=!n.f;
 $('before').disabled=index===0;$('after').disabled=index===notes.length-1;
 function move(i){close();reviewNote(i)}
 $('before').onclick=()=>move(index-1);$('after').onclick=()=>move(index+1);
 $('confirmNote').onclick=()=>{
  const {s,f}=selected();
  Object.assign(n,{s,f,manual:true,seen:false,finger:f?$('finger').selectedIndex:0});
  dirty=true;close();paper();
  if(index+1<notes.length)reviewNote(index+1);
  else notice('指法已儲存到目前的譜面。')
 }
}
$('review').onclick=()=>{
 const index=notes.findIndex(n=>n.t>=video.currentTime-.025&&!n.manual&&!n.seen);
 const fallback=notes.findIndex(n=>n.t>=video.currentTime-.025);
 reviewNote(index>=0?index:fallback>=0?fallback:0)
};
function editNote(n,id){
 modal(id<0?'新增音符':'編輯音符 · '+note(n.m),`<div class="row"><label>琴弦<select id="string">${row(6,i=>`<option value="${5-i}" ${5-i===n.s?'selected':''}>第 ${i+1} 弦 · ${note(root(5-i))}</option>`)}</select></label><label>格數<input id="fret" type="number" min="0" max="${24-capo}" value="${n.f}"></label></div><p id="pitch"></p>${apply()}${id>=0?'<button id="remove">刪除音符</button>':''}`);
 const update=()=>{$('pitch').textContent='音高 '+note(root(+$('string').value)+Number($('fret').value))+'　·　換弦時會盡量保留原音高。'};
 $('string').onchange=()=>{let f=n.m-root(+$('string').value);if(id>=0&&f>=0&&f<=24-capo)$('fret').value=f;update()};$('fret').oninput=update;update();
 function finish(){dirty=true;close();notes.sort((a,b)=>a.k-b.k);paper()}
 $('save').onclick=()=>{
  const s=+$('string').value,f=$('fret').valueAsNumber;
  if(!Number.isInteger(f)||f<0||f>24-capo)return $('problem').textContent='格數超出範圍。';
  if(notes.some(x=>x!==n&&x.k===n.k&&x.s===s))return $('problem').textContent='這條弦已有同時發聲的音符，請先換弦或刪除。';
  const x={...n,s,f,m:root(s)+f,seen:false,finger:0,v:n.v??1,d:n.d??step(),manual:true};
  if(id<0)notes.push(x);else notes[id]=x;finish()
 };
 if(id>=0)$('remove').onclick=()=>{notes.splice(id,1);finish()}
}
$('rename').onclick=()=>{modal('重新命名','<input id="titleInput" maxlength="90" aria-label="名稱">'+apply());$('titleInput').value=docName;$('save').onclick=()=>{docName=$('titleInput').value.trim()||docName;$('name').textContent=docName;close()}};
import {estimateSetup,capoLabel,shapeName,shapeKey} from './capo.js'
import {estimateTuning,tuningMessage,resolveSetup} from './tuning.js'
let autoCapo=true,assessment;
function configure(importing=false){
 const mode=importing||autoCapo?'auto':String(capo);
 const t=importing||autoTune?'auto':tuning;
 const k=importing?'auto':userKey||'auto';
 return `<div class="arrangementSettings">
  <label>調性（歌曲的大小調）<select id="chosenKey"><option value="auto" ${k==='auto'?'selected':''}>自動判斷</option>${options(names.flatMap(n=>[n+' 大調',n+' 小調']),k)}</select></label>
  <label>調弦（第6弦至第1弦）<select id="tune"><option value="auto" ${t==='auto'?'selected':''}>自動判斷（標準／特殊）</option>${Object.keys(tunings).map(x=>`<option value="${x}" ${t===x?'selected':''}>${x} · ${tunings[x].map(note).join(' ')}</option>`).join('')}</select></label>
  <label>移調夾（Capo）<select id="cap"><option value="auto" ${mode==='auto'?'selected':''}>自動判斷</option>${row(13,i=>`<option value="${i}" ${mode===String(i)?'selected':''}>${capoLabel(i)}</option>`)}</select></label>
  <p class="arrangementHint">三項可獨立設定。影片會比對琴格與移調夾。若方便，可先從粗到細依序彈六條空弦，協助判斷調弦。</p>
  </div>`
}
import {inspectCapo} from './clamp.js'
let capture=null,visualUsed=false,sourceFile=null,scanAttempted=false;
function cameraStatus(){
 $('viewCap').hidden=!hasVideo;
 if(!hasVideo)return;
 $('viewCap').textContent=capture?'查看夾位畫面':'從畫面辨識';
 if(!autoCapo)return;
 if(visualUsed&&capture){
  $('capMode').textContent='影片推估';
  $('capHint').textContent=capture.matches+' / '+capture.count+' 個畫面的橫夾位置相符';
 }else if(capture){
  $('capHint').textContent='畫面與低音不符，先用音訊推估。';
 }else{
  $('capHint').textContent=assessment.sparse&&tuningReport?.capoHint==null?'畫面與音訊線索不足，暫以不夾排譜。':'畫面未能確認夾位，暫依音訊推估。'
 }
}
function inspectEvidence(){
 if(!capture)return $('vision').click();
 const {capo:f,matches,count,preview}=capture;
 modal('影片中的移調夾',`<img class="evidence" alt="青綠線標出疑似移調夾的位置" src="${preview}">
  <p>青綠線標示疑似第 <b>${f}</b> 格的位置，${count} 個畫面中有 ${matches} 個相符。${!autoCapo?'目前沿用手動指定的夾位。':visualUsed?'已用這個夾位比對六弦音高。':'這個夾位與低音音域有衝突，已保留音訊推估。'}</p>
  <p>若標到手指、陰影或錯誤琴格，可重新定位指板，或手動指定夾位。</p>
  <div class="row"><button id="again">重新定位</button><button id="adjust">手動設定</button><button class="primary" id="accept">完成</button></div>`,true);
 $('accept').onclick=close;
 $('again').onclick=()=>{close();$('vision').click()};
 $('adjust').onclick=()=>$('setup').click()
}
$('viewCap').onclick=inspectEvidence;
async function checkClamp(board){
 const controller=new AbortController();
 modal('比對影片夾位','<p id="status">正在讀取影片…</p><progress></progress><button id="cancel">取消</button>');
 cleanup=()=>controller.abort();$('cancel').onclick=close;
 const hit=await inspectCapo(sourceFile,duration,controller.signal,msg=>{if(!controller.signal.aborted)$('status').textContent=msg},board);
 if(controller.signal.aborted)return;
 close();
 if(!hit)return notice('無法確認固定橫夾，保留原設定。請確認兩條琴衍之間拍得到移調夾。');
 if(dirty||!autoCapo){
  if(!autoCapo){capture=hit;cameraStatus()}
  $('setup').click();$('cap').value=String(hit.capo);
  $('problem').textContent='畫面推估在第 '+hit.capo+' 格。套用設定後才會變更譜面。';
  return
 }
 const result=resolveSetup(inputNotes,autoTune?'auto':tuning,'auto',hit);
 if(!result.playable.length)return notice('這個夾位沒有可用音符，保留原譜。');
 capture=hit;visualUsed=result.visualUsed;
 if(!visualUsed){cameraStatus();inspectEvidence();return}
 raw=result.playable;tuning=result.selected;tuningReport=result.report;
 marks=[];rebuild();inspectEvidence()
}
function applyMarks(m){
 marks=m;
 if(autoTune&&!dirty){
  const result=estimateTuning(inputNotes,String(capo),marks);
  if(result.kind==='fingers'){
   tuning=result.selected;tuningReport=result;
   const opens=tunings[tuning];
   raw=inputNotes.filter(n=>n.m>=opens[0]+capo&&n.m<=opens[5]+24);
   rebuild();notice('指尖與音高比對結果為 '+tuning+'，已重排六線譜。');return
  }
 }
 rebuild(true);notice('已比對 '+m.length+' 個畫面，'+notes.filter(n=>n.seen).length+' 個音有指尖位置參考。')
}
function shiftFor(c){
 const opens=tunings[tuning];
 return opens.every((m,s)=>m-opens[0]===tunings.標準調弦[s]-40)?c+opens[0]-40:null
}
function shapeFor(c){
 const shift=shiftFor(c);
 return shift===null?tuning:shapeKey(userKey||keyReport.key,shift)
}
function updateAnalysis(){
 const actual=userKey||keyReport.key;
 $('key').textContent=actual;
 $('tuning').textContent=tuning;
 $('advice').hidden=demo;
 $('capValue').textContent=capoLabel(capo);
 $('capMode').textContent=autoCapo?(assessment.sparse?'夾位待確認':assessment.reliable?'推估夾位':'建議夾位'):'指定夾位';
 $('shapeKey').textContent=shapeFor(capo);
 $('capHint').textContent=!autoCapo?'手動設定':assessment.sparse?'線索不足，暫以不夾排譜':assessment.reliable?'依低音、空弦與和弦按法推估':'有多種可能，請對照影片';
 $('sourceKey').textContent=userKey?'指定調性':actual==='待確認'?'調性待確認':demo?'實際調性':'調性推估';
 $('keyHint').hidden=demo||!!userKey;
 $('keyHint').textContent=keyReport.reliable?'調性為音訊推估。':keyReport.candidates.length?'調性線索不足或有多種可能：'+keyReport.candidates.join('／')+'，請核對。':'音符不足，調性待確認。';
 $('tuningStatus').hidden=demo;
 const category=tuning==='標準調弦'?tuning:'特殊調弦 · '+tuning;
 const basis=!autoTune?'指定':tuningReport?.kind==='unknown'?'待確認，暫用':tuningReport?.kind==='fingers'?'指法推估':'音訊推估';
 $('tuningResult').textContent=basis+' '+category+'　'+tunings[tuning].map(note).join(' ');
 $('tuningBasis').textContent=autoTune&&tuningReport?tuningMessage(tuningReport):'依你選擇的空弦音與夾位排譜，不代表已辨識原演奏。';
 $('tuningToSetup').textContent=autoTune?'比較調弦':'修改設定';
 if(autoTune&&autoCapo&&tuningReport?.capoHint!==null&&tuningReport?.capoHint!==undefined){
  $('capMode').textContent='搭配調弦推估';
  $('capHint').textContent='依音高與調弦推估，請核對夾位。'
 }
 cameraStatus()
}
$('compareCap').onclick=()=>{
 const ids=[...new Set([assessment.selected,capo,...assessment.alternatives.map(x=>x.capo),0])];
 const actual=userKey||keyReport.key;
 const sample=chords.filter(c=>c!=='—').slice(0,4);
 const rows=ids.map(c=>{
  const shift=shiftFor(c);
  const phrase=shift===null||!sample.length?'':sample.map(ch=>shapeName(ch,shift)).join('　');
  const lead=c===assessment.selected?(assessment.sparse?'暫用':assessment.reliable?'推估':'建議'):'';
  return `<button class="capChoice ${c===capo?'active':''}" data-cap="${c}"><span>${capoLabel(c)}　${shapeFor(c)}${phrase?'<small>'+phrase+'</small>':''}</span><span>${c===capo?'使用中':lead}</span></button>`
 }).join('');
 modal('比較移調夾位置',`<p>實際調性為 <b>${actual}</b>。下列選項顯示夾位與對應的彈奏指型，原曲音高保持不變。</p>
 <div class="capList">${rows}</div>
 <p>${assessment.sparse?'音符或和弦線索不足，無法可靠推估。':'依演奏低音、可能的空弦與常用和弦按法，從不夾到第 12 格逐一比較。'}同一個音可以有多種按法，無法單憑聲音確認實際夾位。</p>
 <p>${dirty?'切換夾位會清除手動修正，請先匯出。':''}點選其他夾位會重排 TAB。可在「樂譜設定」指定其他格數或恢復自動判斷。</p>
 <button id="otherCap">樂譜設定</button>`);
 $('otherCap').onclick=()=>$('setup').click();
 document.querySelectorAll('[data-cap]').forEach(el=>el.onclick=()=>{
  const c=Number(el.dataset.cap);
  if(c===capo){close();return}
  if(dirty){$('setup').click();$('cap').value=String(c);return}
  const config=resolveSetup(inputNotes,autoTune?'auto':tuning,String(c));
  if(!config.playable.length)return $('popTitle').textContent='此夾位超出音域，請選其他位置';
  close();marks=[];capo=c;autoCapo=false;visualUsed=false;
  tuningReport=config.report;tuning=config.selected;raw=config.playable;rebuild()
 })
};
$('tuningToSetup').onclick=()=>{
 if(!autoTune||!tuningReport){$('setup').click();return}
 const items=tuningReport.alternatives.map(x=>`<button class="capChoice" data-tuning-choice="${x.tuning}" data-tuning-capo="${x.capo}"><span>${x.tuning}<small>${tunings[x.tuning].map(note).join(' ')}</small></span><span>${capoLabel(x.capo)}</span></button>`).join('');
 modal('比較調弦',`<p>${tuningMessage(tuningReport)}</p><p>相同音高可以有不同的弦位與夾位。以下組合可供核對，弦序從第 6 弦到第 1 弦。</p><div class="capList">${items||'<p>音符不足。請在樂譜設定中手動選擇調弦。</p>'}</div><p>選擇組合後可確認或修改調性、調弦及夾位；套用才會重新排譜。</p><button id="otherTuning">樂譜設定</button>`);
 $('otherTuning').onclick=()=>$('setup').click();
 document.querySelectorAll('[data-tuning-choice]').forEach(el=>el.onclick=()=>{$('setup').click();$('tune').value=el.dataset.tuningChoice;$('cap').value=el.dataset.tuningCapo})
};
$('setup').onclick=()=>{
 modal('樂譜設定',configure()+`<div class="row"><label>速度（BPM）<input id="bpm" type="number" min="30" max="250" value="${bpm}"></label><label>拍號<select id="beats">${options(['2/4','3/4','4/4','5/4','6/4'],meter+'/4')}</select></label></div><p>拍號預設為 4/4。修改速度、拍號、調弦或移調夾會依原音訊重新排譜，覆蓋手動修改。格數從移調夾開始計算。</p>${apply('套用設定')}`);
 $('save').onclick=async()=>{
  const b=$('bpm').valueAsNumber,m=parseInt($('beats').value),mode=$('cap').value,t=$('tune').value,k=$('chosenKey').value;
  if(!Number.isInteger(b)||b<30||b>250)return $('problem').textContent='速度請輸入 30 到 250 的整數。';
  if(hasVideo&&mode==='auto'&&!scanAttempted&&!capture){
   const controller=new AbortController();
   cleanup=()=>controller.abort();
   $('save').disabled=true;
   const hit=await inspectCapo(sourceFile,duration,controller.signal,msg=>{
    if(!controller.signal.aborted)$('problem').textContent=msg
   });
   if(controller.signal.aborted)return;
   $('save').disabled=false;
   if($('cap').value!==mode||$('tune').value!==t||$('chosenKey').value!==k||$('bpm').valueAsNumber!==b||parseInt($('beats').value)!==m){
    $('problem').textContent='設定已變更，請重新套用。';return
   }
   capture=hit;scanAttempted=true
  }
  const result=resolveSetup(inputNotes,t,mode,capture);
  if(!result.playable.length)return $('problem').textContent='這個調弦沒有可排譜的音符，請換用其他調弦。';
  const newAssessment=estimateSetup(result.playable,result.selected,b,m,origin);
  const c=mode==='auto'?(result.visualUsed?capture.capo:(result.report?.capoHint??newAssessment.selected)):Number(mode);
  visualUsed=result.visualUsed;
  userKey=k==='auto'?'':k;autoTune=t==='auto';autoCapo=mode==='auto';tuningReport=result.report;close();
  if(b===bpm&&m===meter&&c===capo&&result.selected===tuning){updateAnalysis();$('tuning').textContent=tuning+(capo?' · Capo '+capo:'');return}
  if(capo!==c||tuning!==result.selected)marks=[];
  bpm=b;meter=m;tuning=result.selected;capo=c;raw=result.playable;overrides={};dirty=false;rebuild();
  if(notes.length<inputNotes.length)notice('有 '+(inputNotes.length-notes.length)+' 個音不在可用指法內或與其他音衝突，已略過。')
 }
}
$('export').onclick=()=>{
 const width=3*steps, lines=[docName,`${$('sourceKey').textContent} ${userKey||keyReport.key}　${$('capMode').textContent} ${capoLabel(capo)}　彈奏指型 ${shapeFor(capo)}`,`${$('key').textContent}   ${bpm} BPM   ${meter}/4   ${tuning} ${tunings[tuning].map(note).join(' ')}   Capo ${capo}`,`調弦來源：${demo?'示範':$('tuningResult').textContent} · ${demo?'':$('tuningBasis').textContent}`,`第一小節 ${origin.toFixed(2)} 秒 · 每三個字元為一個十六分音符 · 格數相對於 Capo`,''];
 for(let b=0;b<bars;b+=2){
  const shift=shiftFor(capo);
  if(shift)lines.push('指型 '+chords.slice(b,b+2).map(c=>shapeName(c,shift).padEnd(width+1)).join(''));
  lines.push('實音 '+chords.slice(b,b+2).map(c=>c.padEnd(width+1)).join(''));
  for(let s=5;s>=0;s--){
   let line=note(root(s)).padEnd(3)+'|';
   for(let j=b;j<Math.min(bars,b+2);j++){
    let a=Array(steps).fill('---');
    notes.filter(n=>n.s===s&&Math.floor(n.k/steps)===j).forEach(n=>a[n.k%steps]=String(n.f).padEnd(3,'-'));line+=a.join('')+'|'
   }
   lines.push(line)
  }
  lines.push('')
 }
 lines.push('逐音指法 · 起音時間（秒）／音高／弦位／格數／判斷依據');
 for(const n of [...notes].sort((a,b)=>a.t-b.t)){
  lines.push([n.t.toFixed(3),note(n.m),'第 '+(6-n.s)+' 弦',n.f+' 格',evidence(n)].join('　'))
 }
 let a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff'+lines.join('\n')],{type:'text/plain;charset=utf-8'}));a.download=docName+'-TAB.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),3000)
}

import {clean} from './music.js'
import {identify,playerLinks} from './youtube.js'
let reference=null;
function refreshReference(){
 $('reference').hidden=!reference;
 $('workspace').hidden=!!reference&&demo;
 if(!reference)return;
 $('refJump').hidden=demo;
 $('refTitle').textContent=demo?'匯入同一段演奏，自動抓譜':'對照影片和你的 TAB';
 $('refHelp').textContent=demo?
  'YouTube 連結可播放影片。要分析調性、和弦與 TAB，請另外匯入你有權使用的影音檔。要自動辨識手勢，請匯入影片。':
  '下方譜面來自匯入的檔案。對照時會從網址的起播時間加上目前譜面秒數，重新載入 YouTube 播放器。';
 $('refFile').innerHTML=icon('upload')+(demo?'匯入影音抓譜':'匯入其他影音')
}
function loadReference(source,offset=0){
 video.pause();
 reference=source;
 const links=playerLinks(source,offset);
 const frame=document.createElement('iframe');
 frame.title='YouTube 對照影片';
 frame.referrerPolicy='strict-origin-when-cross-origin';
 frame.allow='encrypted-media; picture-in-picture; fullscreen';
 frame.allowFullscreen=true;
 frame.src=links.embed;
 $('embedHost').replaceChildren(frame);
 $('watch').href=links.watch;
 refreshReference();
 $('reference').scrollIntoView?.({block:'start'})
}
$('refFile').onclick=()=>openImport();
$('replaceRef').onclick=()=>openImport(true);
$('removeRef').onclick=()=>{
 reference=null;$('embedHost').replaceChildren();$('watch').removeAttribute('href');
 refreshReference();paper()
};
$('refJump').onclick=()=>{if(reference&&!demo)loadReference(reference,video.currentTime)};
import {fetchMedia,decodeMedia} from './media.js'
const quick=$('quickLink');
function quickState(){
 let source;
 try{source=identify(quick.value)}catch{}
 $('quickStart').textContent=source?.type==='youtube'?'開啟影片':'開始抓譜';
 $('quickMessage').textContent=source?.type==='youtube'?
  'YouTube 可播放與對照。自動抓譜請使用同一段演奏的影音檔直連。':
  dirty?'目前有手動修改。按「開始抓譜」並確認後，才會取代這份譜。':
  '貼上授權影音檔直連即自動抓譜 · 最長 6 分鐘、250 MB · YouTube 僅供對照';
 return source
}
function submitQuick(){
 const value=quick.value.trim();
 const source=quickState();
 if(source?.type==='youtube'){
  quick.value='';quickState();loadReference(source);return
 }
 openImport(true,value);
 if(source&&!dirty)$('save').click();
 else if(!source)$('problem').textContent='請貼上有效的 HTTPS 影音檔或 YouTube 網址。'
}
quick.oninput=e=>{
 const source=quickState();
 if(e.inputType==='insertFromPaste'&&source?.type==='direct'&&!dirty)submitQuick()
};
$('quickForm').onsubmit=e=>{e.preventDefault();submitQuick()};
quickState();

$('refDirect').onclick=()=>openImport(true);
function openImport(link=false,prefill='',converted=null){
 const field=link?
  '<label>YouTube 或影音檔網址<input id="link" type="url" inputmode="url" autocomplete="off" placeholder="https://example.com/guitar.mp4" spellcheck="false" aria-describedby="linkInfo"></label><p id="linkInfo"></p>':
  `<label class="drop" id="drop">${icon('cloud-upload')}<strong id="filename">點選或拖曳影音檔到這裡</strong><p>MP4、WebM、MP3、WAV、M4A</p><input hidden type="file" accept="audio/*,video/*,.m4a,.mov" id="file"></label>`;
 modal(link?'網址抓譜設定':'匯入影音',field+`<div id="fileOptions"><p class="autoNote">調性、調弦、Capo 都可獨立選擇自動判斷或手動設定。</p>${configure(true)}<p style="margin-top:12px">請使用自己的演奏或獲授權的影音。建議先試 15–30 秒的單把吉他，最多 6 分鐘、250 MB。${dirty?'匯入後會取代目前的手動修改。':''}</p></div>${apply(link?'開啟網址':'開始抓譜')}<button id="switch" class="plain">${link?'改用本機檔案':'改貼 YouTube 或影音檔網址'}</button>`);
 let file=converted;
 if(link){
  const input=$('link');
  input.oninput=()=>{
   $('problem').textContent='';
   let source;
   try{source=identify(input.value)}catch{}
   const yt=source?.type==='youtube',direct=source?.type==='direct';
   $('fileOptions').hidden=!direct;
   $('save').textContent=yt?'開啟 YouTube 影片':direct?'開始抓譜':'開啟網址';
   $('linkInfo').textContent=yt?
    '透過 YouTube 播放'+(source.start?'，從 '+fmt(source.start)+' 開始':'')+'。自動抓譜需另行匯入同一段影音檔。':
    direct?'會自動分離音軌、依你選擇的設定推估調性、調弦與夾位並產生 TAB。需要允許跨站讀取的 HTTPS 影音檔直連。':
    '支援 YouTube、Shorts 和 youtu.be 網址，供播放與對照。可跨站讀取的影音檔直連可直接分析。'
  };
  input.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();$('save').click()}};
  input.value=prefill;input.oninput();input.focus()
 }
 if(!link){
  const pick=f=>{file=f;if(f)$('filename').textContent=f.name};
  $('file').onchange=e=>pick(e.target.files[0]);
  $('drop').ondragover=e=>e.preventDefault();$('drop').ondrop=e=>{e.preventDefault();pick(e.dataTransfer.files[0])}
 }
 $('switch').onclick=()=>openImport(!link);
 $('save').onclick=async()=>{
  let addr,entered='';
  if(link){
   let source;
   try{source=identify($('link').value)}catch(error){$('problem').textContent=error.message;return}
   if(source.type==='youtube'){
    close();loadReference(source);return
   }
   addr=source.url;entered=$('link').value;
  }else if(!file)return $('problem').textContent='請先選擇影音檔。'
  const t=$('tune').value,c=$('cap').value,k=$('chosenKey').value;
  let stopped=false,worker,controller=new AbortController();
  modal('正在抓譜','<p id="status">讀取並解碼音軌…</p><progress id="progress"></progress><p>運算會在本機完成，可能需要數分鐘。請保持此頁面開啟。</p><button id="cancel">取消</button>');
  cleanup=()=>{stopped=true;controller.abort();worker?.terminate()};$('cancel').onclick=close;
  try{
   let label=file?.name||'影音檔';
   const report=message=>{
    if(stopped)return;
    $('status').textContent=message;
    $('progress').removeAttribute('value')
   };
   if(addr){
    report('正在連線至影音來源…');
    const result=await fetchMedia(addr,controller.signal,(bytes,total)=>{
     if(stopped)return;
     const mb=v=>(v/1e6).toFixed(1)+' MB';
     $('status').textContent='正在讀取影音檔　'+mb(bytes)+(total?' / '+mb(total):'');
     if(total)$('progress').value=Math.min(1,bytes/total)
    });
    file=result.file;label=result.label
   }
   if(stopped)return;
   const decoded=await decodeMedia(file,label,controller.signal,report);
   const mono=decoded.mono;
   if(stopped)return;
   $('status').textContent='載入音符辨識模型…';
   const detected=await new Promise((resolve,reject)=>{
    controller.signal.addEventListener('abort',()=>reject(controller.signal.reason),{once:true});
    worker=new Worker('./detect.js');worker.onerror=()=>reject(Error('模型未能載入，請重新整理後再試。'));
    worker.onmessage=({data:d})=>{
     if(d.error)return reject(Error('音符分析未完成，請嘗試較短的檔案。'));
     if(d.results)return resolve(clean(d.results));
     $('progress').value=d.progress;$('status').textContent='分析音高與起音時間　'+Math.floor(d.progress*100)+'%'
    };
    worker.postMessage(mono)
   });
   if(stopped)return;
   const input=detected.filter(n=>n.m>=30&&n.m<=92&&n.t<decoded.duration);
   const hit=decoded.hasVideo&&c==='auto'?await inspectCapo(file,decoded.duration,controller.signal,report):null;
   if(stopped)return;
   const result=resolveSetup(input,t,c,hit),playable=result.playable;
   if(!playable.length)throw Error('沒有辨識到可用的吉他音符，請確認調弦或換一段較清楚的錄音。');
   inputNotes=input;raw=playable;duration=decoded.duration;origin=raw[0].t;demo=false;tuning=result.selected;autoTune=t==='auto';tuningReport=result.report;autoCapo=c==='auto';capo=autoCapo?0:Number(c);bpm=estimateBpm(raw);meter=4;
   capture=hit;visualUsed=result.visualUsed;hasVideo=decoded.hasVideo;scanAttempted=hasVideo&&c==='auto';
   docName=label.replace(/\.[^.]+$/,'').slice(0,90)||'未命名';
   close();setSource(file,mono,k==='auto'?'':k);
   quick.value='';quickState();$('workspace').scrollIntoView?.({block:'start'});
   notice('已產生 '+notes.length+' 個音的初稿。'+(hasVideo?'點「指板定位」比對指尖與弦位。':'請核對速度與拍號。'))
  }catch(err){
    if(stopped)return;
    const reason=err.name==='EncodingError'?'讀不到音軌，請確認影片有聲音，或改用 MP4（AAC）或 WAV。':err instanceof TypeError?'此瀏覽器無法處理這段影音。請嘗試其他格式或較短的片段。':err.message;
    openImport(link,entered);
    $('tune').value=t;$('cap').value=String(c);$('chosenKey').value=k;
    $('problem').textContent=reason
  }
 }
}
$('upload').onclick=()=>openImport();$('url').onclick=()=>openImport(true);
$('help').onclick=()=>{
 modal('使用指南',`<p><b>匯入演奏</b><br>在首頁「網址抓譜」貼上自己的 HTTPS 影音檔直連，會自動判斷調性、調弦及夾位並抓譜。若要先調整設定，請點「網址設定」。YouTube 連結可供播放和對照。YouTube 播放器無法提供分析用的音軌或影格，請另行匯入自己的影音檔或可跨站讀取的直連，不必事先知道調性、調弦或夾位。三項可以獨立選擇自動判斷或手動設定。單一吉他、固定機位的效果較好。範例為合成的分解和弦練習搭配靜態示意圖。</p><p><b>核對初稿</b><br>調性和速度由音訊推估。調弦是六條空弦音高，與歌曲大小調不同。若未取得充分音高線索，會標記待確認暫用標準調弦。相同音高可有多種調弦或夾位，請以實際空弦核對。系統會比較 0 到 12 格的和弦按法，建議移調夾位置。可點「比較夾位」查看替代指型。預設 4/4 拍，每小節估一個和弦。點調弦按鈕可修正。和弦圖提供常用按法，TAB 顯示推估的實際音符。伴奏、人聲和泛音都可能造成誤判。</p><p><b>用畫面輔助</b><br>匯入影片後，暫停在琴頸清楚的畫面。系統會擷取六個畫面尋找移調夾。若未確認，可點「從畫面辨識」，標出兩條琴衍各自與粗、細弦的交點，再按「辨識夾位」。選「分析手指」可用指尖位置與音高協助推估調弦。以原版還原為優先，模型比對起音時指尖所在的弦和格。點「核對指法」可微調畫面並指定弦位及手指。這項估計無法確認手指是否真的碰到某條弦。</p><p><b>練習與修譜</b><br>點和弦、數字或波形跳轉。循環按鈕可重播一小節。開啟編輯後可改音、換弦或改和弦。播放的是原音訊。匯出為純文字 TAB，離開網頁前請記得儲存。</p><button id="got" class="primary">知道了</button>`);$('got').onclick=close
};
$('vision').onclick=async()=>{
 const {calibrate}=await import('./vision.js');
 calibrate({video,origin,duration,capo,raw:inputNotes,modal,close,notice,onClose:fn=>cleanup=fn,applyMarks,checkClamp})
}
raw=practice();inputNotes=raw;const wav=exerciseWav(raw);
setSource(new Blob([wav.buffer],{type:'audio/wav'}),wav.a);


// A job ID alone grants no access. The server also verifies the session cookie.
async function cloudImport() {
 const id=location.hash.slice(1);
 if(!/^[0-9a-f]{32}$/.test(id))return;
 history.replaceState(null,'',location.pathname);
 const controller=new AbortController();
 modal('準備抓譜','<p>正在讀取雲端 MP4…</p><button id="abortRead">取消</button>');
 cleanup=()=>controller.abort();
 $('abortRead').onclick=close;
 try{
  const res=await fetch('/jobs/'+id+'/file',{signal:controller.signal});
  if(!res.ok||!res.headers.get('Content-Type')?.startsWith('video/mp4'))throw Error();
  const blob=await res.blob();
  if(controller.signal.aborted)return;
  const name=decodeURIComponent(res.headers.get('X-Filename')||'Fretwave.mp4');
  openImport(false,'',new File([blob],name,{type:'video/mp4'}));
  $('save').click()
 }catch{
  if(!controller.signal.aborted){close();notice('無法取得轉檔結果，請回到雲端轉檔頁再試一次。')}
 }
}
cloudImport();
