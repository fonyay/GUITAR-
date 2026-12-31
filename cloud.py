"""Single-instance Fretwave web converter. Deploy behind HTTPS with one worker."""
import asyncio, base64, contextlib, json, os, re, secrets, shutil, signal, sys, time
from pathlib import Path
from urllib.parse import quote
from starlette.applications import Starlette
from starlette.responses import FileResponse, JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.routing import Route, Mount
from starlette.staticfiles import StaticFiles
import uvicorn
from converter import parse_link, ConversionError

ROOT=Path(__file__).resolve().parent
STORE=ROOT/'.jobs'
TTL=900
jobs={}
password=os.environ.get('FRETWAVE_PASSWORD')
def error(msg,code=400):
    return JSONResponse({'error':msg},status_code=code)

def clean(job,keep=False):
    path=job['path']
    if not keep:
        shutil.rmtree(path,ignore_errors=True)
    elif path.exists():
        for f in path.iterdir():
            if f.name!='result.mp4' and f.is_file(): f.unlink(missing_ok=True)

def expire():
    for i,j in list(jobs.items()):
        if j.get('expiry',float('inf'))<=time.time():
            jobs.pop(i)
            clean(j)

async def reap():
    while True:
        await asyncio.sleep(15)
        expire()

@contextlib.asynccontextmanager
async def lifespan(app):
    STORE.mkdir(mode=0o700,exist_ok=True)
    for path in STORE.iterdir():
        if re.fullmatch('[a-f0-9]{32}',path.name):
            shutil.rmtree(path,ignore_errors=True)
    task=asyncio.create_task(reap())
    try:
        yield
    finally:
        tasks=[task]+[j['task'] for j in jobs.values()]
        for item in tasks: item.cancel()
        await asyncio.gather(*tasks,return_exceptions=True)
        for j in jobs.values(): clean(j)

async def work(job,key):
    out=job['out']
    proc=None
    try:
        env={k:v for k,v in os.environ.items() if k.lower() in ('path','lang','pythonpath','https_proxy','http_proxy','no_proxy','ssl_cert_file','requests_ca_bundle')}
        env['HOME']=str(job['path'])
        proc=await asyncio.create_subprocess_exec(sys.executable,str(ROOT/'cloud_worker.py'),key,
            cwd=job['path'],stdout=asyncio.subprocess.PIPE,stderr=asyncio.subprocess.DEVNULL,
            start_new_session=True,env=env)
        async with asyncio.timeout(600):
            async for line in proc.stdout:
                data=json.loads(line)
                out.update(data)
            if await proc.wait() or not out.get('size'):
                raise ConversionError(out.get('error','轉檔沒有完成，請換一支較短的影片。'))
        out.update(status='done')
    except asyncio.CancelledError:
        out.update(status='cancelled',message='已取消')
    except Exception as e:
        message=str(e) if isinstance(e,ConversionError) else '轉檔逾時或服務忙碌，請稍後重試。'
        out.update(status='error',message=message)
    finally:
        if proc and proc.returncode is None:
            with contextlib.suppress(ProcessLookupError): os.killpg(proc.pid,signal.SIGKILL)
            await proc.wait()
        clean(job,out['status']=='done')
        job['expiry']=time.time()+TTL
        out['expires']=int(job['expiry'])

async def index(req):
    res=FileResponse(ROOT/'cloud.html')
    if not re.fullmatch('[a-f0-9]{48}',req.cookies.get('fw_session','')):
        res.set_cookie('fw_session',secrets.token_hex(24),httponly=True,samesite='lax',
                       secure=req.url.scheme=='https' or req.headers.get('x-forwarded-proto')=='https')
    return res

async def create(req):
    expire()
    if not req.cookies.get('fw_session'): return error('請重新整理頁面。',403)
    if req.headers.get('content-type','').split(';')[0]!='application/json':return error('格式錯誤')
    raw=bytearray()
    async for block in req.stream():
        if len(raw)+len(block)>8192:return error('網址過長',413)
        raw.extend(block)
    try:
        obj=json.loads(raw)
        if obj=={'demo':True}:key='demo'
        elif isinstance(obj,dict) and isinstance(obj.get('url'),str) and obj.get('authorized') is True:
            key=parse_link(obj['url'])
        else:return error('請確認影片為自有或已獲准下載。')
    except ConversionError as e:return error(str(e))
    except (ValueError,RecursionError):return error('請檢查網址。')
    if len(jobs)>=30 or sum(j['out']['status']=='working' for j in jobs.values())>=2:
        return error('轉檔名額已滿，請稍後再試。',429)
    if shutil.disk_usage(STORE).free<1_500_000_000:return error('暫存空間不足，請稍後再試。',503)
    ident=secrets.token_hex(16)
    out=dict(id=ident,status='working',progress=None,message='準備轉檔…',title='')
    job=jobs[ident]=dict(owner=req.cookies['fw_session'],out=out,path=STORE/ident)
    job['path'].mkdir(mode=0o700)
    job['task']=asyncio.create_task(work(job,key))
    return JSONResponse(out,status_code=202)

async def item(req):
    expire()
    j=jobs.get(req.path_params['id'])
    if not j or j['owner']!=req.cookies.get('fw_session'): return error('轉檔已過期或不屬於這個瀏覽器，請重新轉檔。',404)
    out=j['out']
    if req.method=='DELETE':
        j['task'].cancel()
        await asyncio.gather(j['task'],return_exceptions=True)
        clean(j)
        jobs.pop(out['id'],None)
        return JSONResponse({'status':'deleted'})
    if req.url.path.endswith('/file'):
        if out['status']!='done':return error('檔案尚未完成。',409)
        name=re.sub(r'[<>:"/\\|?*\x00-\x1f]','_',out['title']).strip('. ')[:72] or 'Fretwave'
        name+='.mp4'
        return FileResponse(j['path']/'result.mp4',media_type='video/mp4',filename=name,
                            headers={'X-Filename':quote(name,safe='')})
    return JSONResponse(out)

async def health(req):return JSONResponse({'service':'Fretwave Cloud','ready':True})
app=Starlette(lifespan=lifespan,routes=[
    Route('/',index),Route('/health',health),Route('/jobs',create,methods=['POST']),
    Route('/jobs/{id}',item,methods=['GET','DELETE']),Route('/jobs/{id}/file',item),
    Mount('/studio',app=StaticFiles(directory=ROOT/'studio',html=True))])

async def guard(req,call_next):
    if not password and req.url.path!='/health':return error('請設定 FRETWAVE_PASSWORD 後重新啟動服務。',503)
    if password and req.url.path!='/health':
        expected='Basic '+base64.b64encode(('fretwave:'+password).encode()).decode()
        if not secrets.compare_digest(req.headers.get('authorization','').encode(),expected.encode()):
            return JSONResponse({'error':'請登入'},401,headers={'WWW-Authenticate':'Basic realm="Fretwave"'})
    if req.method in ('POST','DELETE') and req.headers.get('x-fretwave')!='1':return error('來源不符',403)
    res=await call_next(req)
    if not req.url.path.startswith('/studio/'):res.headers['Cache-Control']='private, no-store'
    res.headers['Referrer-Policy']='no-referrer'
    res.headers['X-Content-Type-Options']='nosniff'
    return res

app.add_middleware(BaseHTTPMiddleware,dispatch=guard)

if __name__=='__main__':
    if not password:
        sys.exit('Set FRETWAVE_PASSWORD before starting this server.')
    uvicorn.run(app,host='0.0.0.0',port=int(os.getenv('PORT','3000')),access_log=False)
