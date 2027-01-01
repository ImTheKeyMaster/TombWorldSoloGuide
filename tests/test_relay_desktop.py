"""Desktop configuration, lifecycle, and idle regression tests (no physical camera)."""
import asyncio
import json
import io
import email.message
import queue
import sys
import tempfile
import threading
import time
import unittest
from unittest.mock import patch, MagicMock
from PIL import Image
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "tools/webrtc-relay/desktop"), str(ROOT / "tools/webrtc-relay")]
import controller
import relay
import usb_camera

CODE = "0123456789abcdef0123456789abcdef"

class DesktopTests(unittest.TestCase):
    def test_mac_only_restart_and_address_change(self):
        mac = "001122334455"
        ip = "192.168.1.43"
        events = []
        with tempfile.TemporaryDirectory() as folder, patch.object(relay, "sys", platform="win32"), \
             patch.object(relay, "ping"), patch.object(relay, "neighbors") as neighbors, \
             patch.object(relay, "resolve", return_value="192.168.1.85") as resolve:
            with self.assertRaisesRegex(ValueError, "IPEVO"):
                controller.validated_config(dict(mac=mac, code=CODE))
            cfg = controller.save_config(dict(source="ipevo", mac="00:11:22:33:44:55", code=CODE), folder)
            self.assertEqual(cfg["url"], "")
            camera = controller.make_camera(controller.load_config(folder), emit=lambda *e: events.append(e))
            jpeg = b"\xff\xd8frame\xff\xd9"
            with patch.object(camera.opener, "open") as op:
                response = op.return_value.__enter__.return_value
                response.headers.get_content_type.return_value = "image/jpeg"
                response.read.return_value = jpeg
                neighbors.side_effect = [{}, {ip: mac}, {ip: mac}]
                self.assertEqual(camera.snapshot(), jpeg)
                self.assertEqual(op.call_args.args[0].full_url, "http://192.168.1.43:8080/?action=snapshot&n=21")
                neighbors.side_effect = None
                neighbors.return_value = {ip: "002233445566", "192.168.1.55": mac}
                self.assertEqual(camera.snapshot(), jpeg)
                self.assertEqual(camera.last_ip, "192.168.1.55")
                self.assertEqual(resolve.call_count, 1)
                neighbors.return_value = {ip: "002233445566"}
                with self.assertRaisesRegex(RuntimeError, "MAC not found"):
                    camera.snapshot()
                self.assertEqual(op.call_count, 2)
            self.assertFalse(events)
            self.assertEqual(controller.load_config(folder), cfg)
            for bad in ("", "ff:ff:ff:ff:ff:ff", "000000000000", "abc"):
                with self.assertRaises(ValueError):
                    controller.validated_config(dict(cfg, mac=bad))

    def test_migration_and_validation(self):
        old = {"url": "192.168.1.42", "mac": "01:02:03:04:05:06", "code": CODE, "future": True}
        with tempfile.TemporaryDirectory() as folder:
            directory = Path(folder)
            path = directory / "relay-config.json"
            self.assertIsNone(controller.load_config(directory))
            path.write_text(json.dumps(old))
            actual = controller.load_config(directory)
            self.assertEqual(actual, {**old, "hostname": "JR-Mini-PC"})
            result = controller.save_config({**actual, "hostname": "Other-PC"}, directory)
            self.assertEqual(controller.load_config(directory), result)
            self.assertEqual(result["code"], CODE)
            before = path.read_bytes()
            for invalid in ({**result, "code": "bad"}, {**result, "url": "https://example.test/"}):
                with self.assertRaises(ValueError):
                    controller.save_config(invalid, directory)
                self.assertEqual(path.read_bytes(), before)
            path.write_text("{badjson")
            with self.assertRaises(ValueError):
                controller.load_config(directory)
            self.assertEqual(path.read_text(), "{badjson")
            self.assertRegex(controller.new_config()["code"], r"^[0-9a-f]{32}$")

    def test_usb_settings_and_selection(self):
        original = controller.new_config()
        with tempfile.TemporaryDirectory() as directory:
            usb = controller.save_config({**original, "source":"usb", "device":"USB Document Camera", "resolution":"1920x1080"}, directory)
            self.assertEqual(controller.load_config(directory), usb)
            self.assertEqual(usb["code"], original["code"])
            self.assertEqual(usb["url"], original["url"])
            self.assertIsInstance(controller.make_camera(usb), usb_camera.USBCamera)
            for bad in ({"device":""}, {"resolution":"99x99"}, {"device":"camera:audio=mic"}):
                with self.assertRaises(ValueError):
                    controller.save_config({**usb, **bad}, directory)
                self.assertEqual(controller.load_config(directory), usb)
            self.assertIsInstance(controller.make_camera({**usb,"source":"network"}), relay.Camera)
        logs=[(32,'dshow', '"Webcam" (video)\n'), (32,'dshow','"Mic" (audio)\n'),
              (32,'dshow','DirectShow video devices\n'), (32,'dshow','"Document camera"\n'),
              (32,'dshow','DirectShow audio devices\n'), (32,'dshow','"Mic 2"\n')]
        self.assertEqual(usb_camera.parse_devices(logs), ['Webcam', 'Document camera'])

    def test_usb_on_demand_encodes_and_releases_camera(self):
        import av
        frame=MagicMock()
        frame.to_image.return_value=Image.new('RGB', (32,24), 'green')
        source=MagicMock()
        source.__enter__.return_value=source
        source.decode.return_value=iter([frame])
        camera=usb_camera.USBCamera('My USB camera','1920x1080')
        with patch.object(av,'open',return_value=source) as open_camera:
            open_camera.assert_not_called()
            jpeg=camera.snapshot()
            with Image.open(io.BytesIO(jpeg)) as image:
                self.assertEqual(image.size,(32,24))
                self.assertEqual(image.format,'JPEG')
            self.assertEqual(open_camera.call_args.args,('video=My USB camera',))
            self.assertEqual(open_camera.call_args.kwargs['options']['video_size'],'1920x1080')
            source.__exit__.assert_called_once()
        with patch.object(av,'open',side_effect=av.FFmpegError(1,'test failure')):
            with self.assertRaisesRegex(RuntimeError,'Cannot capture'):
                camera.snapshot()
        self.assertFalse(usb_camera.CAPTURE_LOCK.locked())

    def test_network_camera_jpeg_and_mjpeg_on_custom_ports(self):
        class Response(io.BytesIO):
            def __init__(self,data,content_type):
                super().__init__(data)
                self.headers=email.message.Message()
                self.headers['Content-Type']=content_type
        jpeg=b'\xff\xd8example-frame\xff\xd9'
        for port, data, mime in [(80,jpeg,'image/jpeg'), (8888,b'--frame\r\nContent-Type: image/jpeg\r\n\r\n'+jpeg+b'\r\n--frame', 'multipart/x-mixed-replace; boundary=frame')]:
            camera=relay.Camera(f'http://192.168.1.40:{port}/feed')
            with patch.object(camera.opener,'open',return_value=Response(data,mime)) as open_feed, patch.object(relay,'resolve',return_value='192.168.1.40') as resolve:
                self.assertEqual(camera.snapshot(),jpeg)
                self.assertEqual(open_feed.call_args.args[0].full_url,f'http://192.168.1.40:{port}/feed')
                resolve.assert_called_once_with('192.168.1.40',port)
        for data,mime in [(b'not jpeg','text/html'), (b'\xff\xd8broken','multipart/x-mixed-replace')]:
            camera=relay.Camera('http://192.168.1.40:80/feed')
            with patch.object(camera.opener,'open',return_value=Response(data,mime)):
                with self.assertRaises(ValueError):
                    camera.read('192.168.1.40')
        # A redirected or public target must never be fetched.
        with self.assertRaises(ValueError):
            relay.Camera('http://192.168.1.40/feed').read('8.8.8.8')
        self.assertEqual(relay.target('192.168.1.40').port,8080)

    def test_mac_rediscovery_test_and_gameplay(self):
        old, new = '192.168.1.10', '192.168.1.36'
        mac = '00:11:22:33:44:55'
        raw = mac.replace(':', '')
        for testing, url in [(True, f'http://{old}:8080/?action=snapshot&n=21'),
                             (False, old), (False, f'http://{old}/feed?ref={old}')]:
            with self.subTest(url=url), tempfile.TemporaryDirectory() as folder:
                saved = controller.save_config(dict(url=url, mac='' if testing else mac,
                                                     code=CODE, future=True), folder)
                fields = dict(saved, mac=mac, hostname='Unsaved-PC')
                events = []
                def emit(kind, value):
                    events.append((kind, value))
                def response(*args, **kwargs):
                    stream = io.BytesIO(b'\xff\xd8frame\xff\xd9')
                    stream.headers = email.message.Message()
                    stream.headers['Content-Type'] = 'image/jpeg'
                    return stream
                with patch.object(sys, 'platform', 'win32'), patch.object(relay, 'ping'), \
                     patch.object(relay, 'neighbors', return_value={new:raw}), \
                     patch.object(relay, 'resolve', side_effect=lambda host, port: host), \
                     patch('urllib.request.build_opener', return_value=MagicMock(open=response)):
                    if testing:
                        controller.test_camera(fields, emit)
                    else:
                        camera = controller.make_camera(saved, emit=emit)
                        camera.snapshot()
                        camera.snapshot()
                        self.assertEqual(camera.url.hostname, new)
                updated = url.replace(old, new, 1)
                self.assertEqual(events, [('rediscovered', (url, updated, raw))])
                result, display, log = controller.apply_discovery(
                    saved, fields, events[0][1], folder, testing=testing)
                self.assertTrue(display)
                self.assertIn(f'{old} to {new}', log)
                self.assertEqual(result, dict(saved, mac=mac, url=updated))
                self.assertEqual(controller.load_config(folder), result)
                self.assertEqual(controller.apply_discovery(result, dict(result, url=updated),
                                 events[0][1], folder), (result, False, None))

    def test_discovery_rejects_mismatch_and_preserves_edits(self):
        events = []
        old, new = '192.168.1.10', '192.168.1.36'
        mac = '001122334455'
        with tempfile.TemporaryDirectory() as folder:
            saved = controller.save_config(dict(url=old, mac=mac, code=CODE), folder)
            camera = controller.make_camera(saved, emit=lambda *args: events.append(args))
            with patch.object(sys, 'platform', 'win32'), patch.object(relay, 'neighbors', return_value={}), \
                 patch.object(camera.opener, 'open') as op:
                op.return_value.__enter__.return_value.headers.get_content_type.return_value = 'image/jpeg'
                op.return_value.__enter__.return_value.read.return_value = b'\xff\xd8frame\xff\xd9'
                with self.assertRaisesRegex(ValueError, 'MAC'):
                    camera.read(new)
            self.assertEqual(events, [])
            change = (old, new, mac)
            fields = dict(saved, url='192.168.1.44')
            self.assertEqual(controller.apply_discovery(saved, fields, change, folder, testing=True),
                             (saved, False, None))
            self.assertEqual(controller.load_config(folder), saved)
            result, display, _ = controller.apply_discovery(saved, fields, change, folder)
            self.assertFalse(display)
            self.assertEqual(result['url'], new)
            with self.assertRaises(ValueError):
                controller.apply_discovery(saved, saved, change, folder)

    def test_controller_starts_and_stops_without_polling_camera(self):
        events = queue.Queue()
        started, closed = threading.Event(), threading.Event()
        class Camera:
            def __init__(self, url, mac):
                self.requests = 0
            def snapshot(self):
                self.requests += 1
                raise AssertionError("Idle camera should not be called")
        instances = []
        class Service:
            def __init__(self, code, camera, hostname):
                self.code, self.camera, self.hostname = code, camera, hostname
                instances.append(self)
            async def run(self):
                try:
                    started.set()
                    await asyncio.Event().wait()
                finally:
                    closed.set()
        c = controller.RelayController(lambda kind,value: events.put((kind,value)), Service, Camera)
        cfg = {"hostname":"JR-Mini-PC", "code":CODE, "url":"192.168.1.42", "mac":""}
        self.assertTrue(c.start(cfg))
        self.assertTrue(started.wait(2))
        self.assertFalse(c.start(cfg))
        self.assertTrue(c.running)
        time.sleep(.15)
        self.assertEqual(instances[0].camera.requests, 0)
        c.stop()
        c.thread.join(4)
        self.assertFalse(c.running)
        self.assertTrue(closed.is_set())
        self.assertIn(("stopped","Paused"), list(events.queue))
        started.clear()
        closed.clear()
        self.assertTrue(c.start(cfg))
        self.assertTrue(started.wait(2))
        c.stop()
        c.thread.join(4)
        self.assertFalse(c.running)
        # A quick start/stop must not leave behind an orphan event loop.
        self.assertTrue(c.start(cfg))
        c.stop()
        c.thread.join(4)
        self.assertFalse(c.running)

    def test_real_relay_worker_signals_without_camera_polling(self):
        import websockets
        config = {"hostname":"JR-Mini-PC", "code":CODE, "url":"192.168.1.42", "mac":""}
        class Camera:
            def __init__(self,url,mac): self.requests=0
            def snapshot(self): self.requests+=1; raise AssertionError("Idle capture")
        async def check():
            connected=asyncio.Event()
            async def broker(ws):
                await ws.send(json.dumps({"type":"OPEN"}))
                connected.set()
                await ws.wait_closed()
            async with websockets.serve(broker,"127.0.0.1",0) as server:
                endpoint=f"ws://127.0.0.1:{server.sockets[0].getsockname()[1]}"
                instances=[]
                def factory(code,camera,hostname):
                    worker=relay.Relay(code,camera,endpoint,hostname)
                    instances.append(worker)
                    return worker
                c=controller.RelayController(lambda *_: None,factory,Camera)
                self.assertTrue(c.start(config))
                try:
                    await asyncio.wait_for(connected.wait(),5)
                    await asyncio.sleep(.15)
                    self.assertEqual(instances[0].camera.requests,0)
                finally:
                    c.stop()
                    await asyncio.to_thread(c.thread.join,5)
                self.assertFalse(c.running)
        asyncio.run(check())

if __name__ == "__main__":
    unittest.main()
