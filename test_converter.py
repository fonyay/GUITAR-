"""Offline integration checks. All media is made locally by FFmpeg."""
import tempfile
import subprocess
import unittest
import threading
from pathlib import Path
from unittest.mock import patch

import converter as c

KEY = 'A_b1-234567'


def fake_info(client, address, download=True):
    assert address == 'https://www.youtube.com/watch?v='+KEY
    return client.process_ie_result({
        'id': KEY, 'availability':'public', 'title':'練習：第一段 / Example',
        'duration': 1, 'extractor':'youtube', 'extractor_key':'Youtube',
        'webpage_url':address, 'formats':[
            {'url':'https://test.invalid/video', 'format_id':'v', 'vcodec':'avc1', 'acodec':'none',
             'height':180, 'width':320, 'ext':'mp4'},
            {'url':'https://test.invalid/audio', 'format_id':'a', 'vcodec':'none', 'acodec':'mp4a.40.2', 'ext':'m4a'}
        ]
    }, download=True)


def fake_stream(client, destination, info, **kwargs):
    item = ('sine=frequency=600:duration=1' if info['format_id']=='a'
            else 'color=size=320x180:duration=1:rate=24')
    subprocess.run([c.get_ffmpeg_exe(),'-nostdin','-v','error','-f','lavfi','-i',item,str(destination)],check=True)
    return True, True


class Tests(unittest.TestCase):
    def test_link(self):
        for link in ['https://www.youtube.com/watch?v='+KEY+'&list=other','youtu.be/'+KEY+'?t=3',
                     'https://m.youtube.com/shorts/'+KEY, 'youtube.com/embed/'+KEY]:
            self.assertEqual(c.parse_link(link),KEY)
        for link in ['', 'https://example.com/watch?v='+KEY, 'file:///bad','https://youtube.com/playlist?list=123',
                     'https://youtube.com@untrusted.invalid/watch?v='+KEY,'youtube.com/watch?v=invalid']:
            with self.assertRaises(c.ConversionError):
                c.parse_link(link)

    def test_permissions(self):
        self.assertIsNone(c.check_public({'availability':'public'}))
        for tag in ['private','unlisted','premium_only','subscriber_only','needs_auth',None]:
            self.assertTrue(c.check_public({'availability':tag}))
        self.assertTrue(c.check_public({'availability':'public','is_live':True}))

    def test_cancel(self):
        stop = threading.Event()
        stop.set()
        with self.assertRaises(c.Cancelled):
            c.check_cancel(stop)

    @patch.object(c.YoutubeDL, 'extract_info', fake_info)
    @patch.object(c.YoutubeDL, 'dl', fake_stream)
    def test_convert(self):
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp) / '中文 路徑'
            first, large = c.convert(KEY,folder,lambda *_: None,threading.Event())
            self.assertFalse(large)
            self.assertGreater(first.stat().st_size,1000)
            result = subprocess.run([c.get_ffmpeg_exe(),'-i',str(first),'-f','null','-'],
                              check=True,capture_output=True)
            self.assertIn(b'Video: h264',result.stderr)
            self.assertIn(b'Audio: aac',result.stderr)
            second, _ = c.convert(KEY,folder,lambda *_:None,threading.Event())
            self.assertNotEqual(first,second)
            self.assertEqual(len(list(folder.iterdir())),2)


if __name__ == '__main__':
    unittest.main()
