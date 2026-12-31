import {BasicPitch, outputToNotesPoly,noteFramesToTime} from '@spotify/basic-pitch';
import * as tf from '@tensorflow/tfjs';
self.onmessage=async ({data})=>{
  try{
    await tf.setBackend('cpu');
    const bp=new BasicPitch(new URL('model/model.json',location.href).href);
    await bp.model;
    const results=[];
    const rate=22050, block=rate*20;
    for(let start=0;start<data.length;start+=block){
      const offset=Math.max(0,start-rate), frames=[], onsets=[];
      tf.engine().startScope();
      await bp.evaluateModel(data.subarray(offset,start+block+rate),
        (f,o)=>{frames.push(...f);onsets.push(...o)},
        p=>postMessage({progress:Math.min(.99,(start+p*block)/data.length)}));
      tf.engine().endScope();
      if(frames.length<8) continue;
      for(const n of noteFramesToTime(outputToNotesPoly(frames,onsets,.53,.32,7,false,null,null,false))){
        const time=n.startTimeSeconds+offset/rate;
        if(time>=start/rate && time<(start+block)/rate && n.pitchMidi>=32 && n.pitchMidi<=88)
          results.push({t:time,d:n.durationSeconds,m:n.pitchMidi,v:n.amplitude});
      }
    }
    postMessage({results:results.sort((a,b)=>a.t-b.t)});
  }catch(e){postMessage({error:e.message})}
}
