import assert from 'node:assert/strict';
import {practice,estimateBpm,keyOf,arrange,chordOf,tunings,diagram} from './studio/music.js';
import {positions,validBoard} from './studio/vision.js';
const demo=practice();
assert.equal(keyOf(demo),'C 大調');
assert.equal(estimateBpm(demo),80);
assert.deepEqual(Array.from({length:8},(_,i)=>chordOf(demo.slice(i*8,i*8+8))),['C','G','Am','F','C','Am','G','C']);
for(const key of Object.keys(tunings)){
 const notes=arrange(demo,key,0,80,0);
 assert.equal(notes.length,64);
 for(const n of notes)assert.equal(n.m,tunings[key][n.s]+n.f);
}
assert.deepEqual(diagram('D','標準調弦',2),[-1,3,2,0,1,0]);
const board=[{x:0,y:0},{x:0,y:100},{x:500,y:0},{x:500,y:100}];
assert(validBoard(board));
assert(!validBoard([board[0],board[1],board[3],board[2]]));
function frame(f,s,capo=0,t=.08){
 const hand=Array.from({length:21},()=>({x:2,y:-2}));
 hand[12]={x:2*(1-2**(-(f+capo-.42)/12)),y:s/5};
 const tips=positions([hand],board,0,12,capo,500,100);
 assert.equal(tips.length,1);
 assert.ok(Math.abs(tips[0].f-f)<.01&&tips[0].s===s);
 return {t,tips,span:.065}
}
const e={m:64,t:.08,v:.8,d:.5};
const pick=(n,frames,capo=0)=>arrange([n],'標準調弦',capo,80,0,frames)[0];
for (const [s,f] of [[4,5],[3,9]]){
 const n=pick(e,[frame(f,s)]);
 assert.equal(n.f,f);assert.equal(n.s,s);assert.equal(n.finger,2);assert(n.seen);
}
assert.equal(pick(e,[frame(3,4,2)],2).f,3);
assert(!pick(e,[frame(5,3)]).seen);
assert(!pick(e,[frame(5,4,0,.17)]).seen);
assert.equal(pick(e,[frame(5,4,0,.04),frame(9,3,0,.075)]).f,9);
const manual={...e,s:5,f:0,manual:true};
assert.equal(pick(manual,[frame(9,3)]).s,5);
const chord=arrange([e,{...e,m:69}], '標準調弦',0,80,0,[frame(5,4)]);
assert.equal(new Set(chord.map(n=>n.s)).size,2);
assert.equal(chord.filter(n=>n.seen).length,1);
console.log('Music, four-point projection, finger, capo, timing and manual override tests passed');
import {identify,playerLinks} from './studio/youtube.js';
const id='a_0-34b6789';
for(const [url,start] of [
 ['https://www.youtube.com/watch?v='+id+'&list=abc&t=64s',64],
 ['https://m.youtube.com/watch?feature=shared&v='+id+'#t=1m5s',65],
 ['youtu.be/'+id+'?si=skip&t=2h3m4s',7384],
 ['music.youtube.com/watch?v='+id,0],
 ['https://www.youtube.com/shorts/'+id+'?feature=share',0],
 ['https://youtube.com/live/'+id,0],
 ['https://www.youtube-nocookie.com/embed/'+id+'?start=30',30]
]){
 const input=identify(url);
 assert.deepEqual(input,{type:'youtube',id,start});
 assert.equal(playerLinks(input,1.2).embed,'https://www.youtube-nocookie.com/embed/'+id+'?playsinline=1&start='+(start+1))
}
for(const bad of ['javascript:alert(1)','https://www.youtube.com/playlist?list=x','https://youtube.com/watch?v=bad','https://youtu.be/','https://youtube.com/@example','https://user:pass@youtube.com/watch?v='+id]){
 assert.throws(()=>identify(bad))
}
assert.equal(identify('https://youtube.com.example.org/watch?v='+id).type,'direct');
assert.equal(identify('https://example.com/test.mp4').type,'direct');
console.log('YouTube URL, timestamp, host and media-link tests passed');

