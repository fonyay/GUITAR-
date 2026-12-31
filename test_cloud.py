"""Isolated backend checks. No remote videos or live job directories."""
import time
import tempfile
import unittest
from unittest.mock import patch
from pathlib import Path

from starlette.testclient import TestClient
import cloud
from test_converter import fake_info, fake_stream, KEY
from converter import obtain, YoutubeDL, ConversionError
from threading import Event

class TestCloud(unittest.TestCase):
    def setUp(self):
        temp=tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.enterContext(patch.object(cloud,'STORE',Path(temp.name)))
        self.enterContext(patch.object(cloud,'jobs',{}))
        self.enterContext(patch.object(cloud,'password','test'))
        self.client=self.enterContext(TestClient(cloud.app))
        self.client.auth=('fretwave','test')
        self.client.get('/')
        self.client.headers.update({'X-Fretwave':'1'})

    def test_access(self):
        with patch.object(cloud,'password','test'):
            self.assertEqual(self.client.get('/',auth=None).status_code,401)
            self.assertEqual(self.client.get('/',auth=('fretwave','test')).status_code,200)
            self.assertEqual(self.client.get('/health').status_code,200)
        c=self.client
        self.assertEqual(c.post('/jobs',json={'url':'https://youtu.be/'+KEY}).status_code,400)
        self.assertEqual(c.post('/jobs',json={'url':'https://example.com','authorized':True}).status_code,400)
        self.assertEqual(c.post('/jobs',content=b' '*8193,headers={'Content-Type':'application/json'}).status_code,413)
        self.assertEqual(c.post('/jobs',json={'demo':True},headers={'X-Fretwave':'0'}).status_code,403)

    def test_job(self):
        c=self.client
        r=c.post('/jobs',json={'demo':True})
        self.assertEqual(r.status_code,202)
        ident=r.json()['id']
        addr='/jobs/'+ident
        for _ in range(120):
            job=c.get(addr).json()
            if job['status']!='working':break
            time.sleep(.1)
        self.assertEqual(job['status'],'done',job)
        file=addr+'/file'
        self.assertEqual(c.get(file,headers={'range':'bytes=0-127'}).status_code,206)
        self.assertIn(b'ftyp',c.get(file).content[:64])
        old=c.cookies.get('fw_session')
        c.cookies.clear()
        c.get('/')
        self.assertEqual(c.get(file).status_code,404)
        self.assertEqual(c.delete(addr).status_code,404)
        c.cookies.clear()
        c.cookies.set('fw_session',old)
        cloud.jobs[ident]['expiry']=0
        self.assertEqual(c.get(file).status_code,404)
        self.assertFalse((cloud.STORE/ident).exists())

    def test_remove(self):
        c=self.client
        addr='/jobs/'+c.post('/jobs',json={'demo':True}).json()['id']
        self.assertEqual(c.delete(addr).status_code,200)
        self.assertEqual(c.get(addr).status_code,404)
        self.assertFalse(list(cloud.STORE.iterdir()))

    @patch.object(YoutubeDL,'extract_info',fake_info)
    @patch.object(YoutubeDL,'dl',fake_stream)
    def test_limit(self):
        with self.assertRaisesRegex(ConversionError,'片長'):
            obtain(KEY,cloud.STORE,lambda *_:None,Event(),max_seconds=.5,max_bytes=250_000_000)
        source,info=obtain(KEY,cloud.STORE,lambda *_:None,Event(),max_seconds=360,max_bytes=250_000_000)
        self.assertTrue(source.exists())
        self.assertEqual(info['id'],KEY)

if __name__=='__main__':unittest.main()
