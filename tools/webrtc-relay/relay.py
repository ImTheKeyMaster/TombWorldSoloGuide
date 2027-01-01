"""On-demand native WebRTC JPEG relay. No HTTP listener, STUN, TURN or video encoding."""
import argparse
import asyncio
import base64
import hashlib
import ipaddress
import json
import re
import secrets
import socket
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import websockets
from aiortc import RTCConfiguration, RTCPeerConnection, RTCSessionDescription
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ROOT = Path(__file__).resolve().parent
BROKER = 'wss://0.peerjs.com/peerjs'
MAX_FRAME = 12 * 1024 * 1024
DEFAULT_HOSTNAME = 'JR-Mini-PC'
DEFAULT_CAMERA = 'http://192.168.1.10:8080/?action=snapshot&n=21'
PRIVATE = tuple(ipaddress.ip_network(x) for x in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'))

def log(message):
    print(time.strftime('%H:%M:%S'), message, flush=True)

def normalize_hostname(value):
    if not isinstance(value, str) or not re.fullmatch(r'[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?', value.strip()):
        raise ValueError('Enter a relay name with letters, numbers and hyphens (1-63 characters).')
    return value.strip()


def identity(code):
    if not re.fullmatch(r'[a-f0-9]{32}', code):
        raise ValueError('Invalid pairing code')
    peer = 'tws-' + hashlib.sha256(('tws-rtc-id:' + code).encode()).hexdigest()[:40]
    key = hashlib.sha256(('tws-rtc-key:' + code).encode()).digest()
    return peer, AESGCM(key)

def seal(cipher, typ, src, dst, obj):
    iv = secrets.token_bytes(12)
    data = cipher.encrypt(iv, json.dumps(obj).encode(), f'{typ}:{src}:{dst}'.encode())
    return {'iv': base64.b64encode(iv).decode(), 'data': base64.b64encode(data).decode()}

def unseal(cipher, typ, src, dst, box):
    if len(box['data']) > 60000:
        raise ValueError('Oversized signaling')
    data = cipher.decrypt(base64.b64decode(box['iv'], validate=True),
                          base64.b64decode(box['data'], validate=True),
                          f'{typ}:{src}:{dst}'.encode())
    return json.loads(data)

async def signaling_answer(handshake):
    # Only parse the authenticated, candidate-free offer. Never connect this
    # disposable negotiation or expose the camera transport's credentials.
    if (not isinstance(handshake, str) or len(handshake) > 8192 or
            'a=candidate:' in handshake or
            [line.split()[0] for line in handshake.splitlines() if line.startswith('m=')] != ['m=application']):
        raise ValueError('Invalid signaling offer')
    pc = RTCPeerConnection(RTCConfiguration(iceServers=[]))
    try:
        await pc.setRemoteDescription(RTCSessionDescription(sdp=handshake, type='offer'))
        return (await pc.createAnswer()).sdp
    finally:
        await pc.close()


def signaling_description(typ, box, handshake):
    return {'type': typ, 'sdp': handshake.rstrip() + '\r\n' +
            f"a=x-tws-encrypted:{box['iv']}.{box['data']}\r\n"}

def signaling_box(payload, typ):
    description = payload['sdp']
    sdp = description['sdp']
    if description['type'] != typ or not isinstance(sdp, str) or len(sdp) > 61000:
        raise ValueError('Invalid signaling description')
    lines = [line for line in sdp.splitlines() if line.startswith('a=x-tws-encrypted:')]
    match = re.fullmatch(r'a=x-tws-encrypted:([A-Za-z0-9+/]{16})\.([A-Za-z0-9+/]+={0,2})', lines[0]) if len(lines) == 1 else None
    if not match or len(match[2]) > 60000:
        raise ValueError('Invalid encrypted signaling')
    return {'iv': match[1], 'data': match[2]}

def private(ip):
    addr = ipaddress.IPv4Address(ip)
    return any(addr in net for net in PRIVATE)

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def target(value):
    if '://' not in value:
        value = f'http://{value}:8080/?action=snapshot&n=21'
    u = urllib.parse.urlsplit(value)
    if u.scheme != 'http' or not u.hostname or u.username or u.password or u.fragment or ':' in u.hostname or u.port == 0:
        raise ValueError('Enter a private camera IP/hostname or full HTTP JPEG/MJPEG URL without credentials.')
    return u

def resolve(host, port=8080):
    ips = {r[4][0] for r in socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM)}
    if len(ips) != 1 or not all(private(ip) for ip in ips):
        raise ValueError('Camera must resolve to one private IPv4 address.')
    return ips.pop()

