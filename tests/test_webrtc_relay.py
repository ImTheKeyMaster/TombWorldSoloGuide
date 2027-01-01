"""Exercise real browser WebRTC -> native Python aiortc with a local fake signaling broker."""
import asyncio
import base64
import json
import os
import sys
import threading
import tempfile
import contextlib
import io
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
        drop_next_offer = False
        close_mode = None
        async def broker(ws):
            nonlocal drop_next_offer
            peer = urllib.parse.parse_qs(urllib.parse.urlsplit(ws.request.path).query)['id'][0]
            clients[peer] = ws
            try:
                if close_mode == 'before-registration' and peer.startswith('tws-client-'):
                    await ws.close(code=1008)
                    return
                await ws.send(json.dumps({'type': 'OPEN'}))
                async for raw in ws:
                    m = json.loads(raw)
                    if m['type'] == 'HEARTBEAT':
                        continue
                    # Match the public broker's observed rejection of malformed SDP messages.
                    try:
                        typ = m['type'].lower()
                        assert m['payload']['type'] == 'data'
                        assert m['payload']['sdp']['sdp'].startswith('v=0\r\no=')
                        description = m['payload']['sdp']['sdp']
                        assert 'a=ice-ufrag:' in description and 'a=fingerprint:' in description
                        relay.signaling_box(m['payload'], typ)
                    except (AssertionError, KeyError, TypeError, ValueError):
                        await ws.close(code=1000)
                        return
                    messages.append(m)
                    if m['type'] == 'OFFER' and close_mode == 'after-offer':
                        await ws.close(code=1011)
                        return
                    if m['type'] == 'OFFER' and drop_next_offer:
                        drop_next_offer = False
                        await ws.send(json.dumps({'type': 'EXPIRE'}))
                        continue
                    dest = clients.get(m['dst'])
                    if dest:
                        m['src'] = peer
                        await dest.send(json.dumps(m))
                        if m['type'] == 'ANSWER' and close_mode == 'after-answer':
                            await dest.close(code=1000)
                    else:
                        await ws.send(json.dumps({'type': 'EXPIRE'}))
            finally:
                clients.pop(peer, None)
        http = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        threading.Thread(target=http.serve_forever, daemon=True).start()
        async with websockets.serve(broker, '127.0.0.1', 0) as server:
            url = 'ws://127.0.0.1:' + str(server.sockets[0].getsockname()[1])
            camera = FakeCamera()
            service = relay.Relay(CODE, camera, url, hostname='JR-Mini-PC')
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
                        for m in messages:
                            desc = m['payload']['sdp']['sdp']
                            self.assertNotIn('a=candidate:', desc)
                            box = relay.signaling_box(m['payload'], m['type'].lower())
                            src = m['src']
                            inner = relay.unseal(service.cipher, m['type'], src, m['dst'], box)
                            for line in inner['sdp'].splitlines():
                                if line.startswith(('a=fingerprint:', 'a=ice-ufrag:', 'a=ice-pwd:')):
                                    self.assertNotIn(line, desc)
                            self.assertIn('0.0.0.0', desc)
                            self.assertIn('a=x-tws-encrypted:', desc)
                        # The old raw-box message reproduces the broker's code 1000.
                        async with websockets.connect(url+'?id=old-client') as old:
                            await old.recv()
                            await old.send(json.dumps({'type':'OFFER','dst':service.peer,'payload':{'type':'data','connectionId':'1'*32,'box':{'iv':'bad','data':'bad'}}}))
                            await old.wait_closed()
                            self.assertEqual(old.close_code, 1000)
                        self.assertNotIn('JR-Mini-PC', json.dumps(messages))
                        self.assertNotIn(CODE, json.dumps(messages))
                        # Wrong name, even with the correct secret, cannot open the camera.
                        before = camera.requests
                        wrong = await page.evaluate('''async([code,url])=>{
                          const r=new TombWorldWebRTC.Relay(code,{broker:url,hostname:'Wrong-PC'});
                          try{await r.frame();return 'unexpected success';}catch(e){return e.message;}finally{r.close();}
                        }''', [CODE, url])
                        self.assertIn('PC relay name does not match', wrong)
                        self.assertEqual(camera.requests, before)
                        # A known hostname is not authentication. Wrong secret cannot reach the camera.
                        wrong = await page.evaluate('''async url=>{
                          const r=new TombWorldWebRTC.Relay('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',{broker:url,hostname:'JR-Mini-PC'});
                          try{await r.frame();return 'unexpected success';}catch(e){return e.message;}finally{r.close();}
                        }''', url)
                        self.assertIn('not found', wrong)
                        self.assertEqual(camera.requests, before)
                        # Distinguish closure before broker registration from
                        # closure while waiting for the relay, including close codes.
                        await page.evaluate('testRelay.close()')
                        for mode, code, phase in [
                            ('before-registration', 1008, 'waiting for broker registration'),
                            ('after-offer', 1011, 'waiting for relay answer'),
                        ]:
                            close_mode = mode
                            error = await page.evaluate("""async()=>{try{await testRelay.frame();return 'unexpected success';}catch(e){return e.message;}}""")
                            self.assertIn('code '+str(code), error)
                            self.assertIn(phase, error)
                            self.assertNotIn(CODE, error)
                            self.assertEqual(camera.requests, before)
                        # The complete answer is enough to finish local negotiation
                        # even when signaling closes during asynchronous authentication.
                        close_mode = 'after-answer'
                        self.assertEqual(bytes(await capture()), camera.payload)
                        self.assertEqual(camera.requests, before + 1)
                        close_mode = None
                        # A missing registration is transient: the same request reconnects automatically.
                        await page.evaluate('testRelay.close()')
                        offers = sum(m['type']=='OFFER' for m in messages)
                        drop_next_offer = True
                        self.assertEqual(bytes(await capture()), camera.payload)
                        self.assertEqual(sum(m['type']=='OFFER' for m in messages), offers + 2)
                        # Cancel during retry: no background reconnect/camera capture.
                        await page.evaluate('testRelay.close()')
                        offers = sum(m['type']=='OFFER' for m in messages)
                        before = camera.requests
                        drop_next_offer = True
                        await page.evaluate('''()=>{window.abortRetry=new AbortController();window.retryResult=testRelay.frame(abortRetry.signal).then(()=> 'unexpected success',e=>e.message);}''')
                        for _ in range(100):
                            if not drop_next_offer:
                                break
                            await asyncio.sleep(.05)
                        self.assertFalse(drop_next_offer)
                        await page.evaluate('abortRetry.abort()')
                        self.assertIn('cancelled', await page.evaluate('retryResult'))
                        self.assertEqual(sum(m['type']=='OFFER' for m in messages), offers + 1)
                        self.assertEqual(camera.requests, before)
                        self.assertEqual(bytes(await capture()), camera.payload)
                        # A connected native peer closes during an active frame request.
                        original_send = service.send_frame
                        async def close_mid_request(channel, request, item):
                            service.send_frame = original_send
                            session = next(k for k, v in service.sessions.items() if v is item)
                            await service.close_session(session)
                        service.send_frame = close_mid_request
                        offers = sum(m['type']=='OFFER' for m in messages)
                        self.assertEqual(bytes(await capture()), camera.payload)
                        self.assertEqual(sum(m['type']=='OFFER' for m in messages), offers + 1)

                        camera.fail = True
                        offers = sum(m['type']=='OFFER' for m in messages)
                        error = await page.evaluate('''async()=>{try {await testRelay.frame();} catch(e){return e.message;}}''')
                        self.assertIn('Camera disconnected', error)
                        self.assertEqual(sum(m['type']=='OFFER' for m in messages), offers)
                        camera.fail = False
                        await page.evaluate('testRelay.close()')
                        self.assertEqual(bytes(await capture()), camera.payload)
                        self.assertEqual(sum(m['type']=='OFFER' for m in messages), offers + 1)
                        await page.evaluate('testRelay.close()')
                        # Exercise the production camera settings and actual canvas pixel reads.
                        encoded = await page.evaluate('''()=>{const c=document.createElement('canvas');c.width=640;c.height=480;const g=c.getContext('2d');g.fillStyle='red';g.fillRect(0,0,640,480);return c.toDataURL('image/jpeg').split(',')[1];}''')
                        camera.payload=base64.b64decode(encoded)
                        await page.evaluate('''url=>{const Original=TombWorldWebRTC.Relay;TombWorldWebRTC.Relay=class extends Original{constructor(code,options={}){super(code,{...options,broker:url});}};document.body.innerHTML='<div id="host"></div>';}''',url)
                        await page.add_style_tag(path=str(ROOT/'battlefield-recon.css'))
                        await page.add_script_tag(path=str(ROOT/'camera-feed.js'))
                        await page.evaluate('''()=>{window.captureResult=null;const el=TombWorldCamera.settings(document.querySelector('#host'),async()=>{const c=await TombWorldCamera.frame();window.captureResult=[c.width,c.height,...c.getContext('2d').getImageData(0,0,1,1).data];});el.open=true;}''')
                        self.assertEqual(await page.get_by_label('PC relay name').input_value(),'JR-Mini-PC')
                        await page.get_by_label('PC relay name').fill('jr-mini-pc')
                        pairing = page.get_by_label('Windows relay pairing code')
                        self.assertEqual(await pairing.get_attribute('type'), 'password')
                        await pairing.fill(CODE)
                        await page.get_by_role('button', name='Show pairing code').click()
                        self.assertEqual(await pairing.get_attribute('type'), 'text')
                        self.assertEqual(await pairing.input_value(), CODE)
                        self.assertTrue(await page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
                        await page.get_by_role('button', name='Hide pairing code').click()
                        self.assertEqual(await pairing.get_attribute('type'), 'password')
                        self.assertEqual(await pairing.input_value(), CODE)
                        await page.get_by_role('button', name='Connect WebRTC Relay').click()
                        await page.wait_for_function('captureResult!==null')
                        result=await page.evaluate('captureResult')
                        self.assertEqual(result[:2],[640,480])
                        self.assertGreater(result[2],240)
                        self.assertLess(result[3],10)
                        self.assertTrue(await page.evaluate("localStorage.getItem('tomb-world-webrtc-active')==='1'"))
                        self.assertEqual(await page.evaluate("localStorage.getItem('tomb-world-webrtc-hostname')"),'jr-mini-pc')
                        # Reload: the original PWA storage is retained and Recon can request a frame
                        # without opening settings or clicking Connect.
                        await page.reload()
                        await page.add_script_tag(path=str(ROOT/'camera-webrtc.js'))
                        await page.evaluate('''url=>{const Original=TombWorldWebRTC.Relay;TombWorldWebRTC.Relay=class extends Original{constructor(code,options={}){super(code,{...options,broker:url});}};document.body.innerHTML='<div id="host"></div>';}''',url)
                        await page.add_style_tag(path=str(ROOT/'battlefield-recon.css'))
                        await page.add_script_tag(path=str(ROOT/'camera-feed.js'))
                        self.assertTrue(await page.evaluate('TombWorldCamera.isWebRTC()'))
                        self.assertEqual(await page.evaluate('''async()=>{const c=await TombWorldCamera.frame();return [c.width,c.height];}'''),[640,480])
                        await page.evaluate('''()=>{TombWorldCamera.settings(document.querySelector('#host'),()=>{}).open=true;}''')
                        self.assertEqual(await page.get_by_label('PC relay name').input_value(),'jr-mini-pc')
                        self.assertEqual(await page.locator('input[type=password]').input_value(),CODE)
                        await page.get_by_role('button', name='Show pairing code').click()
                        self.assertEqual(await page.get_by_label('Windows relay pairing code').input_value(),CODE)
                        await page.locator('.rt-camera-settings summary').click()
                        await page.wait_for_function("document.querySelector('.rt-camera-pairing input').type==='password'")
                        await page.locator('.rt-camera-settings summary').click()
                        self.assertEqual(await page.get_by_label('Windows relay pairing code').input_value(),CODE)
                        # Migrate the old code-only PWA storage, without re-entering the code.
                        await page.evaluate("localStorage.removeItem('tomb-world-webrtc-hostname')")
                        await page.reload()
                        await page.add_script_tag(path=str(ROOT/'camera-webrtc.js'))
                        await page.evaluate('''url=>{const Original=TombWorldWebRTC.Relay;TombWorldWebRTC.Relay=class extends Original{constructor(code,options={}){super(code,{...options,broker:url});}};}''',url)
                        await page.add_script_tag(path=str(ROOT/'camera-feed.js'))
                        self.assertTrue(await page.evaluate('TombWorldCamera.isWebRTC()'))
                        self.assertEqual(await page.evaluate("localStorage.getItem('tomb-world-webrtc-hostname')"),'JR-Mini-PC')
                        self.assertEqual(await page.evaluate('''async()=>{const c=await TombWorldCamera.frame();return [c.width,c.height];}'''),[640,480])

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
                answer = relay.unseal(service.cipher, 'ANSWER', service.peer, client_id, relay.signaling_box(m['payload'], 'answer'))
                await client.setRemoteDescription(RTCSessionDescription(sdp=answer['sdp'], type='answer'))
        import time
        try:
            await client.setLocalDescription(await client.createOffer())
            public = RTCPeerConnection(RTCConfiguration(iceServers=[]))
            public.createDataChannel('tws-camera')
            handshake = (await public.createOffer()).sdp
            await public.close()
            offer = relay.seal(service.cipher, 'OFFER', client_id, service.peer,
                               {'session':session, 'handshake':handshake, 'time':time.time()*1000, 'sdp':client.localDescription.sdp})
            await service.offer(Socket(), {'src':client_id,'payload':{'connectionId':session,'sdp':relay.signaling_description('offer', offer, handshake)}})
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

    def test_config_upgrade(self):
        with tempfile.TemporaryDirectory() as tmp:
            config_path = Path(tmp)/'relay-config.json'
            old = {'url':relay.DEFAULT_CAMERA,'mac':'001122334455','code':CODE}
            config_path.write_text(json.dumps(old))
            with patch.object(relay, 'ROOT', Path(tmp)), patch.object(sys, 'argv', ['relay.py','--show-code']), contextlib.redirect_stdout(io.StringIO()) as out:
                relay.main()
                relay.main()
            upgraded = json.loads(config_path.read_text())
            self.assertEqual(upgraded, {**old, 'hostname':'JR-Mini-PC'})
            self.assertIn('Relay PC name: JR-Mini-PC', out.getvalue())
            with patch.object(relay,'ROOT',Path(tmp)), patch.object(sys,'argv',['relay.py','--configure']), patch('builtins.input',side_effect=['Other-PC','','']), contextlib.redirect_stdout(io.StringIO()):
                relay.main()
            self.assertEqual(json.loads(config_path.read_text()),{**old,'hostname':'Other-PC'})
            with patch.object(relay,'ROOT',Path(tmp)), patch.object(sys,'argv',['relay.py','--reset-code']), contextlib.redirect_stdout(io.StringIO()):
                relay.main()
            reset = json.loads(config_path.read_text())
            self.assertEqual(reset['hostname'],'Other-PC')
            self.assertNotEqual(reset['code'], CODE)
            self.assertRegex(reset['code'], r'^[a-f0-9]{32}$')

    def test_auth_and_camera_validation(self):
        peer, cipher = relay.identity(CODE)
        box = relay.seal(cipher, 'OFFER', 'sender', peer, {'sdp':'abc'})
        self.assertEqual(relay.unseal(cipher, 'OFFER', 'sender', peer, box), {'sdp':'abc'})
        desc = relay.signaling_description('offer', box, 'v=0')
        self.assertEqual(relay.signaling_box({'sdp':desc}, 'offer'), box)
        for malformed in ({'box':box}, {'sdp':{'type':'answer','sdp':desc['sdp']}}, {'sdp':{'type':'offer','sdp':desc['sdp']+desc['sdp']}}, {'sdp':{'type':'offer','sdp':'v=0'}}):
            with self.assertRaises((KeyError, ValueError)):
                relay.signaling_box(malformed, 'offer')
        with self.assertRaises(Exception):
            relay.unseal(cipher, 'OFFER', 'different', peer, box)
        with self.assertRaises(Exception):
            relay.unseal(relay.identity('a'*32)[1], 'OFFER', 'sender', peer, box)
        for url in ('https://192.168.1.10:8080/', 'http://u:p@192.168.1.10:8080/', 'http://192.168.1.10:0/'):
            with self.assertRaises(ValueError):
                relay.target(url)
        for hostname in ('', '-bad', 'bad-', 'bad.name', 'bad name', 'a'*64, None):
            with self.assertRaises(ValueError):
                relay.normalize_hostname(hostname)
        self.assertEqual(relay.normalize_hostname(' JR-Mini-PC '), 'JR-Mini-PC')
        self.assertEqual(relay.target('192.168.1.10').query, 'action=snapshot&n=21')
        self.assertEqual(relay.target('http://192.168.1.10:80/jpeg').port, 80)
        self.assertEqual(relay.target('http://192.168.1.10:8888/mjpeg').port, 8888)
        with self.assertRaises(ValueError):
            relay.resolve('127.0.0.1')

if __name__ == '__main__':
    unittest.main()
