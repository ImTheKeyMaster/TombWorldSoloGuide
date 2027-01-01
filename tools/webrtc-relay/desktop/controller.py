"""Desktop configuration and lifecycle for the unchanged on-demand relay engine."""
from __future__ import annotations

import asyncio
import json
import os
import re
import secrets
import sys
import tempfile
import threading
from pathlib import Path

import relay
import usb_camera

VERSION = "1.1.2"
PRODUCT = "Tomb World Camera Relay"
DATA_DIR = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "TombWorldWebRTC"


def validated_config(config):
    """Keep existing keys and credentials; never silently replace a damaged code."""
    result = dict(config)
    result["hostname"] = relay.normalize_hostname(result.get("hostname", relay.DEFAULT_HOSTNAME))
    result["url"] = str(result.get("url", "")).strip()
    result["mac"] = str(result.get("mac", "")).strip()
    mode = result.get("source", "network")
    if mode == "usb":
        result["device"], result["resolution"] = usb_camera.validate(result.get("device", ""), result.get("resolution", "Auto"))
    elif mode in ("ipevo", "network"):
        if mode == "network" and not result["url"]:
            raise ValueError("Enter a camera address or choose IPEVO iZiggi for MAC-only setup.")
        relay.Camera(result["url"], result["mac"])
    else:
        raise ValueError("Unknown camera source.")
    relay.identity(result["code"])
    return result


def load_config(directory=DATA_DIR):
    path = Path(directory) / "relay-config.json"
    if not path.exists():
        return None
    return validated_config(json.loads(path.read_text(encoding="utf-8-sig")))


def new_config():
    return {"hostname": relay.DEFAULT_HOSTNAME, "url": relay.DEFAULT_CAMERA,
            "mac": "", "code": secrets.token_hex(16)}


def save_config(config, directory=DATA_DIR):
    config = validated_config(config)
    directory = Path(directory)
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / "relay-config.json"
    # Replace atomically on the same volume. Never truncate a working config.
    fd, temp = tempfile.mkstemp(prefix="relay-config-", suffix=".tmp", dir=directory)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as output:
            json.dump(config, output, indent=2)
            output.write("\n")
            output.flush()
            os.fsync(output.fileno())
        os.replace(temp, path)
    finally:
        if os.path.exists(temp):
            os.unlink(temp)
    return config


class InstanceLock:
    """Use the original relay's lock file, so its legacy process cannot coexist."""
    def __init__(self, directory=DATA_DIR):
        self.handle = None
        self.directory = Path(directory)

    def acquire(self):
        import msvcrt
        self.directory.mkdir(parents=True, exist_ok=True)
        handle = open(self.directory / "relay.lock", "a+b")
        try:
            handle.seek(0)
            msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            handle.close()
            return False
        self.handle = handle
        return True

    def close(self):
        if self.handle:
            self.handle.close()
            self.handle = None


class DesktopCamera(relay.Camera):
    """Notify the desktop only after the engine verifies the JPEG and Windows MAC."""
    def __init__(self, url, mac, emit):
        super().__init__(url, mac)
        self.emit = emit
        self.address = url

    def read(self, ip):
        data = super().read(ip)
        if (self.url and self.mac and sys.platform == "win32" and re.fullmatch(r"(?:[0-9]{1,3}\.){3}[0-9]{1,3}", self.url.hostname)
                and ip != self.url.hostname):
            old = self.address
            # Keep the original port (including implicit HTTP port), path and query.
            self.address = old.replace(self.url.hostname, ip, 1)
            self.url = relay.target(self.address)
            self.emit("rediscovered", (old, self.address, self.mac))
        return data


def apply_discovery(saved, fields, change, directory, *, testing=False):
    """Run on the UI thread. Never commit other edits or replace a different camera."""
    old, new, mac = change

    def matches(config, allow_empty=False):
        if not config or config.get("source", "network") not in ("network", "ipevo") or config["url"].strip() != old:
            return False
        actual = re.sub(r"[^a-fA-F0-9]", "", config["mac"]).lower()
        return actual == mac or (allow_empty and not config["mac"].strip())

    display = matches(fields)
    if testing and not display:
        return saved, False, None
    if not matches(saved, allow_empty=testing):
        return saved, display, "Camera found. Select Save Settings to keep this address." if display else None
    if load_config(directory) != saved:
        raise ValueError("Settings changed on disk")
    updated = dict(saved, url=new)
    if not saved["mac"]:
        updated["mac"] = fields["mac"].strip()
    saved = save_config(updated, directory)
    message = (f"Camera rediscovered by MAC address. IP updated from "
               f"{relay.target(old).hostname} to {relay.target(new).hostname}.")
    return saved, display, message


def make_camera(config, network_factory=None, emit=None):
    if config.get("source", "network") == "usb":
        return usb_camera.USBCamera(config["device"], config["resolution"])
    if network_factory is None and emit is not None:
        return DesktopCamera(config["url"], config["mac"], emit)
    return (network_factory or relay.Camera)(config["url"], config["mac"])


class RelayController:
    """One asyncio worker; no frame polling, subprocess or timer while paused."""
    def __init__(self, emit, factory=relay.Relay, camera_factory=None):
        self.emit = emit
        self.factory = factory
        self.camera_factory = camera_factory
        self.thread = None
        self.loop = None
        self.task = None
        self.cancel_requested = threading.Event()
        self.guard = threading.Lock()

    @property
    def running(self):
        with self.guard:
            return self.thread is not None and self.thread.is_alive()

    def start(self, config):
        config = validated_config(config)
        with self.guard:
            if self.thread is not None and self.thread.is_alive():
                return False
            self.cancel_requested.clear()
            self.thread = threading.Thread(target=self._worker, args=(config,), name="relay", daemon=True)
            self.thread.start()
        return True

    def _worker(self, config):
        self.emit("state", "Connecting")
        try:
            asyncio.run(self._run(config))
        except Exception as exc:
            self.emit("error", f"Relay stopped: {type(exc).__name__}: {exc}")
        finally:
            with self.guard:
                self.loop = self.task = None
            self.emit("stopped", "Paused")

    async def _run(self, config):
        worker = self.factory(config["code"], make_camera(config, self.camera_factory, self.emit),
                              hostname=config["hostname"])
        loop = asyncio.get_running_loop()
        task = asyncio.create_task(worker.run())
        with self.guard:
            self.loop, self.task = loop, task
            if self.cancel_requested.is_set():
                task.cancel()
        try:
            await task
        except asyncio.CancelledError:
            pass
        # The real relay closes its sessions in run()'s finally block; asyncio.run
        # also joins its executor before this worker emits the stopped event.

    def stop(self):
        self.cancel_requested.set()
        with self.guard:
            loop, task = self.loop, self.task
            if loop and task and not loop.is_closed():
                try:
                    loop.call_soon_threadsafe(task.cancel)
                except RuntimeError:
                    pass


def test_camera(config, emit=None):
    config = validated_config(config)
    return make_camera(config, emit=emit).snapshot()
