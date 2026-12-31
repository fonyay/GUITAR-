"""Convert a single authorized public YouTube video to a local, compatible MP4."""
import os
import re
import subprocess
import tempfile
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from yt_dlp import YoutubeDL
from yt_dlp.utils import DownloadError, sanitize_filename
from imageio_ffmpeg import get_ffmpeg_exe
import nodejs_wheel


class ConversionError(Exception):
    pass


class Cancelled(ConversionError):
    pass


def parse_link(raw):
    text = raw.strip()
    if len(text) > 4096 or not text:
        raise ConversionError('請貼上一支 YouTube 影片的網址。')
    try:
        url = urlsplit(text if '://' in text else 'https://' + text)
        domain = (url.hostname or '').lower().removeprefix('www.')
        if url.scheme not in ('http', 'https') or url.username is not None or url.port:
            raise ValueError
    except ValueError:
        raise ConversionError('網址格式不正確。') from None
    parts = url.path.strip('/').split('/')
    key = ''
    if domain == 'youtu.be' and len(parts) == 1:
        key = parts[0]
    elif domain in ('youtube.com', 'm.youtube.com', 'youtube-nocookie.com'):
        if parts == ['watch']:
            key = parse_qs(url.query).get('v', [''])[0]
        elif len(parts) == 2 and parts[0] in ('shorts', 'live', 'embed', 'v'):
            key = parts[1]
    if not re.fullmatch(r'[a-zA-Z0-9_-]{11}', key):
        raise ConversionError('請使用單支 YouTube 影片或 Shorts 的完整分享連結。')
    return key


def downloads():
    home = Path.home()
    if os.name == 'nt':
        import winreg
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER,
                    r'Software\Microsoft\Windows\CurrentVersion\Explorer\User Shell Folders') as key:
                folder = os.path.expandvars(winreg.QueryValueEx(
                    key, '{374DE290-123F-4565-9164-39C4925E467B}')[0])
                if Path(folder).is_absolute():
                    return Path(folder)
        except OSError:
            pass
    return home / 'Downloads'


def check_public(info, *, incomplete=False):
    if info.get('is_live') or info.get('live_status') in ('is_live', 'is_upcoming', 'post_live'):
        return '目前無法轉換直播中、未首播或仍在處理的影片。'
    if info.get('has_drm') is True:
        return '這支影片不提供可轉出的格式。'
    if info.get('availability') not in (None, 'public') or info.get('age_limit', 0) == 18:
        return '只支援不需登入的公開影片。'
    if not incomplete and info.get('availability') != 'public':
        return '無法確認影片為公開狀態。'
    return None


def check_cancel(stop):
    if stop.is_set():
        raise Cancelled('已取消，沒有儲存新檔。')


