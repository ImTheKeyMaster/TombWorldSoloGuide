"""On-demand Windows DirectShow capture using the relay's existing PyAV library."""
from __future__ import annotations

import io
import re
import threading
import time

import relay

RESOLUTIONS = ("1920x1080", "3840x2160", "1280x720", "Auto")
# Test/preview and game requests must not open a USB camera simultaneously.
CAPTURE_LOCK = threading.Lock()


def validate(device, resolution):
    device = str(device).strip()
    if not device or len(device) > 1024 or any(c in device for c in ('\x00', '\r', '\n', ':audio=', ':video=')):
        raise ValueError("Select a Windows video camera.")
    if resolution not in RESOLUTIONS:
        raise ValueError("Choose a supported camera resolution.")
    return device, resolution


def parse_devices(logs):
    """Recognize modern and older FFmpeg DirectShow device listings."""
    names = []
    video = False
    for _, _, message in logs:
        for line in message.splitlines():
            line = line.strip()
            if 'DirectShow video devices' in line:
                video = True
            elif 'DirectShow audio devices' in line:
                video = False
            else:
                match = re.fullmatch(r'"(.+)"(?: \((video|audio|none)\))?', line)
                if match and (match[2] == 'video' or (match[2] is None and video)):
                    if match[1] not in names:
                        names.append(match[1])
    return names


def list_devices():
    import av
    if 'dshow' not in av.formats_available:
        raise RuntimeError('Windows DirectShow capture is unavailable in this installation.')
    if not CAPTURE_LOCK.acquire(blocking=False):
        raise RuntimeError('Camera capture is in progress. Try again.')
    try:
        # Current versions expose device enumeration; older bundled versions use FFmpeg's listing.
        if hasattr(av, 'enumerate_input_devices'):
            try:
                devices = av.enumerate_input_devices('dshow')
                return list(dict.fromkeys(d.description for d in devices if 'video' in d.media_types))
            except (AttributeError, ValueError, av.FFmpegError):
                pass
        previous = av.logging.get_level()
        av.logging.set_level(av.logging.INFO)
        try:
            with av.logging.Capture() as logs:
                try:
                    with av.open('dummy', format='dshow', options={'list_devices': 'true'}, timeout=5):
                        pass
                except av.FFmpegError:
                    # DirectShow intentionally returns an error after listing devices.
                    pass
            return parse_devices(logs)
        finally:
            av.logging.set_level(previous)
    finally:
        CAPTURE_LOCK.release()


class USBCamera:
    def __init__(self, device, resolution):
        self.device, self.resolution = validate(device, resolution)

    def snapshot(self):
        import av
        if not CAPTURE_LOCK.acquire(blocking=False):
            raise RuntimeError('Camera capture is already in progress. Retry.')
        try:
            options = {'rtbufsize': '64M'}
            if self.resolution != 'Auto':
                options['video_size'] = self.resolution
            try:
                with av.open('video=' + self.device, format='dshow', options=options, timeout=(5, 5)) as source:
                    # Let initial exposure settle briefly instead of using the first frame.
                    started = time.monotonic()
                    frame = None
                    for frame in source.decode(video=0):
                        if time.monotonic() - started >= .3:
                            break
                    if frame is None:
                        raise RuntimeError('No image received from the Windows camera.')
                    jpeg = io.BytesIO()
                    frame.to_image().save(jpeg, format='JPEG', quality=95, subsampling=0)
                    data = jpeg.getvalue()
                    if len(data) > relay.MAX_FRAME:
                        raise RuntimeError('Camera image is too large. Choose a lower resolution.')
                    return data
            except av.FFmpegError as exc:
                raise RuntimeError('Cannot capture from the selected Windows camera. Check camera access, close other camera apps, or select Auto resolution.') from exc
        finally:
            CAPTURE_LOCK.release()
