# Tomb World Camera Relay 1.0.0 (Windows x64)

A native, lightweight Windows companion to the Tomb World Solo PWA. It uses the same on-demand WebRTC engine as the previous command-window relay. Version 1.0.0 is the desktop app version, independent of the PWA version.

## Install / upgrade

1. Download the published **TombWorldCameraRelay-Setup-1.0.0.exe** from the repository's [Releases](https://github.com/ImTheKeyMaster/TombWorldSoloGuide/releases).
2. Close the old relay command window (or choose Quit from the new app's tray menu before updating). Run the installer. Windows may display an unsigned-publisher warning; the app is not code-signed. Only install a build from the repository you trust.
3. Choose whether to start minimized at sign-in. An existing legacy Startup shortcut is detected and the option is selected for you. The installer removes the three legacy desktop shortcuts and Startup shortcut, not the legacy Python installation or its settings.
4. Open **Tomb World Camera Relay** from Start. Existing camera configuration, name and pairing code are read directly from your existing user-local settings. A new installation prompts for a camera address before starting the relay. Save the camera settings once, and let the app connect.
5. When Windows firewall permission is needed, use **Manage > Allow Private LAN (firewall)**. Approve the administrator prompt only on a trusted private local network. The rule permits inbound UDP from the local subnet for the installed relay executable only, not Public networks.
6. No PWA update or re-pairing is needed for an upgrade with the same name and code. The PWA must already support the v10.2.9+ relay protocol.

The installer is self-contained, requires no separate Python installation or package downloads, and is per-user. Close the window to leave the app available in your Windows notification area. Right-click the tray icon to open, start/pause, test, or quit. The app makes no camera requests while idle; the existing signaling connection maintains its lightweight heartbeat. Pause stops the signaling connection entirely. No polling video, recording or additional local HTTP service is introduced.

## In the app

- **Start/Pause Relay**: connect to the broker or stop listening and close sessions.
- **Save Settings**: update relay name, local camera address and optional MAC; a running relay restarts to apply changes.
- **Test Camera**: independently request one snapshot from the displayed settings. No image is saved.
- **Pairing code**: masked by default; Show, Copy, or Reset after confirmation. Resetting the code requires pairing again in the PWA. Closing the window masks the code again.
- **Recent activity**: bounded in-memory log (150 lines) and session image count. No secret or camera image is stored in the activity log.
- **Manage**: private LAN firewall setup, updates (opens the release page), settings folder, uninstall and quit.
- **Start at sign-in**: changes the user's Windows startup setting. Minimize to tray keeps the relay running; Quit stops it.

## Uninstall

Choose **Manage > Uninstall**, the Start-menu uninstall shortcut, or Windows Settings > Apps > Installed apps. The installer removes its program files and shortcuts and its startup registry entry. If it previously created a firewall rule, the uninstaller attempts to remove it with administrator approval. If you decline UAC, the obsolete app-specific rule can be removed manually in Windows Defender Firewall. You are asked whether to remove the saved camera configuration and private pairing code; the default is to keep them. No unrelated Python installations or legacy rollback files are deleted. Silent uninstallation retains the settings.

## Low resource usage

The GUI and relay are in a single installed process. Tk and the Windows tray run event-driven; a bounded UI queue is drained once per second while hidden. The asyncio relay sleeps between requests and captures a JPEG only on demand (or during an explicit camera test). There is no embedded browser, continuously refreshed preview, video pipeline, additional background service, or disk log. Actual memory and CPU usage depend on Windows and the camera workload.

## Build

The **Windows Relay Desktop** GitHub Actions workflow builds and tests the frozen 64-bit executable with PyInstaller, wraps it in an Inno Setup installer, verifies a silent install, upgrade settings, and uninstall, then publishes the installer on a successful main-branch build. It also uploads the installer as a workflow artifact. The original command-window package remains available as rollback; its transport code is unchanged.
