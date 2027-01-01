"""Tomb World Camera Relay for Windows. Native Tk window + Win32 notification tray."""
from __future__ import annotations

import argparse
import base64
import collections
import ctypes
import hashlib
import io
import json
import os
import queue
import secrets
import subprocess
import sys
import threading
import time
import tkinter as tk
from tkinter import ttk, messagebox
import webbrowser
from pathlib import Path

from PIL import Image, ImageTk
import pystray
import relay
import usb_camera
from controller import (DATA_DIR, PRODUCT, VERSION, InstanceLock, RelayController,
                        load_config, new_config, save_config, validated_config, test_camera, apply_discovery)

SOURCES = {"network": "Network camera", "ipevo": "IPEVO iZiggi", "usb": "USB / Windows camera"}
ASSETS = Path(__file__).resolve().parent
EXE = Path(sys.executable).resolve()
FROZEN = getattr(sys, "frozen", False)
MUTEX = r"Local\TombWorldCameraRelayDesktop"
RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
RUN_NAME = "TombWorldCameraRelay"
RELEASES = "https://github.com/ImTheKeyMaster/TombWorldSoloGuide/releases"

BG, PANEL, BORDER = "#101a17", "#172923", "#30473e"
TEXT, MUTED, GREEN, AMBER, RED = "#edf6f1", "#a5b8af", "#75e6ad", "#ffcb77", "#fc9390"


def startup_enabled():
    if not FROZEN or sys.platform != "win32":
        return False
    import winreg
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as key:
            command = winreg.QueryValueEx(key, RUN_NAME)[0]
        return command == f'"{EXE}" --minimized'
    except OSError:
        return False


def set_startup(enabled):
    if not FROZEN or sys.platform != "win32":
        raise RuntimeError("Start at sign-in is available in the installed Windows app.")
    import winreg
    with winreg.CreateKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as key:
        if enabled:
            winreg.SetValueEx(key, RUN_NAME, 0, winreg.REG_SZ, f'"{EXE}" --minimized')
        else:
            try:
                winreg.DeleteValue(key, RUN_NAME)
            except FileNotFoundError:
                pass


def firewall_name():
    # Unique per installed executable, even when several Windows users install it.
    return "TombWorldRelayDesktop-" + hashlib.sha256(str(EXE).lower().encode()).hexdigest()[:16]


def firewall_marker():
    return DATA_DIR / (firewall_name() + ".enabled")


def firewall(allow):
    """Opt-in elevated rule, scoped to this application and the Private LAN."""
    if not FROZEN or sys.platform != "win32":
        raise RuntimeError("Firewall setup is available in the installed Windows app.")
    quote = lambda s: "'" + str(s).replace("'", "''") + "'"
    name = quote(firewall_name())
    command = ("$ErrorActionPreference='Stop';"
               f"Get-NetFirewallRule -Name {name} -ErrorAction SilentlyContinue | Remove-NetFirewallRule;")
    if allow:
        command += (f"New-NetFirewallRule -Name {name} -DisplayName 'Tomb World Camera Relay (Private LAN)' "
                    f"-Direction Inbound -Action Allow -Profile Private -Protocol UDP "
                    f"-RemoteAddress LocalSubnet -Program {quote(EXE)} | Out-Null;")
    command += "exit 0"
    encoded = base64.b64encode(command.encode("utf-16-le")).decode("ascii")
    elevated = ("$ErrorActionPreference='Stop';try { "
                "$p=Start-Process -FilePath 'powershell.exe' "
                f"-ArgumentList '-NoProfile -NonInteractive -EncodedCommand {encoded}' "
                "-Verb RunAs -WindowStyle Hidden -Wait -PassThru;exit $p.ExitCode "
                "} catch {exit 1}")
    result = subprocess.run(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", elevated],
                            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                            capture_output=True, timeout=120)
    if result.returncode:
        raise RuntimeError("Windows did not approve or complete the firewall change.")
    marker = firewall_marker()
    if allow:
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        marker.touch()
    else:
        marker.unlink(missing_ok=True)


def settings_entry(parent, variable):
    entry = ttk.Entry(parent, textvariable=variable)
    menu = tk.Menu(entry, tearoff=False)

    def edit(action):
        entry.event_generate(action)
        return "break"  # Do not run the class shortcut a second time.

    for label, key in (("Cut", "x"), ("Copy", "c"), ("Paste", "v"), ("Select All", "a")):
        action = "<<" + label.replace(" ", "") + ">>"
        menu.add_command(label=label, accelerator="Ctrl+" + key.upper(),
                         command=lambda a=action: edit(a))
        entry.bind(f"<Control-KeyPress-{key}>", lambda event, a=action: edit(a))

    def popup(event):
        entry.focus_set()
        state = "normal" if entry.selection_present() else "disabled"
        menu.entryconfigure("Cut", state=state)
        menu.entryconfigure("Copy", state=state)
        menu.tk_popup(event.x_root, event.y_root)
        return "break"

    entry.bind("<Button-3>", popup)
    return entry