def obtain(key, work, report, stop, *, max_seconds=None, max_bytes=None):

    def hook(data):
        check_cancel(stop)
        if data.get('status') != 'downloading':
            return
        title = data.get('info_dict', {}).get('title') or ''
        total = data.get('total_bytes') or data.get('total_bytes_estimate')
        count = data.get('downloaded_bytes', 0)
        if max_bytes and max(total or 0,count)>max_bytes:
            raise ConversionError('來源檔案超過 250 MB，請選較短的影片。')
        progress = round(count * 100 / total) if total else None
        stream = '音軌' if data.get('info_dict', {}).get('vcodec') == 'none' else '影片'
        report(f'正在讀取{stream}　{count / 1_000_000:.1f} MB', progress, title[:120])

    rejected = []

    def allowed(info, *, incomplete=False):
        check_cancel(stop)
        failure = check_public(info, incomplete=incomplete)
        if max_seconds and not incomplete and not failure:
            if not 0 < (info.get('duration') or 0) <= max_seconds:
                failure = '試用版只支援片長已知、6 分鐘內的影片。'
        if failure:
            rejected.append(failure)
        return failure

    node_root = Path(nodejs_wheel.__file__).parent
    node = node_root / ('node.exe' if os.name == 'nt' else 'bin/node')
    options = {
        'quiet': True, 'noprogress': True, 'no_warnings': True,
        'noplaylist': True, 'cachedir': False, 'retries': 2, 'fragment_retries': 2,
        'socket_timeout': 18, 'progress_hooks': [hook], 'match_filter': allowed,
        'js_runtimes': {'node': {'path': str(node)}},
        'format': ('bv[height<=1080][vcodec^=avc1]+ba[acodec^=mp4a]/'
                   'b[height<=1080][ext=mp4]/bv[height<=1080]+ba/b[height<=1080]/b'),
        'paths': {'home': str(work)},
        'outtmpl': {'default': 'source.%(ext)s'},
        'merge_output_format': 'mkv', 'ffmpeg_location': get_ffmpeg_exe(),
    }
    if max_bytes:
        options.update(max_filesize=max_bytes, retries=1, fragment_retries=1,
                       socket_timeout=12, extractor_retries=1)
    report('正在確認公開影片…', None, '')
    try:
        with YoutubeDL(options) as client:
            info = client.extract_info('https://www.youtube.com/watch?v=' + key, download=True)
    except DownloadError as err:
        check_cancel(stop)
        if rejected:
            raise ConversionError(rejected[0]) from None
        problem = str(err).lower()
        if '403' in problem:
            raise ConversionError('雲端主機無法讀取這支影片（403），請確認來源允許下載或改用自己的檔案。') from None
        if 'sign in' in problem or 'private' in problem or 'members' in problem:
            raise ConversionError('影片需要登入或 YouTube 要求驗證，無法直接下載。') from None
        if 'unavailable' in problem or 'not available' in problem:
            raise ConversionError('影片或影音格式目前無法取得，請確認影片仍公開且允許下載。') from None
        raise ConversionError('YouTube 未提供可下載的影音，或連線失敗。請稍後再試。') from None
    check_cancel(stop)
    if rejected:
        raise ConversionError(rejected[0])
    if not info or info.get('id') != key:
        raise ConversionError('沒有取得指定的影片。')
    failure = check_public(info)
    if failure:
        raise ConversionError(failure)
    source = next((p for p in work.glob('source.*')
                   if p.is_file() and p.suffix.lower() in ('.mp4', '.webm', '.mkv', '.mov', '.flv', '.3gp')), None)
    if not source:
        raise ConversionError('來源未提供完整的影音檔。')
    return source, info


def encode(source, target, info, report, stop):
    duration = info.get('duration') or 0
    title = (info.get('title') or '')[:120]
    check_cancel(stop)
    report('正在轉成 MP4…', 0, title)
    # A predictable bitrate keeps ordinary six-minute practice clips under 250 MB.
    cmd = [get_ffmpeg_exe(), '-v', 'error', '-nostdin', '-n', '-progress', 'pipe:1',
           '-i', str(source), '-map', '0:v:0', '-map', '0:a:0', '-map_metadata', '-1',
           '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2', '-pix_fmt', 'yuv420p',
           '-c:v', 'libx264', '-threads','2','-crf', '19', '-preset', 'veryfast', '-maxrate', '4800k',
           '-bufsize', '9600k', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', str(target)]
    with subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                          text=True, encoding='utf-8', errors='replace',
                          creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0)) as proc:
        try:
            for line in proc.stdout:
                check_cancel(stop)
                if line.startswith('out_time_us=') and duration:
                    value = line.strip().split('=', 1)[1]
                    if value.isdigit():
                        report('正在轉成 MP4…', min(99, int(value) // (duration * 10000)), title)
        finally:
            if stop.is_set() and proc.poll() is None:
                proc.kill()
        if proc.wait() != 0:
            raise ConversionError('轉檔失敗。請確認有完整的影像、音軌和足夠磁碟空間。')
    check_cancel(stop)


def publish(file, folder, info, key):
    label = sanitize_filename(info.get('title') or 'Video', restricted=False)
    label = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '_', label).strip('. ')[:72] or 'Video'
    for number in range(1000):
        suffix = f' ({number})' if number else ''
        dest = folder / f'{label} [{key}]{suffix}.mp4'
        try:
            # Windows rename fails if a destination already exists. POSIX uses a hard link.
            if os.name == 'nt':
                file.rename(dest)
            else:
                os.link(file, dest)
            return dest
        except FileExistsError:
            continue
    raise ConversionError('同名檔案太多，請整理下載資料夾。')


def convert(key, folder, report, stop):
    folder.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=folder, prefix='Fretwave-', ignore_cleanup_errors=True) as temp:
        work = Path(temp)
        source, info = obtain(key, work, report, stop)
        target = work / 'final.mp4'
        encode(source, target, info, report, stop)
        dest = publish(target, folder, info, key)
    return dest, (info.get('duration') or 0) > 360 or dest.stat().st_size > 250_000_000
