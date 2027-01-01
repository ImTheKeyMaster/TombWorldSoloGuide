# Tomb World Camera Relay 1.1.2 (Windows x64)

A native, lightweight Windows companion to the Tomb World Solo PWA. It uses the same on-demand WebRTC engine as the previous command-window relay. Version 1.1.2 is the desktop app version, independent of the PWA version.

## Install / upgrade

1. Download the published **TombWorldCameraRelay-Setup-1.1.2.exe** from the repository's [Releases](https://github.com/ImTheKeyMaster/TombWorldSoloGuide/releases).
2. Close the old relay command window (or choose Quit from the new app's tray menu before updating). Run the installer. Windows may display an unsigned-publisher warning; the app is not code-signed. Only install a build from the repository you trust.
3. Choose whether to start minimized at sign-in. An existing legacy Startup shortcut is detected and the option is selected for you. The installer removes the three legacy desktop shortcuts and Startup shortcut, not the legacy Python installation or its settings.
4. Open **Tomb World Camera Relay** from Start. Existing camera configuration, name and pairing code are read directly from your existing user-local settings. A new installation prompts for a camera source before starting the relay. Save the camera settings once, and let the app connect.
5. When Windows firewall permission is needed, use **Manage > Allow Private LAN (firewall)**. Approve the administrator prompt only on a trusted private local network. The rule permits inbound UDP from the local subnet for the installed relay executable only, not Public networks.
6. No PWA update or re-pairing is needed for an upgrade with the same name and code. The PWA must already support the v10.2.9+ relay protocol.

The installer is self-contained, requires no separate Python installation or package downloads, and is per-user. Close the window to leave the app available in your Windows notification area. Right-click the tray icon to open, start/pause, test, or quit. The app makes no camera requests while idle; the existing signaling connection maintains its lightweight heartbeat. Pause stops the signaling connection entirely. No polling video, recording or additional local HTTP service is introduced.

## In the app
Right-click the relay name, camera URL or MAC field for Cut, Copy, Paste and Select All. Ctrl+X, Ctrl+C, Ctrl+V and Ctrl+A work in these fields. To replace an address, press Ctrl+A and then Ctrl+V.

- **Start/Pause Relay**: connect to the broker or stop listening and close sessions.
- **Camera source: Network camera**: keep the existing iZiggi IP/hostname or enter a full HTTP JPEG snapshot or MJPEG stream URL, including its port and path (for example `http://192.168.1.42:8000/snapshot.jpg`). A bare IP/hostname retains the iZiggi port 8080 preset. No credentials, public IPs, redirects, RTSP or HTTPS feeds are accepted by the relay. Use a trusted private LAN.
- **Camera source: USB / Windows camera**: connect a USB webcam or document camera with a Windows DirectShow-compatible driver. Select **Find Cameras**, choose the overhead camera, then select the desired resolution (1080p recommended; 4K if supported; Auto uses the driver default). Camera names can also be entered manually. If a selected resolution is unsupported or another app is using the camera, close that app and try Auto. Enable Windows camera access for desktop apps if necessary. No microphone is opened. Physical camera support depends on the device/driver; verify before play.
- **Save Settings**: update relay name and camera source/settings; a running relay restarts to apply changes. Both network and USB settings are retained when switching, as is the pairing code.
- **Camera source: IPEVO iZiggi**: For MAC-only setup choose **IPEVO iZiggi**. Clear the camera address field, enter the camera’s Wi-Fi MAC, then choose **Test Camera** and **Save Settings**. Windows checks the local neighbor table first. If needed, the relay uses the same limited discovery as for a changed IP, based on the PC’s single private IPv4 address. The URL stays blank. The default snapshot uses port 8080 and `/?action=snapshot&n=21`. If the PC has multiple networks and discovery fails, provide the camera IP as a hint. Other camera feeds may require their full URL.
- **Camera MAC**: For a saved numeric network address, a successful MAC-verified rediscovery during gameplay or Test Camera updates the IP in the camera field, saved settings and Recent activity. The port, path, query and pairing stay intact. Testing a newly entered MAC for that same saved address also keeps it on rediscovery. For a different camera, choose Save Settings first. Hostnames and USB sources are left alone.
- **Test Camera**: independently request one snapshot from the displayed settings, show its actual resolution and preview. Use Refresh Preview for another snapshot. For continuous positioning, use the Guide's Live Preview before board calibration. No image is saved.
- **Pairing code**: masked by default; Show, Copy, or Reset after confirmation. Resetting the code requires pairing again in the PWA. Closing the window masks the code again.
- **Recent activity**: bounded in-memory log (150 lines) and session image count. No secret or camera image is stored in the activity log.
- **Manage**: private LAN firewall setup, updates (opens the release page), settings folder, uninstall and quit.
- **Start at sign-in**: changes the user's Windows startup setting. Minimize to tray keeps the relay running; Quit stops it.

## Uninstall

Choose **Manage > Uninstall**, the Start-menu uninstall shortcut, or Windows Settings > Apps > Installed apps. The installer removes its program files and shortcuts and its startup registry entry. If it previously created a firewall rule, the uninstaller attempts to remove it with administrator approval. If you decline UAC, the obsolete app-specific rule can be removed manually in Windows Defender Firewall. You are asked whether to remove the saved camera configuration and private pairing code; the default is to keep them. No unrelated Python installations or legacy rollback files are deleted. Silent uninstallation retains the settings.

## Low resource usage

The GUI and relay are in a single installed process. Tk and the Windows tray run event-driven; a bounded UI queue is drained once per second while hidden. The asyncio relay sleeps between requests and captures a JPEG only on demand (or during an explicit camera test). USB capture opens the selected camera only for a requested snapshot, then releases it; network MJPEG reads only a single JPEG. There is no embedded browser, continuously refreshed desktop preview, additional background service, or disk log. Actual memory and CPU usage depend on Windows and the camera workload.

## Build

The **Windows Relay Desktop** GitHub Actions workflow builds and tests the frozen 64-bit executable with PyInstaller, wraps it in an Inno Setup installer, verifies a silent install, upgrade settings, and uninstall, then publishes the installer on a successful main-branch build. It also uploads the installer as a workflow artifact. The original command-window package remains available as rollback for network cameras. USB selection is available in the desktop installer.
