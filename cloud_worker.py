"""One limited, cancelable conversion, running in its own process group."""
import os, json, resource, sys, threading, time
from pathlib import Path
import converter as c

root=Path(__file__).resolve().parent
folder=Path.cwd()
last=0
def emit(**props):
    print(json.dumps(props,ensure_ascii=True),flush=True)
def progress(message,percent,title):
    global last
    now=time.monotonic()
    if now-last>.25 or percent in (None,0):
        last=now
        emit(message=message,progress=percent,title=title)

def run(key):
    resource.setrlimit(resource.RLIMIT_FSIZE,(540_000_000,540_000_000))
    stop=threading.Event()
    if key=='demo':
        info={'title':'Fretwave 指彈練習','duration':9}
        source=root/'demo.mkv'
    else:
        if c.parse_link('https://youtu.be/'+key)!=key:
            raise c.ConversionError('影片代碼錯誤。')
        source,info=c.obtain(key,folder,progress,stop,max_seconds=360,max_bytes=250_000_000)
    target=folder/'result.mp4'
    c.encode(source,target,info,progress,stop)
    if not 0<target.stat().st_size<=250_000_000:
        raise c.ConversionError('轉檔超過 250 MB，請選較短的影片。')
    title=(info.get('title') or 'Fretwave')[:90]
    emit(title=title,progress=100,message='MP4 已完成',size=target.stat().st_size)

if __name__=='__main__':
    try:
        run(sys.argv[1])
    except c.ConversionError as e:
        emit(error=str(e))
        sys.exit(1)
    except Exception:
        emit(error='影片處理失敗，請檢查格式或稍後再試。')
        sys.exit(1)
