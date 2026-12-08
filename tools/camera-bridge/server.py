"""Local, same-origin IPEVO snapshot bridge. Python 3 standard library only."""
import argparse
import os
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import (HTTPBasicAuthHandler, HTTPDigestAuthHandler,
                            HTTPPasswordMgrWithDefaultRealm, HTTPRedirectHandler,
                            ProxyHandler, Request, build_opener)

ROOT = Path(__file__).resolve().parents[2]
LIMIT = 8 * 1024 * 1024
LOCK = threading.Lock()


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def camera_opener(url, user=None, password=None):
    manager = HTTPPasswordMgrWithDefaultRealm()
    manager.add_password(None, url, user or '', password or '')
    return build_opener(ProxyHandler({}), NoRedirect(),
                        HTTPBasicAuthHandler(manager), HTTPDigestAuthHandler(manager))


def snapshot(url, opener):
    """Extract one fresh JPEG from a snapshot or multipart MJPEG response."""
    deadline = time.monotonic() + 5
    with opener.open(Request(url, headers={'Cache-Control': 'no-cache',
                                          'Accept': 'image/jpeg, multipart/x-mixed-replace'}), timeout=4) as res:
        if res.headers.get_content_type() not in ('image/jpeg', 'image/jpg', 'multipart/x-mixed-replace'):
            raise ValueError('Expected a JPEG snapshot or MJPEG stream, not a login/Live-View page')
        data = bytearray()
        while len(data) < LIMIT and time.monotonic() < deadline:
            chunk = res.read1(min(32768, LIMIT-len(data)))
            if not chunk:
                break
            data.extend(chunk)
            start = data.find(b'\xff\xd8')
            if start >= 0:
                end = data.find(b'\xff\xd9', start+2)
                if end >= 0:
                    return bytes(data[start:end+2])
    raise ValueError('No complete JPEG in camera response')


class Handler(SimpleHTTPRequestHandler):
    # Do not serve repository internals, config, or source tools over LAN.
    def permitted(self):
        path = Path(self.translate_path(urlsplit(self.path).path)).resolve()
        if not path.is_relative_to(ROOT):
            return False
        rel = path.relative_to(ROOT)
        if not rel.parts:
            return True
        if rel.parts[0] in ('Assets', 'Missions', 'Player_Operatives'):
            return path.is_file() and not any(p.startswith('.') for p in rel.parts)
        return len(rel.parts) == 1 and path.is_file() and path.suffix in (
            '.html', '.js', '.css', '.webmanifest', '.json')

    def list_directory(self, path):
        self.send_error(404)
        return None

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()

    def do_HEAD(self):
        if not self.permitted():
            self.send_error(404)
            return
        super().do_HEAD()

    def do_GET(self):
        if urlsplit(self.path).path == '/api/camera/frame':
            try:
                if not LOCK.acquire(blocking=False):
                    self.send_error(503, 'Camera busy')
                    return
                try:
                    frame = snapshot(self.server.camera_url, self.server.camera_opener)
                finally:
                    LOCK.release()
                self.send_response(200)
                self.send_header('Content-Type', 'image/jpeg')
                self.send_header('Content-Length', str(len(frame)))
                self.end_headers()
                self.wfile.write(frame)
            except (OSError, ValueError, HTTPError):
                self.send_error(502, 'Camera unavailable: verify the stream URL and credentials')
            return
        if not self.permitted():
            self.send_error(404)
            return
        super().do_GET()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', required=True, help='Direct HTTP(S) JPEG or MJPEG URL from the camera')
    parser.add_argument('--bind', default='127.0.0.1', help='Use the computer LAN address for iPhone access')
    parser.add_argument('--port', type=int, default=8765)
    parser.add_argument('--probe', action='store_true', help='Verify camera source without starting the server')
    args = parser.parse_args()
    url = urlsplit(args.source)
    if url.scheme not in ('http', 'https') or not url.hostname or url.username or url.password:
        parser.error('Provide an HTTP(S) source URL without embedded credentials')
    opener = camera_opener(args.source, os.environ.get('IPEVO_USER'), os.environ.get('IPEVO_PASSWORD'))
    if args.probe:
        print(f'Camera returned a complete JPEG ({len(snapshot(args.source, opener))} bytes).')
        return
    server = ThreadingHTTPServer((args.bind, args.port), partial(Handler, directory=str(ROOT)))
    server.camera_url, server.camera_opener = args.source, opener
    print(f'Open Tomb World at http://{args.bind}:{args.port}/ on the same trusted network.')
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