class RelayWindow:
    def __init__(self, root, directory=DATA_DIR, *, minimized=False, tray=True, autostart=True):
        self.root, self.directory = root, Path(directory)
        self.events = queue.SimpleQueue()
        self.history = collections.deque(maxlen=150)
        self.config = None
        self.load_error = None
        self.status = "Paused"
        self.restarting = False
        self.exiting = False
        self.uninstall_after = None
        self.test_active = False
        self.scan_active = False
        self.firewall_active = False
        self.frames = 0
        self.visible = True
        self.tray = None
        self.controller = RelayController(self.emit)
        self.old_log = relay.log
        relay.log = lambda message: self.emit("log", str(message))
        try:
            self.config = load_config(self.directory)
        except Exception as exc:
            self.load_error = str(exc)
        self.draft = self.config or new_config()
        self.root.title(PRODUCT)
        self.root.configure(bg=BG)
        self.root.minsize(590, 680)
        self.root.geometry("660x760")
        self.root.protocol("WM_DELETE_WINDOW", self.hide if tray else self.quit)
        self.root.iconbitmap(str(ASSETS / "relay.ico"))
        self.icon_image = ImageTk.PhotoImage(Image.open(ASSETS / "relay.png").resize((54,54)))
        self.style()
        self.build()
        self.root.after(250, self.drain)
        if tray:
            self.create_tray()
        if self.load_error:
            self.set_status("Configuration error")
            self.add_log("Existing settings could not be read. They have not been changed.")
            self.status_detail.set("Restore relay-config.json and reopen the app.")
            self.save_button.configure(state="disabled")
            self.start_button.configure(state="disabled")
            self.test_button.configure(state="disabled")
            self.reset_button.configure(state="disabled")
            self.copy_button.configure(state="disabled")
            self.reveal_button.configure(state="disabled")
            self.root.after(100, lambda: messagebox.showerror(PRODUCT, "Existing configuration could not be read. It will not be overwritten.\n\n" + self.load_error, parent=self.root))
        elif self.config:
            if autostart:
                self.start()
        else:
            self.set_status("Setup required")
            self.status_detail.set("Select a camera source, then save settings.")
        if minimized and self.config and not self.load_error and tray:
            self.hide()

    def style(self):
        s = ttk.Style(self.root)
        s.theme_use("clam")
        s.configure("TFrame", background=BG)
        s.configure("Panel.TFrame", background=PANEL)
        s.configure("TLabel", background=BG, foreground=TEXT, font=("Segoe UI", 10))
        s.configure("Panel.TLabel", background=PANEL, foreground=TEXT, font=("Segoe UI", 10))
        s.configure("Muted.TLabel", background=BG, foreground=MUTED, font=("Segoe UI", 10))
        s.configure("PanelMuted.TLabel", background=PANEL, foreground=MUTED, font=("Segoe UI", 9))
        s.configure("Heading.TLabel", background=BG, foreground=TEXT, font=("Segoe UI Semibold", 21))
        s.configure("Section.TLabel", background=PANEL, foreground=TEXT, font=("Segoe UI Semibold", 11))
        s.configure("TEntry", fieldbackground="#0e1b16", foreground=TEXT, insertcolor=TEXT,
                    bordercolor=BORDER, lightcolor=BORDER, darkcolor=BORDER,
                    padding=(8,6), font=("Segoe UI", 10))
        s.configure("TButton", background="#243c31", foreground=TEXT, bordercolor=BORDER,
                    lightcolor=BORDER, darkcolor=BORDER, padding=(12,7), font=("Segoe UI Semibold", 10))
        s.map("TButton", background=[("pressed","#324c3f"),("active","#2c4a3a")],
              foreground=[("disabled","#7e9288")])
        s.configure("Primary.TButton", background=GREEN, foreground="#0a1e15", bordercolor=GREEN,
                    lightcolor=GREEN, darkcolor=GREEN, padding=(12,8), font=("Segoe UI Semibold", 10))
        s.map("Primary.TButton", background=[("disabled","#446554"),("pressed","#61c995"),("active","#9ff1c7")])
        s.configure("TCheckbutton", background=PANEL, foreground=TEXT, font=("Segoe UI", 10))
        s.map("TCheckbutton", background=[("active",PANEL)], foreground=[("disabled",MUTED)])

    def build(self):
        root = self.root
        root.columnconfigure(0, weight=1)
        root.rowconfigure(3, weight=1)
        header = ttk.Frame(root, padding=(20,16,20,8))
        header.grid(row=0,column=0,sticky="ew")
        ttk.Label(header,image=self.icon_image).pack(side="left",padx=(0,12))
        title_box = ttk.Frame(header)
        title_box.pack(side="left",fill="x",expand=True)
        ttk.Label(title_box,text="Tomb World Camera Relay",style="Heading.TLabel").pack(anchor="w")
        ttk.Label(title_box,text="Battlefield camera connection",style="Muted.TLabel").pack(anchor="w")
        ttk.Label(header,text=f"v{VERSION}",style="Muted.TLabel").pack(side="right",anchor="n",pady=5)

        status = ttk.Frame(root,style="Panel.TFrame",padding=(14,12))
        status.grid(row=1,column=0,sticky="ew",padx=20,pady=(4,10))
        status.columnconfigure(1,weight=1)
        self.dot = tk.Label(status,text="●",bg=PANEL,fg=MUTED,font=("Segoe UI",16))
        self.dot.grid(row=0,column=0,padx=(0,8),sticky="nw")
        self.status_var=tk.StringVar(value="Paused")
        self.status_detail=tk.StringVar(value="Ready to connect.")
        ttk.Label(status,textvariable=self.status_var,style="Section.TLabel").grid(row=0,column=1,sticky="w")
        ttk.Label(status,textvariable=self.status_detail,style="PanelMuted.TLabel",wraplength=390).grid(row=1,column=1,sticky="w")
        self.start_button=ttk.Button(status,text="Start Relay",style="Primary.TButton",command=self.toggle)
        self.start_button.grid(row=0,column=2,rowspan=2,sticky="e",padx=(8,0))

        config = ttk.Frame(root,style="Panel.TFrame",padding=(14,12))
        config.grid(row=2,column=0,sticky="ew",padx=20,pady=(0,10))
        config.columnconfigure(1,weight=1)
        ttk.Label(config,text="Camera connection",style="Section.TLabel").grid(row=0,column=0,columnspan=3,sticky="w",pady=(0,8))
        self.hostname=tk.StringVar(value=self.draft["hostname"])
        self.url=tk.StringVar(value=self.draft["url"])
        self.mac=tk.StringVar(value=self.draft["mac"])
        self.code=tk.StringVar(value=self.draft["code"])
        self.source=tk.StringVar(value=SOURCES[self.draft.get("source", "network")])
        self.address_label=tk.StringVar()
        self.device=tk.StringVar(value=self.draft.get("device", ""))
        self.resolution=tk.StringVar(value=self.draft.get("resolution", "1920x1080"))
        ttk.Label(config,text="Relay name",style="Panel.TLabel").grid(row=1,column=0,sticky="w",padx=(0,10),pady=3)
        settings_entry(config,self.hostname).grid(row=1,column=1,columnspan=2,sticky="ew",pady=3)
        ttk.Label(config,text="Camera source",style="Panel.TLabel").grid(row=2,column=0,sticky="w",padx=(0,10),pady=3)
        source_picker=ttk.Combobox(config,textvariable=self.source,state="readonly",values=tuple(SOURCES.values()))
        source_picker.grid(row=2,column=1,columnspan=2,sticky="ew",pady=3)
        source_picker.bind("<<ComboboxSelected>>", lambda event: self.update_source())
        self.network_fields=ttk.Frame(config,style="Panel.TFrame")
        self.network_fields.grid(row=3,column=0,columnspan=3,sticky="ew")
        self.network_fields.columnconfigure(1,weight=1)
        for i,(label,var) in enumerate((("Camera IP / URL",self.url),("Camera MAC (optional)",self.mac))):
            ttk.Label(self.network_fields,text=label,textvariable=self.address_label if i==0 else "",style="Panel.TLabel").grid(row=i,column=0,sticky="w",padx=(0,10),pady=3)
            settings_entry(self.network_fields,var).grid(row=i,column=1,sticky="ew",pady=3)
        self.usb_fields=ttk.Frame(config,style="Panel.TFrame")
        self.usb_fields.grid(row=3,column=0,columnspan=3,sticky="ew")
        self.usb_fields.columnconfigure(1,weight=1)
        ttk.Label(self.usb_fields,text="Windows camera",style="Panel.TLabel").grid(row=0,column=0,sticky="w",padx=(0,10),pady=3)
        self.device_picker=ttk.Combobox(self.usb_fields,textvariable=self.device)
        self.device_picker.grid(row=0,column=1,sticky="ew",pady=3)
        self.scan_button=ttk.Button(self.usb_fields,text="Find Cameras",command=self.scan_cameras)
        self.scan_button.grid(row=0,column=2,padx=(6,0))
        ttk.Label(self.usb_fields,text="Resolution",style="Panel.TLabel").grid(row=1,column=0,sticky="w",padx=(0,10),pady=3)
        ttk.Combobox(self.usb_fields,textvariable=self.resolution,state="readonly",values=usb_camera.RESOLUTIONS).grid(row=1,column=1,columnspan=2,sticky="ew",pady=3)
        self.update_source()
        ttk.Label(config,text="Pairing code",style="Panel.TLabel").grid(row=4,column=0,sticky="w",padx=(0,10),pady=(7,3))
        self.code_entry=ttk.Entry(config,textvariable=self.code,show="•",state="readonly")
        self.code_entry.grid(row=4,column=1,sticky="ew",pady=(7,3))
        pair_actions=ttk.Frame(config,style="Panel.TFrame")
        pair_actions.grid(row=4,column=2,sticky="e",padx=(6,0),pady=(7,3))
        self.reveal_button=ttk.Button(pair_actions,text="Show",width=5,command=self.reveal)
        self.reveal_button.pack(side="left")
        self.copy_button=ttk.Button(pair_actions,text="Copy",width=5,command=self.copy_code)
        self.copy_button.pack(side="left",padx=(4,0))
        ttk.Label(config,text="Keep your pairing code private.",style="PanelMuted.TLabel").grid(row=5,column=1,columnspan=2,sticky="w")
        buttons=ttk.Frame(config,style="Panel.TFrame")
        buttons.grid(row=6,column=0,columnspan=3,sticky="ew",pady=(10,0))
        self.save_button=ttk.Button(buttons,text="Save Settings",style="Primary.TButton",command=self.save)
        self.save_button.pack(side="left")
        self.test_button=ttk.Button(buttons,text="Test Camera",command=self.test)
        self.test_button.pack(side="left",padx=(7,0))
        self.reset_button=ttk.Button(buttons,text="Reset Pairing Code",command=self.reset_code)
        self.reset_button.pack(side="right")

        activity=ttk.Frame(root,style="Panel.TFrame",padding=(14,10))
        activity.grid(row=3,column=0,sticky="nsew",padx=20,pady=(0,10))
        activity.rowconfigure(1,weight=1)
        activity.columnconfigure(0,weight=1)
        activity_header=ttk.Frame(activity,style="Panel.TFrame")
        activity_header.grid(row=0,column=0,columnspan=2,sticky="ew",pady=(0,6))
        ttk.Label(activity_header,text="Recent activity",style="Section.TLabel").pack(side="left")
        self.frame_count=tk.StringVar(value="0 images sent")
        ttk.Label(activity_header,textvariable=self.frame_count,style="PanelMuted.TLabel").pack(side="right")
        self.log_box=tk.Text(activity,height=4,bg="#0e1b16",fg=MUTED,font=("Consolas",9),
                             borderwidth=0,highlightthickness=1,highlightbackground=BORDER,
                             padx=8,pady=8,wrap="word",state="disabled")
        self.log_box.grid(row=1,column=0,sticky="nsew")
        scroll=ttk.Scrollbar(activity,command=self.log_box.yview)
        scroll.grid(row=1,column=1,sticky="ns")
        self.log_box.configure(yscrollcommand=scroll.set)

        footer=ttk.Frame(root,style="Panel.TFrame",padding=(12,8))
        footer.grid(row=4,column=0,sticky="ew",padx=20,pady=(0,16))
        self.signin=tk.BooleanVar(value=startup_enabled())
        self.startup_check=ttk.Checkbutton(footer,text="Start at sign-in",variable=self.signin,command=self.change_startup)
        self.startup_check.pack(side="left")
        if not FROZEN:
            self.startup_check.configure(state="disabled")
        self.tools_button=ttk.Menubutton(footer,text="Manage ▾")
        self.tools_button.pack(side="right")
        menu=tk.Menu(self.tools_button,tearoff=False)
        menu.add_command(label="Allow Private LAN (firewall)",command=self.configure_firewall)
        menu.add_command(label="Check for updates",command=lambda:webbrowser.open(RELEASES))
        menu.add_command(label="Open settings folder",command=lambda:os.startfile(self.directory))
        menu.add_separator()
        menu.add_command(label="Uninstall…",command=self.uninstall)
        menu.add_command(label="Quit Relay",command=self.quit)
        self.tools_button.configure(menu=menu)
        ttk.Button(footer,text="Minimize to tray",command=self.hide).pack(side="right",padx=(0,6))

    def emit(self, kind, value):
        self.events.put((kind,value))

    def create_tray(self):
        def send(action):
            return lambda icon,item:self.emit("action",action)
        self.tray=pystray.Icon("TombWorldCameraRelay", Image.open(ASSETS/"relay.png"), PRODUCT,
            pystray.Menu(
                pystray.MenuItem("Open Camera Relay",send("show"),default=True),
                pystray.MenuItem(lambda item:"Pause relay" if self.status in ("Online","Connecting") else "Start relay",send("toggle")),
                pystray.MenuItem("Test camera",send("test")),
                pystray.Menu.SEPARATOR,
                pystray.MenuItem("Quit",send("quit"))))
        def run_tray():
            try:
                self.tray.run()
            except Exception as exc:
                self.emit("tray-error",str(exc))
        threading.Thread(target=run_tray,name="tray",daemon=True).start()

    def show(self):
        self.visible=True
        self.root.deiconify()
        self.root.lift()
        self.root.focus_force()
        self.refresh_log()

    def hide(self):
        # Don't expose a copy of the secret when the app is next restored.
        self.code_entry.configure(show="•")
        self.reveal_button.configure(text="Show")
        if self.tray is None:
            self.root.iconify()
            return
        self.visible=False
        self.root.withdraw()

    def set_status(self, state):
        self.status=state
        self.status_var.set(state)
        color=GREEN if state=="Online" else AMBER if state in ("Connecting","Stopping…","Setup required") else RED if state=="Configuration error" else MUTED
        self.dot.configure(fg=color)
        text="Pause Relay" if state in ("Connecting","Online") else "Start Relay"
        self.start_button.configure(text=text,state="disabled" if state=="Stopping…" or self.load_error else "normal")
        if self.tray:
            self.tray.title=f"{PRODUCT}: {state}"
            self.tray.update_menu()

    def add_log(self,message):
        self.history.append(f"{time.strftime('%H:%M:%S')}  {message}")
        if self.visible:
            self.refresh_log()

    def refresh_log(self):
        self.log_box.configure(state="normal")
        self.log_box.delete("1.0","end")
        self.log_box.insert("end","\n".join(self.history))
        self.log_box.configure(state="disabled")
        self.log_box.see("end")

    def drain(self):
        try:
            while True:
                kind,value=self.events.get_nowait()
                if kind=="state":
                    self.set_status(value)
                    self.status_detail.set("Connecting to the signaling service…")
                elif kind=="log":
                    if "online. Waiting for game requests" in value:
                        self.set_status("Online")
                        self.status_detail.set("Waiting for game requests · camera idle")
                    elif value.startswith("Signaling ") and "reconnecting" in value:
                        self.set_status("Connecting")
                        self.status_detail.set("Signaling interrupted · retrying automatically")
                    elif value.startswith("JPEG sent"):
                        self.frames+=1
                        self.frame_count.set(f"{self.frames:,} images sent")
                    self.add_log(value)
                elif kind=="error":
                    self.add_log(value)
                elif kind=="stopped":
                    self.root.after(25,self.after_stop)
                elif kind in ("rediscovered", "test-rediscovered"):
                    self.remember_camera(value, testing=kind=="test-rediscovered")
                elif kind=="test-result":
                    self.test_active=False
                    self.test_button.configure(state="normal")
                    message, jpeg = value
                    self.add_log(message)
                    self.status_detail.set(message)
                    if jpeg and not self.exiting and self.visible:
                        self.show_preview(jpeg)
                elif kind=="devices":
                    self.scan_active=False
                    self.scan_button.configure(state="normal")
                    devices, error = value
                    self.device_picker.configure(values=devices)
                    if devices and not self.device.get():
                        self.device.set(devices[0])
                    message = f"Found {len(devices)} Windows video cameras." if devices else "No Windows video cameras found. Connect a camera and try again."
                    self.status_detail.set(error or message)
                elif kind=="firewall-result":
                    self.firewall_active=False
                    self.add_log(value)
                    if self.visible:
                        messagebox.showinfo(PRODUCT,value,parent=self.root)
                elif kind=="tray-error":
                    self.tray=None
                    self.add_log("Windows tray unavailable: " + value)
                    self.show()
                elif kind=="action":
                    if value=="test":
                        self.show()
                    getattr(self,value)()
        except queue.Empty:
            pass
        if not self.exiting or self.controller.running:
            self.root.after(250 if self.visible else 1000,self.drain)
        else:
            self.finish_quit()

    def update_source(self):
        ipevo = self.source.get() == SOURCES["ipevo"]
        self.address_label.set("IP / URL (or MAC below)" if ipevo else "Camera address / URL")
        usb = self.source.get() == SOURCES["usb"]
        if usb:
            self.network_fields.grid_remove()
            self.usb_fields.grid()
        else:
            self.usb_fields.grid_remove()
            self.network_fields.grid()

    def scan_cameras(self):
        if self.scan_active or self.load_error or self.exiting:
            return
        self.scan_active=True
        self.scan_button.configure(state="disabled")
        self.status_detail.set("Finding Windows video cameras…")
        def run():
            try:
                self.emit("devices", (usb_camera.list_devices(), None))
            except Exception as exc:
                self.emit("devices", ([], str(exc)))
        threading.Thread(target=run,name="camera-discovery",daemon=True).start()

    def fields(self):
        return {**self.draft,"hostname":self.hostname.get(),"url":self.url.get(),"mac":self.mac.get(),
                "source":next(key for key, label in SOURCES.items() if label == self.source.get()),
                "device":self.device.get(), "resolution":self.resolution.get()}

    def show_preview(self, jpeg):
        with Image.open(io.BytesIO(jpeg)) as image:
            size = image.size
            image.thumbnail((780, 550))
            picture = ImageTk.PhotoImage(image.copy())
        if getattr(self, "preview", None) and self.preview.winfo_exists():
            self.preview.destroy()
        self.preview = tk.Toplevel(self.root)
        self.preview.title(f"Camera preview · {size[0]} × {size[1]}")
        self.preview.configure(bg=BG)
        label = ttk.Label(self.preview, image=picture)
        label.image = picture
        label.pack(padx=12,pady=12)
        ttk.Button(self.preview,text="Refresh Preview",command=self.test).pack(side="left",padx=12,pady=(0,12))
        ttk.Button(self.preview,text="Close",command=self.preview.destroy).pack(side="right",padx=12,pady=(0,12))

    def reveal(self):
        showing=not bool(self.code_entry.cget("show"))
        self.code_entry.configure(show="•" if showing else "")
        self.reveal_button.configure(text="Show" if showing else "Hide")

    def copy_code(self):
        self.root.clipboard_clear()
        self.root.clipboard_append(self.draft["code"])
        self.root.update_idletasks()
        self.add_log("Pairing code copied to clipboard.")

    def save(self):
        if self.load_error or self.status=="Stopping…":
            return
        first=self.config is None
        try:
            self.config=save_config(self.fields(),self.directory)
            self.draft=dict(self.config)
            self.hostname.set(self.config["hostname"])
            self.url.set(self.config["url"])
            self.mac.set(self.config["mac"])
        except (OSError, ValueError, KeyError) as exc:
            messagebox.showerror(PRODUCT,str(exc),parent=self.root)
            return
        self.add_log("Camera settings saved. Pairing code preserved.")
        if self.controller.running:
            self.restarting=True
            self.pause()
        elif first:
            self.start()
        else:
            self.status_detail.set("Settings saved. Start the relay when ready.")

    def reset_code(self):
        if self.load_error or self.status=="Stopping…":
            return
        if not self.config:
            messagebox.showinfo(PRODUCT,"Save camera settings first.",parent=self.root)
            return
        if not messagebox.askyesno(PRODUCT,"Generate a new pairing code? Your iPhone will need to pair again.",parent=self.root):
            return
        try:
            self.config=save_config({**self.config,"code":secrets.token_hex(16)},self.directory)
            self.draft=dict(self.config)
            self.code.set(self.config["code"])
            self.code_entry.configure(show="•")
            self.reveal_button.configure(text="Show")
            self.add_log("Pairing code replaced. Pair again on the iPhone.")
            if self.controller.running:
                self.restarting=True
                self.pause()
        except (OSError,ValueError) as exc:
            messagebox.showerror(PRODUCT,str(exc),parent=self.root)

    def start(self):
        if self.load_error or self.exiting or self.controller.running:
            return
        if not self.config:
            self.show()
            messagebox.showinfo(PRODUCT,"Save your camera settings first.",parent=self.root)
            return
        self.set_status("Connecting")
        self.status_detail.set("Connecting to the signaling service…")
        self.controller.start(self.config)

    def pause(self):
        if self.controller.running:
            self.set_status("Stopping…")
            self.status_detail.set("Closing active camera connections…")
            self.controller.stop()

    def toggle(self):
        if self.load_error or self.status=="Stopping…" or self.exiting:
            return
        if self.controller.running:
            self.restarting=False
            self.pause()
        else:
            self.start()

    def after_stop(self):
        if self.controller.running:
            self.root.after(40,self.after_stop)
            return
        if self.exiting:
            self.finish_quit()
        elif self.restarting:
            self.restarting=False
            self.start()
        else:
            self.set_status("Paused")
            self.status_detail.set("Relay paused · no camera requests")

    def remember_camera(self, change, testing):
        try:
            saved, display, message = apply_discovery(
                self.config, self.fields(), change, self.directory, testing=testing)
        except (OSError, ValueError, KeyError, TypeError):
            self.add_log("Camera found but could not save its new IP. Check the settings file.")
            return
        if display:
            self.url.set(change[1])
        if message:
            self.add_log(message)
        if saved is not self.config:
            self.config = saved
            self.draft = dict(saved)
            # A test uses a temporary camera. Reload the running worker only
            # for that case, never interrupt a gameplay snapshot.
            if testing and self.controller.running and self.status != "Stopping…" and not self.exiting:
                self.restarting = True
                self.pause()

    def test(self):
        if self.test_active or self.load_error or self.exiting:
            return
        try:
            config=validated_config(self.fields())
        except (ValueError,KeyError) as exc:
            messagebox.showerror(PRODUCT,str(exc),parent=self.root)
            return
        self.test_active=True
        self.test_button.configure(state="disabled")
        self.status_detail.set("Testing camera snapshot…")
        def run():
            try:
                discoveries = []
                jpeg = test_camera(config, lambda kind, value: discoveries.append(value))
                with Image.open(io.BytesIO(jpeg)) as image:
                    image.load()
                    width, height = image.size
                for change in discoveries:
                    self.emit("test-rediscovered", change)
                self.emit("test-result",(f"Camera test passed · {width} × {height}", jpeg))
            except Exception as exc:
                self.emit("test-result",(f"Camera test failed: {exc}", None))
        threading.Thread(target=run,name="camera-test",daemon=True).start()

    def change_startup(self):
        try:
            set_startup(self.signin.get())
            self.add_log("Start at sign-in "+("enabled." if self.signin.get() else "disabled."))
        except Exception as exc:
            self.signin.set(startup_enabled())
            messagebox.showerror(PRODUCT,str(exc),parent=self.root)

    def configure_firewall(self):
        if self.firewall_active:
            return
        if not messagebox.askyesno(PRODUCT,"Allow inbound UDP only from your Private local network for this relay? Windows will ask for administrator approval.",parent=self.root):
            return
        self.firewall_active=True
        def run():
            try:
                firewall(True)
                result="Private local network firewall rule enabled."
            except Exception as exc:
                result=str(exc)
            self.emit("firewall-result",result)
        threading.Thread(target=run,name="firewall",daemon=True).start()

    def uninstall(self):
        uninstaller=EXE.parent / "unins000.exe"
        if not FROZEN or not uninstaller.exists():
            messagebox.showinfo(PRODUCT,"Uninstall from Windows Settings > Apps > Installed apps.",parent=self.root)
            return
        if messagebox.askyesno(PRODUCT,"Close and uninstall the relay? Your existing pairing and camera settings will be retained unless you choose to remove them in the uninstaller.",parent=self.root):
            self.uninstall_after=uninstaller
            self.quit()

    def quit(self):
        if self.exiting:
            return
        self.exiting=True
        self.restarting=False
        self.pause()
        if not self.controller.running:
            self.finish_quit()

    def finish_quit(self):
        if getattr(self,"closed",False):
            return
        self.closed=True
        if self.tray:
            self.tray.stop()
        relay.log=self.old_log
        self.root.destroy()