def neighbors():
    if sys.platform != 'win32':
        return {}
    result = subprocess.run(['arp', '-a'], capture_output=True, text=True, timeout=3,
                            creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    return {ip: mac.replace('-', '').lower() for ip, mac in
            re.findall(r'(?m)^\s*(\d+\.\d+\.\d+\.\d+)\s+([0-9a-fA-F-]{17})\s', result.stdout)}

def ping(ip):
    try:
        subprocess.run(['ping', '-n', '1', '-w', '250', str(ip)], stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, timeout=1.2,
                       creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
    except (OSError, subprocess.TimeoutExpired):
        pass

def stream_jpeg(response):
    """Read one complete JPEG from an HTTP MJPEG response, never buffer video."""
    deadline = time.monotonic() + 3
    data = bytearray()
    start = -1
    end_scan = 0
    while len(data) < MAX_FRAME and time.monotonic() < deadline:
        chunk = response.read1(min(65536, MAX_FRAME - len(data)))
        if not chunk:
            break
        data.extend(chunk)
        if start < 0:
            start = data.find(b'\xff\xd8', end_scan)
        if start >= 0:
            end = data.find(b'\xff\xd9', max(start + 2, end_scan))
            if end >= 0:
                return bytes(data[start:end + 2])
        end_scan = max(0, len(data) - 1)
    raise ValueError('No complete JPEG found in camera stream.')

class Camera:
    def __init__(self, url, mac=''):
        self.url = target(url) if url else None
        self.mac = re.sub(r'[^a-fA-F0-9]', '', mac).lower()
        if self.mac and len(self.mac) != 12:
            raise ValueError('MAC address must have 12 hex digits.')
        if self.url is None:
            if not self.mac or self.mac == '0' * 12 or int(self.mac[:2], 16) & 1:
                raise ValueError('Enter a camera address or a valid unicast camera MAC.')
            if sys.platform != 'win32':
                raise ValueError('MAC-only camera discovery requires Windows.')
        self.last_ip = None
        self.last_scan = float("-inf")
        self.opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())

    def read(self, ip):
        if not private(ip):
            raise ValueError('Camera address must be private.')
        u = self.url or target(ip)
        # Pin the resolved address, never follow redirects or accept client-supplied URLs.
        url = urllib.parse.urlunsplit(('http', f'{ip}:{u.port or 80}', u.path or '/', u.query, ''))
        with self.opener.open(urllib.request.Request(url, headers={'Cache-Control': 'no-cache'}), timeout=3) as response:
            content_type = response.headers.get_content_type()
            if content_type in ('image/jpeg', 'image/jpg'):
                data = response.read(MAX_FRAME + 1)
            elif content_type == 'multipart/x-mixed-replace':
                data = stream_jpeg(response)
            else:
                raise ValueError('Camera did not return JPEG or MJPEG. Check feed URL.')
        if len(data) > MAX_FRAME or not data.startswith(b'\xff\xd8') or not data.endswith(b'\xff\xd9'):
            raise ValueError('Incomplete or oversized camera JPEG.')
        if self.mac and sys.platform == 'win32' and neighbors().get(ip) != self.mac:
            raise ValueError('Camera MAC does not match configured device.')
        self.last_ip = ip
        return data

    def snapshot(self):
        try:
            configured = resolve(self.url.hostname, self.url.port or 80) if self.url else None
        except (OSError, ValueError):
            configured = None
        seen = set()
        for ip in [self.last_ip, configured] + [i for i, m in neighbors().items() if self.mac and m == self.mac]:
            if not ip or ip in seen or not private(ip):
                continue
            seen.add(ip)
            if self.mac and sys.platform == 'win32':
                ping(ip)
                if neighbors().get(ip) != self.mac:
                    continue
            try:
                return self.read(ip)
            except (OSError, ValueError) as exc:
                if self.url is None:
                    raise RuntimeError(f'Camera found at {ip}, but the iZiggi snapshot failed: {exc}') from exc
        # With no URL, use the PC's private LAN only as a discovery hint.
        # Never use the PC or the preset camera address as the image source.
        if self.url is None:
            try:
                configured = resolve(socket.gethostname())
            except (OSError, ValueError) as exc:
                raise RuntimeError('Cannot identify one private LAN. Enter the camera IP alongside its MAC.') from exc
        if self.mac and configured and sys.platform == 'win32' and time.monotonic() - self.last_scan > 60:
            self.last_scan = time.monotonic()
            log('Looking for the configured camera MAC on the private LAN.')
            subnet = ipaddress.ip_network(configured + '/24', strict=False)
            with ThreadPoolExecutor(max_workers=32) as pool:
                list(pool.map(ping, subnet.hosts()))
            for ip, mac in neighbors().items():
                if mac == self.mac and private(ip):
                    return self.read(ip)
        if self.url is None:
            raise RuntimeError('Camera MAC not found on this LAN. Check the Wi-Fi MAC and network, or add the camera IP.')
        raise RuntimeError('Camera unreachable or identity mismatch. Check power, Wi-Fi, camera IP and MAC in setup.')

class Relay:
    def __init__(self, code, camera, broker=BROKER, hostname=DEFAULT_HOSTNAME):
        self.hostname = normalize_hostname(hostname)
        self.peer, self.cipher = identity(code)
        self.camera, self.broker = camera, broker
        self.token = secrets.token_hex(16)
        self.sessions = {}
        self.replays = {}
        self.camera_lock = asyncio.Lock()
        self.ready = asyncio.Event()

    async def close_session(self, session):
        item = self.sessions.pop(session, None)
        if item:
            await item['pc'].close()

    async def offer(self, ws, msg):
        src = msg.get('src', '')
        if not re.fullmatch(r'tws-client-[a-f0-9]{32}', src):
            return
        try:
            offer = unseal(self.cipher, 'OFFER', src, self.peer, signaling_box(msg['payload'], 'offer'))
            session = offer['session']
            now = time.time()
            self.replays = {k: t for k, t in self.replays.items() if now - t < 120}
            if (not re.fullmatch(r'[a-f0-9]{32}', session) or session != msg['payload']['connectionId']
                or abs(now - offer['time']/1000) > 60 or session in self.replays
                or len(self.sessions) >= 4 or len(self.replays) >= 128):
                return
            if not isinstance(offer['sdp'], str) or len(offer['sdp']) > 40000:
                return
            # Only data channels are supported. Reject media and external ICE relay candidates.
            if any(not line.startswith('m=application ') for line in offer['sdp'].splitlines() if line.startswith('m=')):
                return
        except Exception:
            return
        try:
            handshake = await signaling_answer(offer.get('handshake'))
        except Exception:
            log('Unsupported signaling offer. Update the Battle Guide to 11.4.5 or later.')
            return
        self.replays[session] = now
        # The friendly hostname is inside the authenticated envelope, never the
        # public broker identifier. Old clients can still authenticate by code.
        if 'hostname' in offer:
            try:
                matches = normalize_hostname(offer['hostname']).lower() == self.hostname.lower()
            except ValueError:
                matches = False
            if not matches:
                box = seal(self.cipher, 'ANSWER', self.peer, src, {'session': session, 'error': 'hostname'})
                await ws.send(json.dumps({'type': 'ANSWER', 'dst': src, 'payload': {'connectionId': session, 'type': 'data', 'sdp': signaling_description('answer', box, handshake)}}))
                return
        log('Authenticated connection request received.')
        pc = RTCPeerConnection(RTCConfiguration(iceServers=[]))
        item = {'pc': pc, 'last': time.monotonic(), 'busy': False}
        self.sessions[session] = item

        @pc.on('connectionstatechange')
        async def state():
            if pc.connectionState in ('failed', 'closed'):
                await self.close_session(session)

        @pc.on('datachannel')
        def channel_open(channel):
            if channel.label != 'tws-camera':
                channel.close()
                return

            @channel.on('close')
            def close():
                asyncio.create_task(self.close_session(session))

            @channel.on('message')
            def message(raw):
                if item['busy'] or not isinstance(raw, str) or len(raw) > 300:
                    return
                try:
                    m = json.loads(raw)
                    if m['type'] != 'frame' or not re.fullmatch(r'[a-f0-9]{32}', m['id']):
                        return
                except (ValueError, KeyError, TypeError):
                    return
                item['busy'] = True
                item['last'] = time.monotonic()
                asyncio.create_task(self.send_frame(channel, m['id'], item))

        try:
            await pc.setRemoteDescription(RTCSessionDescription(sdp=offer['sdp'], type='offer'))
            await pc.setLocalDescription(await pc.createAnswer())
            box = seal(self.cipher, 'ANSWER', self.peer, src, {'session': session, 'hostname': self.hostname, 'sdp': pc.localDescription.sdp})
            await ws.send(json.dumps({'type': 'ANSWER', 'dst': src, 'payload': {'connectionId': session, 'type': 'data', 'sdp': signaling_description('answer', box, handshake)}}))
            log('Relay answer sent; waiting for local WebRTC channel.')
        except Exception as exc:
            log(f'Connection setup failed: {type(exc).__name__}')
            await self.close_session(session)

    async def send_frame(self, channel, request, item):
        try:
            if self.camera_lock.locked():
                raise RuntimeError('Another camera request is active. Retry.')
            async with self.camera_lock:
                data = await asyncio.to_thread(self.camera.snapshot)
            if channel.readyState != 'open':
                return
            channel.send(json.dumps({'type': 'frame', 'id': request, 'size': len(data)}))
            start = time.monotonic()
            for offset in range(0, len(data), 16384):
                while channel.bufferedAmount > 256 * 1024:
                    if channel.readyState != 'open' or time.monotonic() - start > 10:
                        raise TimeoutError('Data channel stalled.')
                    await asyncio.sleep(.02)
                channel.send(data[offset:offset + 16384])
            log(f'JPEG sent ({len(data):,} bytes)')
        except Exception as exc:
            if channel.readyState == 'open':
                try:
                    channel.send(json.dumps({'type': 'error', 'id': request,
                                             'message': str(exc)[:250]}))
                except Exception:
                    pass
            log(f'Capture failed: {exc}')
        finally:
            item['busy'] = False
            item['last'] = time.monotonic()

    async def maintenance(self, ws):
        while True:
            await asyncio.sleep(5)
            await ws.send(json.dumps({'type': 'HEARTBEAT'}))
            for session, item in list(self.sessions.items()):
                if not item['busy'] and time.monotonic() - item['last'] > 45:
                    await self.close_session(session)

    async def run(self):
        delay = 2
        while True:
            task = None
            try:
                url = self.broker + '?' + urllib.parse.urlencode({'key': 'peerjs', 'id': self.peer,
                            'token': self.token, 'version': '1.5.5'})
                async with websockets.connect(url, open_timeout=10, max_size=100000) as ws:
                    async for raw in ws:
                        msg = json.loads(raw)
                        if msg.get('type') == 'OPEN':
                            log(f'{self.hostname} online. Waiting for game requests (camera idle).')
                            self.ready.set()
                            delay = 2
                            task = asyncio.create_task(self.maintenance(ws))
                        elif msg.get('type') == 'OFFER':
                            await self.offer(ws, msg)
                        elif msg.get('type') in ('ERROR', 'ID-TAKEN', 'INVALID-KEY'):
                            raise RuntimeError('Signaling registration rejected; check for a duplicate relay.')
                log(f'Signaling closed; reconnecting in {delay}s.')
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                log(f'Signaling disconnected: {type(exc).__name__}; reconnecting in {delay}s.')
            finally:
                self.ready.clear()
                if task:
                    task.cancel()
                    await asyncio.gather(task, return_exceptions=True)
                for session in list(self.sessions):
                    await self.close_session(session)
            await asyncio.sleep(delay)
            delay = min(delay * 2, 60)

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--configure', action='store_true')
    p.add_argument('--test', action='store_true')
    p.add_argument('--reset-code', action='store_true')
    p.add_argument('--show-code', action='store_true')
    args = p.parse_args()
    config_path = ROOT / 'relay-config.json'
    config = json.loads(config_path.read_text()) if config_path.exists() else {}
    if args.configure or not config:
        hostname = input(f'Relay PC name [{config.get("hostname", DEFAULT_HOSTNAME)}]: ').strip() or config.get('hostname', DEFAULT_HOSTNAME)
        config['hostname'] = normalize_hostname(hostname)
        url = input(f'Camera IP, hostname or snapshot URL [{config.get("url", DEFAULT_CAMERA)}]: ').strip() or config.get('url', DEFAULT_CAMERA)
        target(url)
        mac = input(f'Camera MAC (optional, for DHCP rediscovery) [{config.get("mac", "")}]: ').strip() or config.get('mac', '')
        Camera(url, mac)
        config.update(url=url, mac=mac)
    if args.reset_code or not config.get('code'):
        config['code'] = secrets.token_hex(16)
    config['hostname'] = normalize_hostname(config.get('hostname', DEFAULT_HOSTNAME))
    identity(config['code'])  # Reject malformed stored credentials, never replace silently.
    config_path.write_text(json.dumps(config, indent=2) + '\n')
    print('Relay PC name:', config['hostname'], flush=True)
    print('Pairing code (keep private):', '-'.join(config['code'][i:i+4] for i in range(0, 32, 4)), flush=True)
    if args.show_code:
        return
    if args.configure or args.reset_code:
        print('Configuration saved. Restart any running relay to apply changes.')
        return
    camera = Camera(config['url'], config.get('mac', ''))
    if args.test:
        print(f'Camera test successful: {len(camera.snapshot()):,} JPEG bytes.')
        return
    lock = None
    if sys.platform == 'win32':
        import msvcrt
        lock = open(ROOT / 'relay.lock', 'a+b')
        try:
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            print('Relay is already running. Use the existing window.')
            lock.close()
            return
    try:
        asyncio.run(Relay(config['code'], camera, hostname=config['hostname']).run())
    except KeyboardInterrupt:
        print('Relay stopped.')
    finally:
        if lock:
            lock.close()

if __name__ == '__main__':
    main()
