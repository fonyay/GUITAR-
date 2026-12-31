// Use only a validated video ID and start time. Never forward share tokens or page URLs.
function seconds(value){
 const input=(value||'').trim();
 const units=/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/i.exec(input);
 const n=units?Number(units[1]||0)*3600+Number(units[2]||0)*60+Number(units[3]||0):0;
 return Number.isSafeInteger(n)&&n<2147483647?n:0
}
export function identify(input){
 const value=input.trim();
 if(!value)throw Error('請先貼上影片網址。');
 let url;
 try{url=new URL(/^[a-z][a-z\d+.\-]*:/i.test(value)?value:'https://'+value)}
 catch{throw Error('請貼上完整的 YouTube 或影音檔網址。')}
 if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw Error('請使用 HTTPS 影音網址。');
 const host=url.hostname.toLowerCase().replace(/^www\./,'');
 const short=host==='youtu.be';
 const yt=short||['youtube.com','m.youtube.com','music.youtube.com','youtube-nocookie.com'].includes(host);
 if(!yt){
  if(url.protocol!=='https:'||!url.hostname.includes('.'))throw Error('請使用 HTTPS 影音檔直連。');
  if(/(^|\.)(instagram\.com|tiktok\.com)$/.test(host))throw Error('這是播放頁，請匯入你有權使用的影音檔。');
  return {type:'direct',url}
 }
 const path=url.pathname.replace(/\/$/,'').split('/');
 const id=short&&path.length===2?path[1]:
   path.length===2&&path[1]==='watch'?url.searchParams.get('v'):
   path.length===3&&['shorts','live','embed','v'].includes(path[1])?path[2]:'';
 if(!/^[\w-]{11}$/.test(id||''))throw Error('請貼上單支 YouTube 影片的完整網址，頻道或播放清單無法播放。');
 const hash=new URLSearchParams(url.hash.slice(1));
 const start=seconds(url.searchParams.get('t')||url.searchParams.get('start')||hash.get('t'));
 return {type:'youtube',id,start}
}
export function playerLinks({id,start},offset=0){
 if(!/^[\w-]{11}$/.test(id))throw Error('影片代碼錯誤');
 const t=Math.max(0,Math.floor(start+offset));
 return {
  embed:'https://www.youtube-nocookie.com/embed/'+id+'?playsinline=1&start='+t,
  watch:'https://www.youtube.com/watch?v='+id+(t?'&t='+t+'s':'')
 }
}
