"""Desktop configuration, lifecycle, and idle regression tests (no physical camera)."""
import asyncio
import json
import queue
import sys
import tempfile
import threading
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "tools/webrtc-relay/desktop"), str(ROOT / "tools/webrtc-relay")]
import controller
import relay

CODE = "0123456789abcdef0123456789abcdef"

class DesktopTests(unittest.TestCase):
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
