import {locateBoard,scanBoard,aggregate} from './studio/clamp.js'
import assert from 'node:assert/strict'

export function simulated(capo,angle,mirrored=false,white=false){
 const width=720,height=360,pixels=new Uint8Array(width*height);
 const cos=Math.cos(angle),sin=Math.sin(angle);
 const wires=Array.from({length:14},(_,i)=>1000*(1-2**(-i/12)));
 const pos=capo?wires[capo]-(wires[capo]-wires[capo-1])*.32:-100;
 for(let y=0;y<height;y++)for(let x=0;x<width;x++){
  const u=(mirrored?width-x:x)-360,v=y-180;
  const l=u*cos+v*sin+285,d=-u*sin+v*cos;
  let value=32;
  if(l>=-12&&l<565&&Math.abs(d)<=34){
   value=78;
   if(Math.abs(d)>=32)value=178;
   if(wires.some((f,i)=>Math.abs(l-f)<(i?1.45:3.25)))value=183;
   if(Math.abs(d)<=26&&Math.abs(d/10-Math.round(d/10-.5)-.5)<.1)value=210;
  }
  if(Math.abs(l-pos)<7&&Math.abs(d)<46)value=white?229:15;
  pixels[y*width+x]=value+Math.sin(8*x+y)*4
 }
 return {pixels,width,height}
}
for(const [capo,angle,mirror,light] of [[0,0],[1,0],[2,.14],[4,0,true],[5,-.24,false,true],[7,.1,true],[10,-.07]]){
 const frame=simulated(capo,angle,mirror,light);
 const board=locateBoard(frame),detected=board&&scanBoard(frame,board);
 if(capo)assert.equal(detected?.capo,capo);else assert(!detected)
}
// Manual calibration can use any two identified wires bracketing the clamp.
const calibrated={lo:1,hi:9,points:[1,9].flatMap(f=>[155,205].map(y=>({x:75+1000*(1-2**(-f/12)),y})))};
assert.equal(scanBoard(simulated(3,0),calibrated)?.capo,3);
assert(!scanBoard(simulated(0,0),calibrated));
assert(!aggregate([null,{capo:3},{capo:2},null,{capo:3},{capo:2}],6))
assert.equal(aggregate([{capo:2},{capo:2},{capo:2},null,null,null],6).capo,2)
import {resolveSetup,estimateTuning} from './studio/tuning.js'
import {tunings,practice,arrange,diagram,choices} from './studio/music.js'
assert.deepEqual(tunings['Drop C'],[36,43,48,53,57,62]);
const arpeggio=[0,2,4,1,5,3,0,2,4,1,5,3,1,5,2,0];
for(const [name,opens] of Object.entries(tunings)){
 const notes=arpeggio.map((s,i)=>({m:opens[s]+3,t:.28*i,d:.24,v:.85}));
 const config=resolveSetup(notes,'auto','auto',{capo:3});
 assert.equal(config.visualUsed,true);
 assert.equal(config.selected,name);
 const tab=arrange(notes,config.selected,3,100,0);
 assert.equal(tab.length,notes.length);
 assert(tab.every(x=>x.m===opens[x.s]+x.f+3));
 const chord=diagram('D',name,3);
 if(chord)assert(chord.every((f,s)=>f<0||choices.find(x=>x.name==='D').pitches.includes((opens[s]+3+f)%12)));
}
// Identical sounding notes are disambiguated by a visible fret number.
const sameAudio=arpeggio.map((s,i)=>({m:tunings.標準調弦[s],t:i,d:.6,v:.8}));
assert.equal(resolveSetup(sameAudio,'auto','auto',{capo:1}).selected,'半音降調');
assert.equal(resolveSetup(sameAudio,'auto','auto',{capo:2}).selected,'D Standard');
assert.equal(resolveSetup(sameAudio,'標準調弦','auto',{capo:2}).visualUsed,false);
const drop=arpeggio.map((s,i)=>({m:tunings['Drop D'][s],t:i,d:.6,v:.8}));
assert(!resolveSetup(drop,'auto','auto',{capo:6}).visualUsed);
assert(!resolveSetup(drop,'auto','0',{capo:4}).visualUsed);
assert.equal(resolveSetup(practice(),'auto','auto').report.kind,'voicing');
const tips=arpeggio.map((s,i)=>({t:i,span:.06,tips:[{s,f:3+i%4}]}));
const fingerNotes=tips.map(({t,tips:[{s,f}]})=>({t,d:.5,v:.8,m:tunings.DADGAD[s]+f+2}));
const report=estimateTuning(fingerNotes,2,tips);
assert.equal(report.kind,'fingers');assert.equal(report.selected,'DADGAD');
console.log('Visual estimates, eight tunings, finger positions and conflicting evidence passed')