import {fetchMedia,maxBytes,decodeMedia} from './studio/media.js';
import {exerciseWav} from './studio/music.js';
const direct=new URL('https://media.example/test%20track.wav?sig=private');
const originalFetch=globalThis.fetch;
const signal=new AbortController().signal;
try{
 const {buffer}=exerciseWav(demo);
 let bytes=0;
 globalThis.fetch=async (url,options)=>{
  assert.equal(url.search,'?sig=private');
  assert.equal(options.credentials,'omit');assert.equal(options.referrerPolicy,'no-referrer');
  return new Response(buffer,{headers:{'Content-Type':'application/octet-stream'}})
 };
 const result=await fetchMedia(direct,signal,n=>{bytes=n});
 assert.equal(result.label,'test track.wav');
 assert.equal(result.file.type,'audio/wav');
 assert.equal(bytes,buffer.byteLength);
 for(const [response,message] of [
  [new Response('',{status:403}),/授權/],
  [new Response('',{status:404}),/找不到/],
  [new Response('test',{headers:{'Content-Length':String(maxBytes+1)}}),/250 MB/],
  [new Response(''),/空的/],
  [new Response('<!doctype html><title>login'),/網頁/],
  [new Response('#EXTM3U'),/串流/]
 ]){
  globalThis.fetch=async()=>response;
  await assert.rejects(fetchMedia(direct,signal),message)
 }
 globalThis.fetch=async()=>{throw new TypeError('network error')};
 await assert.rejects(fetchMedia(direct,signal),/CORS/);
 await assert.rejects(fetchMedia(direct,AbortSignal.abort()),{name:'AbortError'});
 await assert.rejects(decodeMedia({size:maxBytes+1},'',signal,()=>{}),/250 MB/);
}finally{globalThis.fetch=originalFetch}
console.log('Direct URL, signed request, progress, response validation and cancellation tests passed');
import {estimateSetup,shapeKey,shapeName} from './studio/capo.js';
for(let i=0;i<=12;i++){
 const input=demo.map(n=>({...n,m:n.m+i}));
 const recommendation=estimateSetup(input,'標準調弦',80,4,0);
 assert.equal(recommendation.selected,i);
 assert.equal(shapeKey(recommendation.key,i),'C 大調');
 assert.equal(shapeName(chordOf(input.slice(0,8)),i),'C');
 assert.equal(estimateSetup(input.slice(0,2),'標準調弦',80,4,0).sparse,true)
}
assert.equal(shapeName('Bm7',2),'Am7');
assert.equal(shapeKey('E 小調',2),'D 小調');
assert.equal(shapeKey('待確認',5),'待確認');
assert.equal(estimateSetup(demo.map(n=>({...n,m:n.m+1})),'半音降調',80,4,0).selected,2);
console.log('Capo, pitch transposition, shape and sparse-input tests passed');

import {estimateTuning,tuningMessage} from './studio/tuning.js';
import {estimateTonality} from './studio/music.js';
const pluck=p=>[...p,...p].map((m,i)=>({m,t:.6*i,v:.85,d:.28}));
for(const [key,pitches] of Object.entries(tunings)){
 const infer=estimateTuning(pluck(pitches),'0');
 assert.equal(infer.selected,key);
 assert.equal(infer.kind,'sweep');
 assert.equal(infer.capoHint,0)
}
const withCap=estimateTuning(pluck(tunings.標準調弦.map(x=>x+2)),'auto');
assert.equal(withCap.selected,'標準調弦');
assert.equal(withCap.capoHint,2);
assert(withCap.ambiguous);
const ambiguous=estimateTuning(practice(),'auto');
assert.equal(ambiguous.kind,'unknown');
assert.equal(ambiguous.selected,'標準調弦');
assert(ambiguous.ambiguous);
assert.match(tuningMessage(ambiguous),/不足/);
const low=estimateTuning(pluck([38,42,47]),'0');
assert.equal(low.kind,'low');
assert(low.ambiguous);
assert.notEqual(low.selected,'標準調弦');
assert.equal(estimateTuning([{m:38,t:0,d:.2,v:.8}],'auto').kind,'unknown');
assert.equal(estimateTonality(practice()).key,'C 大調');
assert.equal(estimateTonality(pluck([60,64,67])).reliable,false);
assert.equal(estimateTonality(pluck([60])).key,'待確認');
console.log('Independent tuning, capo, ambiguous open-pitch, repeat-bass and key confidence tests passed');
