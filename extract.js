// Mediabunny 1.66.8, MPL 2.0. Retain the original video for finger tracking.
import {Input,BlobSource,MP4,QTFF,WEBM,MATROSKA,Conversion,Output,BufferTarget,Mp4OutputFormat,WebMOutputFormat,Mp3OutputFormat} from 'mediabunny';

export async function extract(file,signal){
 const input=new Input({source:new BlobSource(file),formats:[MP4,QTFF,WEBM,MATROSKA]});
 let job;
 const stop=()=>job?.cancel().catch(()=>{});
 try{
  if(!await input.canRead())return null;
  const audio=await input.getPrimaryAudioTrack();
  if(!audio)return {silent:true};
  if(await input.getDurationFromMetadata()>360.1)return {long:true};
  const hasVideo=!!await input.getPrimaryVideoTrack();
  const codec=await audio.getCodec();
  const format=codec==='mp3'?new Mp3OutputFormat():
    ['opus','vorbis'].includes(codec)?new WebMOutputFormat():new Mp4OutputFormat();
  const target=new BufferTarget();
  const output=new Output({format,target});
  job=await Conversion.init({input,output,tracks:'primary',video:{discard:true},copy:{mode:'forced',shiftTolerance:.05},showWarnings:false,tags:{}});
  if(!job.isValid)return null;
  signal.throwIfAborted();
  signal.addEventListener('abort',stop,{once:true});
  await job.execute();
  return {audio:target.buffer,hasVideo}
 }finally{
  signal.removeEventListener('abort',stop);
  input.dispose()
 }
}
