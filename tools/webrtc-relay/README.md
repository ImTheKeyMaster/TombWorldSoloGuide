# Windows WebRTC camera relay (experimental)

**Recommended for Windows:** [Tomb World Camera Relay desktop app](desktop/README.md) provides a self-contained installer, USB/Windows camera selection, configurable network feeds, camera preview, tray interface, pairing controls and uninstall. The command-window package below remains available for network-camera rollback.

Use the original Tomb World Solo HTTPS PWA and its existing saved games. The PC
and phone must be on the same trusted home network, and both need internet
access for initial/reconnection signaling. No certificates, phone app, VPN,
router port forwarding or dedicated computer are needed.

## One-time installation (Windows 10/11 x64)

1. Extract the Windows relay ZIP. Run **INSTALL.cmd**. It installs Python 3.12
   if needed and creates an isolated environment for the relay in
   `%LOCALAPPDATA%\TombWorldWebRTC`. Internet access is needed to install.
2. Confirm the friendly PC relay name (default **JR-Mini-PC**), then enter your camera's LAN IP (or full private HTTP JPEG snapshot or MJPEG URL with the actual port and path).
   A private-IP default is offered. Optionally enter the camera's MAC address
   as shown by your router; this permits rediscovery after DHCP changes within
   the configured address's /24 network. A resolvable hostname also works.
3. Choose automatic minimized startup at Windows sign-in if desired. Allow the
   private-subnet UDP firewall rule if prompted. The rule does not allow inbound
   traffic on the public Windows firewall profile. Do not port-forward.
4. The relay window displays the PC relay name and a private 32-character pairing code. Copy it
   securely to the iPhone once (do not publish it or share it with others).
5. Open your existing Tomb World Solo PWA, update to 10.2.9 or later, enable
   Experimental mode, and open Camera Connection. Confirm **JR-Mini-PC** (or the name shown in the relay window), enter the pairing code and
   tap **Connect WebRTC Relay** once. The app stores both locally and connects
   automatically as new captures are needed. A transient transport failure gets one automatic retry; no re-pairing is needed. Stay on the same home Wi-Fi.
6. Status and errors appear under Camera Connection and in the relay console.
   Keep the relay running; it sleeps between requests. No image is captured
   when the game is not requesting one.

## Updating an existing installation

Close the running relay, extract the new ZIP and run **UPDATE RELAY.cmd**.
The updater validates and replaces only the relay program, retains the existing
camera configuration and pairing code, and starts the relay automatically.
No Python installation, firewall change, or re-pairing is needed. Use INSTALL.cmd
only for a new installation or to repair a missing dependency.
Changing a PC's Windows IP does not require re-pairing; the friendly name is
not a local DNS address and does not replace the private pairing secret.
The updated app needs the updated relay to verify the name.

## Troubleshooting

- The desktop shortcuts start the relay, configure the camera and show the
  pairing code again. Close the relay before changing its configuration, then
  restart it. **TEST CAMERA.cmd** checks the HTTP JPEG independently.
- Use the private firewall helper if the ICE connection times out. Confirm
  Windows classifies the trusted home network as Private, and that network
  isolation or guest Wi-Fi is not separating your PC and phone.
- **RESET CODE.cmd** creates a new random code; restart the relay and update
  the PWA pairing. This revokes the old code after the restart.
- The old local HTTP Camera Bridge, Scriptable and direct-camera options remain
  separate. No previous games are migrated or changed.
- To uninstall, close the relay, delete the three WebRTC desktop shortcuts and
  its Startup shortcut, remove the TombWorldWebRTC firewall rules if installed,
  then delete `%LOCALAPPDATA%\TombWorldWebRTC`. Do not remove unrelated Python
  installations or game data.

## How the connection works

The public PeerJS Cloud service (0.peerjs.com) is used only for signaling. It
receives SDP-shaped offer/answer envelopes containing opaque AES-GCM ciphertext
and a dummy address (not the actual ICE candidates or fingerprint), a random connection ID,
a hashed pairing identifier, and normal WebSocket connection metadata. The
PC name is authenticated inside the encrypted offer and answer, not publicly
registered by name. The
128-bit secret remains on the two devices. Each authenticated offer includes a
timestamp and nonce; replayed or stale offers are rejected. The native WebRTC
data channel uses DTLS and ordered 16 KB chunks. No STUN or TURN service is
configured, so the design is for direct local connectivity; images never pass
through the public broker. The broker is an external dependency with no
availability guarantee. If it is unavailable, pairing/reconnection cannot
complete. It may see your public IP and online status, but not the JPEGs.

Each image request retrieves one JPEG only from the locally configured
network camera, with no redirects and a size cap. The desktop relay can instead capture and encode one Windows USB camera frame. No continuous camera
polling, local HTTP server or image persistence is performed. Connections idle
out after 45 seconds; the next Recon capture reconnects automatically; only the lightweight signaling connection remains active.
Camera IP rediscovery is a best-effort MAC lookup and bounded /24 ping sweep,
only when capture fails; it is not intended for routed or isolated subnets.

This is an experimental integration. The installer targets Windows x64; actual
iPhone Safari, physical camera and public broker interoperability require on-site
validation. The old camera has no HTTPS, so keep it on a trusted local network.
