# Overhead camera setup

The wireless iZiggi-HD exposes Live-View through its web interface, normally
`http://10.10.10.1` when connected to its own Wi-Fi. The CDVW-011P snapshot URL was confirmed on physical hardware in Safari:
`http://10.10.10.1:8080/?action=snapshot&n=21`. The app presets this URL;
refreshing it in Safari retrieves a fresh snapshot.

## Windows WebRTC relay (recommended for the hosted iPhone PWA)

The Windows relay supports the iZiggi and other private HTTP JPEG/MJPEG network cameras, plus DirectShow-compatible Windows USB webcams and document cameras through the desktop installer. See the [desktop camera selection instructions](../tools/webrtc-relay/desktop/README.md).

The Windows relay retrieves a JPEG only when requested and delivers it through
an encrypted WebRTC data channel to the original hosted PWA. Setup only needs
the friendly PC relay name (JR-Mini-PC by default) and a private pairing code. Both are remembered for automatic Recon connections and reconnections, with no iPhone certificates, separate app URL or
Scriptable wrapper. The PC and iPhone must be on the same trusted local network.
Both need internet access for the public PeerJS signaling broker; camera images
do not transit the broker. See [Windows installation and setup](../tools/webrtc-relay/README.md).

## Direct connection (try this first; no computer required)

1. Mount the camera facing straight down, with the entire 30 × 22 inch board,
   including all four markers, in view. Use even lighting and fixed focus.
2. Open the game on your iPhone before switching Wi-Fi, especially if the
   camera access point has no internet connection. Enable Experimental mode.
3. Join the iZiggi-HD Wi-Fi or the same trusted network as the camera.
   Open the camera's Live-View in Safari (default address: `http://10.10.10.1/`).
4. In Recon's **Camera Connection**, enter the actual JPEG snapshot or MJPEG
   stream URL. Tap **Connect Directly**. The device's settings/web page itself
   is not an image endpoint. The URL is saved on this browser.
5. Allow local-network access if Safari asks. Recon requests fresh frames,
   checks that they decode, then waits for a stable board. A working Live-View
   in its own tab is not proof that the game can read its image pixels.

The snapshot endpoint is verified, but cross-origin access from the hosted
app has not been verified on physical hardware. If the device doesn't expose a readable JPEG/MJPEG
URL, Safari blocks the HTTP request from GitHub Pages, or camera authentication
requires a private session, try the **iPhone camera bridge (Scriptable)** below, or **Use Camera Bridge** for the local computer option. Direct requests
do not send camera credentials; never put usernames/passwords or tokens in the
saved feed URL. The diagnostic distinguishes unreachable/blocked connections,
HTTP errors, non-image responses and invalid image data.

## iPhone camera bridge (Scriptable)

This mode requires no computer or cloud image relay. Install the free Scriptable
app, grant Local Network access in iPhone Settings > Privacy & Security > Local
Network, and connect to the same trusted Wi-Fi as the camera. Create a script
named **Tomb World Solo**, paste the contents of
[`tools/scriptable/TombWorldSolo.js`](../tools/scriptable/TombWorldSolo.js), and
set `CAMERA_IP` to your camera’s local IPv4 address (the example is 192.168.1.10).
Run that script to open the official hosted game with the native camera bridge.
Enable Experimental mode as usual. Recon automatically requests snapshots and
reports progress, errors and stable-image capture. Keep Scriptable open while
playing. The launcher contacts only the configured camera for snapshots, and
passes the bytes directly to the official game's embedded web view. It does not
listen on a network port or upload frames. The camera address can be changed in
the script if the router assigns a new address.

The game uses the same existing tracking engine and AprilTag calibration. The
Scriptable web view may use separate browser storage from Safari, so existing
Safari saves and preferences may not carry over. Standard mode in Safari and
the local computer bridge remain unchanged. The standalone Scriptable snapshot
and repeated canvas-delivery tests were confirmed on the iZiggi; the integrated
launcher still requires device validation.

## Optional computer bridge

1. Mount the camera above the whole 30 × 22 inch playing surface. Keep all four
   corners visible, use even lighting and a fixed camera position.
2. Connect a computer to the camera Wi-Fi or the same trusted network as
   the camera. Open its IP in a desktop browser and sign in; select Live-View.
3. In browser Developer Tools, open Network, reload Live-View, and look for
   the actual JPEG or multipart MJPEG request. Copy its URL (not the settings page).
   If the firmware uses a different format or session-only authentication,
   the current bridge needs a device-specific adapter; share the request URL
   and content type with the maintainer, but never share passwords or cookies.
4. From the checked-out Tomb World repository, verify the source:
   `python tools/camera-bridge/server.py --source "YOUR_DIRECT_IMAGE_URL" --probe`.
   For HTTP Basic/Digest authentication, set the optional environment variables
   `IPEVO_USER` and `IPEVO_PASSWORD` locally beforehand. The probe should report
   a complete JPEG. A login page is not a valid source.
5. Start the bridge with
   `python tools/camera-bridge/server.py --source "YOUR_DIRECT_IMAGE_URL" --bind YOUR_COMPUTER_LAN_IP`.
   Open `http://YOUR_COMPUTER_LAN_IP:8765/` on the iPhone over the same trusted Wi-Fi.
   Allow inbound TCP 8765 only on that trusted private network if necessary.
   Do not expose or port-forward the bridge to the internet. By default it binds
   only to localhost. The camera credentials and images stay on the local network.
6. Enable Experimental mode and start a new game. Browser storage is tied to
   the URL origin, so existing games on GitHub Pages are not automatically
   copied to the bridge address.

GitHub Pages remains available for Standard and the Manual Guide. An HTTPS
hosted app cannot reliably fetch an old unsecured HTTP camera from iPhone Safari
(mixed-content, private-network and cross-origin restrictions). The local bridge
serves the app and images together instead. Offline PWA/service-worker support
may be unavailable on insecure LAN HTTP.

## Corner markers (optional)

Print `Assets/camera-corner-markers.svg` in black and white at actual size.
These are AprilTag 16h5 IDs 0, 1, 2 and 3. Each black square is 30 mm across with a 5 mm
white quiet zone on all four sides (40 mm total). Cut the squares without
removing the white margin. Place each tag's **center** exactly at its physical
board corner, in any order or rotation. Use matte paper and keep all four
entire tags visible, including portions outside the board. Recon infers the
30-inch and 22-inch edges from the board and the square tag geometry, then
chooses a consistent orientation using the IDs. Keep markers at their original
corners during play; changed or missing tags require alignment review. Existing
printed markers are compatible.
For a 3D-printed version, use flat black and white areas with the same geometry.
Larger proportional tags can help when the camera resolution is limited.
The lightweight decoder accepts only exact matches for the four required IDs
and rejects duplicates. Pattern source:
https://github.com/AprilRobotics/apriltag/blob/master/tag16h5.c
If markers are missing or ambiguous, the adjustable crop remains available.
Mission alignment and hatchway review are still required initially.

## During play

Recon automatically requests successive frames when opened. It waits for
three approximately consistent samples, then compares the normalized current
frame with the last confirmed one. It tracks prior miniature appearances and
uses activation history to search for moved operatives. Uncertain identities
require correction; no action is automatically committed based on a frame.
Refresh Camera can reacquire a frame. The Manual Guide remains available
if the feed or calibration fails. Hardware capture speed, camera field of view,
light sensitivity and tracking accuracy require tabletop validation.
