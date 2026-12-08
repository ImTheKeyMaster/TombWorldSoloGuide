"""Hardware-independent camera bridge checks with a synthetic HTTP camera."""
import importlib.util
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
import unittest

path = Path(__file__).resolve().parents[1] / "tools/camera-bridge/server.py"
spec = importlib.util.spec_from_file_location("camera_bridge", path)
bridge = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bridge)
JPEG = b"\xff\xd8test-frame\xff\xd9"

class FakeCamera(BaseHTTPRequestHandler):
    def do_GET(self):
        mode = self.path
        body = JPEG
        content = "image/jpeg"
        if mode == "/mjpeg":
            body = b"--frame\r\nContent-Type: image/jpeg\r\n\r\n" + JPEG + b"\r\n--frame\r\n"
            content = "multipart/x-mixed-replace; boundary=frame"
        elif mode == "/login":
            content, body = "text/html", b"<html>Login</html>"
        elif mode == "/broken":
            body = b"\xff\xd8incomplete"
        self.send_response(200)
        self.send_header("Content-Type", content)
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

class CameraBridgeTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), FakeCamera)
        cls.thread = Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()
        cls.url = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_jpeg_and_mjpeg(self):
        for route in ("/jpeg", "/mjpeg"):
            url = self.url + route
            self.assertEqual(bridge.snapshot(url, bridge.camera_opener(url)), JPEG)

    def test_reject_login_and_incomplete(self):
        for route in ("/login", "/broken"):
            url = self.url + route
            with self.assertRaises(ValueError):
                bridge.snapshot(url, bridge.camera_opener(url))

if __name__ == "__main__":
    unittest.main()