def create_mutex():
    kernel=ctypes.WinDLL("kernel32",use_last_error=True)
    kernel.CreateMutexW.argtypes=[ctypes.c_void_p,ctypes.c_int,ctypes.c_wchar_p]
    kernel.CreateMutexW.restype=ctypes.c_void_p
    kernel.CloseHandle.argtypes=[ctypes.c_void_p]
    ctypes.set_last_error(0)
    handle=kernel.CreateMutexW(None,False,MUTEX)
    if not handle:
        raise OSError(ctypes.get_last_error(),"Cannot create application mutex")
    already=ctypes.get_last_error()==183
    return kernel,handle,already


def smoke_test(output):
    """Exercise the frozen GUI and config migration without a real camera or broker."""
    import tempfile
    import av
    assert "dshow" in av.formats_available, "Frozen installer lacks Windows camera capture support"
    with tempfile.TemporaryDirectory() as folder:
        folder=Path(folder)
        old={"url":"192.168.10.20","mac":"00:11:22:33:44:55","code":"0123456789abcdef0123456789abcdef"}
        (folder/"relay-config.json").write_text(json.dumps(old),encoding="utf-8")
        root=tk.Tk()
        win=RelayWindow(root,folder,tray=False,autostart=False)
        root.update_idletasks()
        assert win.hostname.get()=="JR-Mini-PC" and win.code.get()==old["code"]
        address = win.network_fields.grid_slaves(row=0, column=1)[0]
        menu = next(child for child in address.winfo_children() if isinstance(child, tk.Menu))
        menu.invoke("Select All")
        menu.invoke("Cut")
        assert not win.url.get() and root.clipboard_get() == old["url"]
        menu.invoke("Paste")
        assert win.url.get() == old["url"]
        root.clipboard_clear()
        root.clipboard_append("http://192.168.1.43:8080/?action=snapshot&n=21")
        menu.invoke("Select All")
        menu.invoke("Paste")
        assert win.url.get() == root.clipboard_get()
        menu.invoke("Select All")
        menu.invoke("Copy")
        assert root.clipboard_get() == win.url.get()
        win.reveal()
        assert not win.code_entry.cget("show")
        win.reveal()
        assert win.code_entry.cget("show")
        win.source.set("IPEVO iZiggi")
        win.update_source()
        win.url.set("")
        win.save()
        assert load_config(folder)["source"] == "ipevo"
        assert load_config(folder)["url"] == "" and load_config(folder)["mac"] == old["mac"]
        win.url.set("192.168.10.21")
        win.save()
        saved=load_config(folder)
        assert saved["url"]=="192.168.10.21" and saved["code"]==old["code"]
        assert win.log_box.winfo_height()>0
        # USB configuration must round-trip without opening hardware or changing the pairing.
        win.source.set("USB / Windows camera")
        win.update_source()
        win.device.set("Test webcam")
        win.resolution.set("1920x1080")
        win.save()
        saved=load_config(folder)
        assert saved["source"]=="usb" and saved["device"]=="Test webcam" and saved["code"]==old["code"]
        win.source.set("Network camera")
        win.update_source()
        win.save()
        assert load_config(folder)["url"]=="192.168.10.21"
        root.update_idletasks()
        win.quit()
    Path(output).write_text(json.dumps({"version":VERSION,"gui":"passed","migration":"passed"}),encoding="utf-8")


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--minimized",action="store_true")
    parser.add_argument("--smoke-test",metavar="REPORT")
    parser.add_argument("--remove-firewall",action="store_true")
    args=parser.parse_args()
    if args.smoke_test:
        smoke_test(args.smoke_test)
        return
    if args.remove_firewall:
        if firewall_marker().exists():
            firewall(False)
        return
    root=tk.Tk()
    root.withdraw()
    kernel=mutex=None
    lock=InstanceLock()
    win=None
    try:
        if sys.platform!="win32":
            messagebox.showerror(PRODUCT,"This application is for Windows 10/11.",parent=root)
            return
        kernel,mutex,already=create_mutex()
        if already or not lock.acquire():
            messagebox.showinfo(PRODUCT,"Camera Relay is already running. Open its system-tray icon, or close the old relay window before upgrading.",parent=root)
            return
        win=RelayWindow(root,minimized=args.minimized)
        if win.visible:
            root.deiconify()
        root.mainloop()
    finally:
        lock.close()
        if mutex:
            kernel.CloseHandle(mutex)
        if win and win.uninstall_after:
            subprocess.Popen([str(win.uninstall_after)],close_fds=True)


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        # Frozen windowed builds have no stderr. Surface startup/installer failures.
        if "--smoke-test" in sys.argv:
            try:
                report = sys.argv[sys.argv.index("--smoke-test")+1]
                Path(report).write_text(json.dumps({"error":str(exc)}),encoding="utf-8")
            except Exception:
                pass
        elif "--remove-firewall" not in sys.argv:
            try:
                messagebox.showerror(PRODUCT,str(exc))
            except Exception:
                pass
        sys.exit(1)
