"""Exercise real browser WebRTC -> native Python aiortc with a local fake signaling broker."""
import asyncio
import base64
import json
import os
import sys
import threading
import unittest
import urllib.parse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from aiortc import RTCPeerConnection, RTCConfiguration, RTCSessionDescription
from unittest.mock import patch

import websockets
from playwright.async_api import async_playwright

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'tools' / 'webrtc-relay'))
import relay

CODE = '0123456789abcdef0123456789abcdef'

class FakeCamera:
    def __init__(self):
        # JPEG payload with correct markers; separate browser test decodes an actual JPEG.
        self.payload = b'\xff\xd8' + bytes(range(256))*512 + b'\xff\xd9'
        self.requests = 0
        self.fail = False
    def snapshot(self):
        self.requests += 1
        if self.fail:
            raise RuntimeError('Camera disconnected')
        return self.payload

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT), **k)
    def log_message(self, *a):
        pass

class WebRTCTest(unittest.IsolatedAsyncioTestCase):
    async def test_interop(self):
        if os.environ.get('CHROMIUM_PATH'):
            patcher = patch('aioice.ice.get_host_addresses', return_value=['127.0.0.1'])
            patcher.start()
            self.addCleanup(patcher.stop)
        clients = {}
        messages = []
        async def broker(ws):
            peer = urllib.parse.parse_qs(urllib.parse.urlsplit(ws.request.path).query)['id'][0]
            clients[peer] = ws
            try:
                await ws.send(json.dumps({'type': 'OPEN'}))
                async for raw in ws:
                    m = json.loads(raw)
                    if m['type'] == 'HEARTBEAT':
                        continue
                    messages.append(m)
                    dest = clients.get(m['dst'])
                    if dest:
                        m['src'] = peer
                        await dest.send(json.dumps(m))
                    else:
                        await ws.send(json.dumps({'type': 'EXPIRE'}))
            finally:
                clients.pop(peer, None)
        http = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=http.serve_forever, daemon=True).start()
        async with websockets.serve(broker, '127.0.0.1', 0) as server:
            url = 'ws://127.0.0.1:' + str(server.sockets[0].getsockname()[1])
            camera = FakeCamera()
            service = relay.Relay(CODE, camera, url)
            task = asyncio.create_task(service.run())
            try:
                await asyncio.wait_for(service.ready.wait(), 4)
                self.assertEqual(camera.requests, 0)
                async with async_playwright() as p:
                    executable = os.environ.get('CHROMIUM_PATH')
                    browser = await p.chromium.launch(**({'executable_path': executable, 'args':['--allow-loopback-in-peer-connection','--disable-features=WebRtcHideLocalIpsWithMdns']} if executable else {}))
                    try:
                        page = await browser.new_page(viewport={'width':390,'height':844},has_touch=True)
                        await page.goto(f'http://127.0.0.1:{http.server_port}/camera-webrtc.js')
                        await page.add_script_tag(path=str(ROOT/'camera-webrtc.js'))
                        errors = []
                        page.on('pageerror', lambda e: errors.append(str(e)))
                        await page.evaluate('''([code, url]) => {
                          window.testRelay = new TombWorldWebRTC.Relay(code, {broker:url});
                        }''', [CODE, url])
                        async def capture():
                            return await page.evaluate('''async()=>Array.from(new Uint8Array(await (await testRelay.frame()).arrayBuffer()))''')
                        self.assertEqual(bytes(await capture()), camera.payload)
                        self.assertEqual(bytes(await capture()), camera.payload)
                        self.assertEqual(camera.requests, 2)
                        self.assertEqual(sum(m['type']=='OFFER' for m in messages), 1)
                        self.assertTrue(all('sdp' not in m.get('payload', {}) for m in messages))
                        camera.fail = True
                        error = await page.evaluate('''async()=>{try {await testRelay.frame();} catch(e){return e.message;}}''')
                        self.assertIn('Camera disconnected', error)
                        camera.fail = False
                        await page.evaluate('testRelay.close()')
                        self.assertEqual(bytes(await capture()), camera.payload)
                        self.assertEqual(sum(m['type']=='OFFER' for m in messages), 2)
                        await page.evaluate('testRelay.close()')
                        # Exercise the production camera settings and actual canvas pixel reads.
                        encoded = await page.evaluate('''()=>{const c=document.createElement('canvas');c.width=640;c.height=480;const g=c.getContext('2d');g.fillStyle='red';g.fillRect(0,0,640,480);return c.toDataURL('image/jpeg').split(',')[1];}''')
                        camera.payload=base64.b64decode(encoded)
                        await page.evaluate('''url=>{const Original=TombWorldWebRTC.Relay;TombWorldWebRTC.Relay=class extends Original{constructor(code){super(code,{broker:url});}};document.body.innerHTML='<div id="host"></div>';}''',url)
                        await page.add_style_tag(path=str(ROOT/'battlefield-recon.css'))
                        await page.add_script_tag(path=str(ROOT/'camera-feed.js'))
                        await page.evaluate('''()=>{window.captureResult=null;const el=TombWorldCamera.settings(document.querySelector('#host'),async()=>{const c=await TombWorldCamera.frame();window.captureResult=[c.width,c.height,...c.getContext('2d').getImageData(0,0,1,1).data];});el.open=true;}''')
                        await page.locator('input[type=password]').fill(CODE)
                        await page.get_by_role('button', name='Connect WebRTC Relay').click()
                        await page.wait_for_function('captureResult!==null')
                        result=await page.evaluate('captureResult')
                        self.assertEqual(result[:2],[640,480])
                        self.assertGreater(result[2],240)
                        self.assertLess(result[3],10)
                        self.assertTrue(await page.evaluate("localStorage.getItem('tomb-world-webrtc-active')==='1'"))
                        self.assertTrue(await page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
                        self.assertEqual(errors, [])
                        await page.evaluate("TombWorldCamera.setSource('')")
                    finally:
                        await browser.close()
            finally:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
                http.shutdown()
                http.server_close()

    @patch('aioice.ice.get_host_addresses', return_value=['127.0.0.1'])
    async def test_native_channel(self, _):
        camera = FakeCamera()
        service = relay.Relay(CODE, camera)
        client_id = 'tws-client-' + '1'*32
        session = '2'*32
        client = RTCPeerConnection(RTCConfiguration(iceServers=[]))
        channel = client.createDataChannel('tws-camera', ordered=True)
        opened = asyncio.Event()
        received = asyncio.Queue()
        @channel.on('open')
        def on_open():
            opened.set()
        @channel.on('message')
        def on_message(data):
            received.put_nowait(data)
        class Socket:
            async def send(self, data):
                m = json.loads(data)
                answer = relay.unseal(service.cipher, 'ANSWER', service.peer, client_id, m['payload']['box'])
                await client.setRemoteDescription(RTCSessionDescription(sdp=answer['sdp'], type='answer'))
        import time
        try:
            await client.setLocalDescription(await client.createOffer())
            offer = relay.seal(service.cipher, 'OFFER', client_id, service.peer,
                               {'session':session, 'time':time.time()*1000, 'sdp':client.localDescription.sdp})
            await service.offer(Socket(), {'src':client_id,'payload':{'connectionId':session,'box':offer}})
            await asyncio.wait_for(opened.wait(), 5)
            self.assertEqual(camera.requests, 0)
            for request in ['3'*32,'4'*32]:
                channel.send(json.dumps({'type':'frame','id':request}))
                message = json.loads(await asyncio.wait_for(received.get(), 5))
                self.assertEqual(message, {'id':request,'type':'frame','size':len(camera.payload)})
                data = bytearray()
                while len(data)<message['size']:
                    data.extend(await asyncio.wait_for(received.get(), 5))
                self.assertEqual(bytes(data), camera.payload)
            self.assertEqual(camera.requests, 2)
            camera.fail = True
            channel.send(json.dumps({'type':'frame','id':'5'*32}))
            message = json.loads(await asyncio.wait_for(received.get(), 5))
            self.assertEqual(message['type'], 'error')
            self.assertIn('Camera disconnected',message['message'])
        finally:
            await client.close()
            for key in list(service.sessions):
                await service.close_session(key)

    def test_auth_and_camera_validation(self):
        peer, cipher = relay.identity(CODE)
        box = relay.seal(cipher, 'OFFER', 'sender', peer, {'sdp':'abc'})
        self.assertEqual(relay.unseal(cipher, 'OFFER', 'sender', peer, box), {'sdp':'abc'})
        with self.assertRaises(Exception):
            relay.unseal(cipher, 'OFFER', 'different', peer, box)
        with self.assertRaises(Exception):
            relay.unseal(relay.identity('a'*32)[1], 'OFFER', 'sender', peer, box)
        for url in ('https://192.168.1.10:8080/', 'http://u:p@192.168.1.10:8080/', 'http://192.168.1.10:80/'):
            with self.assertRaises(ValueError):
                relay.target(url)
        self.assertEqual(relay.target('192.168.1.10').query, 'action=snapshot&n=21')
        with self.assertRaises(ValueError):
            relay.resolve('127.0.0.1')

if __name__ == '__main__':
    unittest.main()
