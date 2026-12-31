export const maxBytes=250_000_000;
const sizeProblem='檔案超過 250 MB，請改用較短的片段。';
const pageProblem='網址指向網頁或登入畫面。請貼上能直接讀取影音檔的 HTTPS 網址。';
const playlistProblem='這是串流播放清單。請提供單一影音檔的 HTTPS 直連。';
const mime={mp4:'video/mp4',mov:'video/quicktime',m4v:'video/mp4',webm:'video/webm',m4a:'audio/mp4',wav:'audio/wav',ogg:'audio/ogg',mp3:'audio/mpeg',flac:'audio/flac'};
export function fileLabel(url){
 let name=url.pathname.split('/').pop()||'';
 try{name=decodeURIComponent(name)}catch{}
 return /\.(mp4|mov|m4v|webm|m4a|wav|ogg|mp3|flac)$/i.test(name)?name:'影音直連'
}
function validatePrefix(data){
 const header=new TextDecoder().decode(data).trimStart();
 if(/^#EXTM3U|<MPD\b/i.test(header))throw Error(playlistProblem);
 if(/^(?:<!doctype\s|<html\b|<script\b|<head\b|<\?xml|<body\b|\{")/i.test(header))throw Error(pageProblem)
}
function guessType(data,label){
 const ascii=new TextDecoder().decode(data.subarray(0,16));
 if(ascii.startsWith('RIFF')&&ascii.slice(8,12)==='WAVE')return 'audio/wav';
 if(ascii.startsWith('ID3'))return 'audio/mpeg';
 if(ascii.slice(4,8)==='ftyp')return /M4A|M4B/.test(ascii)?'audio/mp4':'video/mp4';
 if(data[0]===26&&data[1]===69&&data[2]===223&&data[3]===163)return 'video/webm';
 return mime[label.split('.').at(-1).toLowerCase()]||'application/octet-stream'
}
export async function fetchMedia(url,signal,report=()=>{}){
 if(url.protocol!=='https:'||url.username||url.password)throw Error('請使用 HTTPS 影音檔直連。');
 if(/\.(m3u8?|mpd)$/i.test(url.pathname))throw Error(playlistProblem);
 const controller=new AbortController();
 const cancel=()=>controller.abort();
 let timeout,expired=false,reader;
 const resetTimer=()=>{
  clearTimeout(timeout);
  timeout=setTimeout(()=>{expired=true;cancel()},45000)
 };
 signal.throwIfAborted();
 signal.addEventListener('abort',cancel,{once:true});resetTimer();
 try{
  const response=await fetch(url,{credentials:'omit',mode:'cors',cache:'no-store',signal:controller.signal,referrerPolicy:'no-referrer'});
  if([401,403].includes(response.status))throw Error('無法存取此檔案。授權可能已過期，請貼上新的有權限連結。');
  if([404,410].includes(response.status))throw Error('找不到檔案，請確認連結或有效期限。');
  if(!response.ok)throw Error('來源網站無法提供檔案（HTTP '+response.status+'）。');
  const type=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
  if(/mpegurl|dash\+xml/.test(type))throw Error(playlistProblem);
  if(/html|json|xml|^image\//.test(type))throw Error(pageProblem);
  const total=Number(response.headers.get('content-length'))||0;
  if(total>maxBytes)throw Error(sizeProblem);
  if(!response.body)throw Error('沒有讀到影音內容。');
  reader=response.body.getReader();
  const chunks=[],prefix=new Uint8Array(512);
  let bytes=0,last=0;
  while(true){
   const {done,value}=await reader.read();
   signal.throwIfAborted();
   if(done)break;
   if(!value.length)continue;
   resetTimer();
   if(bytes+value.length>maxBytes)throw Error(sizeProblem);
   if(bytes<prefix.length){
    prefix.set(value.subarray(0,prefix.length-bytes),bytes);
    validatePrefix(prefix.subarray(0,Math.min(prefix.length,bytes+value.length)))
   }
   chunks.push(value);bytes+=value.length;
   if(Date.now()-last>100){report(bytes,total);last=Date.now()}
  }
  if(!bytes)throw Error('檔案是空的，請確認來源網址。');
  report(bytes,total);
  const label=fileLabel(url);
  const mediaType=/^(video|audio)\//.test(type)?type:guessType(prefix,label);
  return {file:new Blob(chunks,{type:mediaType}),label}
 }catch(e){
  cancel();reader?.cancel().catch(()=>{});
  signal.throwIfAborted();
  if(expired)throw Error('來源網站超過 45 秒沒有回應，請稍後重試。');
  if(e instanceof TypeError)throw Error('連結無法讀取，可能是網路問題或來源網站未允許跨站讀取（CORS）。請換用可公開讀取的授權直連，或匯入本機檔案。');
  throw e
 }finally{
  clearTimeout(timeout);signal.removeEventListener('abort',cancel)
 }
}
export async function decodeMedia(file,label,signal,report){
 if(file.size>maxBytes)throw Error(sizeProblem);
 let hasVideo=file.type.startsWith('video/')||/\.(mp4|mov|webm|m4v)$/i.test(label);
 let extracted;
 if(hasVideo||!file.type||file.type==='application/octet-stream'||file.type==='audio/mp4'){
  report('正在分離影音軌道…');
  try{
   const {extract}=await import('./extract.js');
   signal.throwIfAborted();
   extracted=await extract(file,signal)
  }catch{signal.throwIfAborted()}
  if(extracted?.silent)throw Error('影片沒有音軌，請使用有聲音的版本。');
  if(extracted?.long)throw Error('影片超過 6 分鐘，請改用較短的演奏片段。');
  if(extracted?.audio)hasVideo=extracted.hasVideo
 }
 signal.throwIfAborted();
 report('正在解碼音訊…');
 const ctx=new OfflineAudioContext(1,1,22050);
 let decoded;
 if(extracted?.audio){
  try{decoded=await ctx.decodeAudioData(extracted.audio)}catch{signal.throwIfAborted()}
 }
 if(!decoded){
  const buffer=await file.arrayBuffer();
  signal.throwIfAborted();
  decoded=await ctx.decodeAudioData(buffer)
 }
 signal.throwIfAborted();
 if(decoded.duration>360.1)throw Error('音軌超過 6 分鐘，請先裁剪要分析的段落。');
 const mono=new Float32Array(decoded.length);
 for(let ch=0;ch<decoded.numberOfChannels;ch++){
  const s=decoded.getChannelData(ch);
  for(let i=0;i<s.length;i++)mono[i]+=s[i]/decoded.numberOfChannels
 }
 return {mono,duration:decoded.duration,hasVideo}
}
