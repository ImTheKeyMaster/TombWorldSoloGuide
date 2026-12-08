# Experimental overhead camera

The wireless iZiggi-HD exposes Live-View through its web interface, normally
`http://10.10.10.1` when connected to its own Wi-Fi. The direct image/stream URL
for CDVW-011P firmware has not been verified with physical hardware. Do not
assume the settings page is a JPEG endpoint.

## First-time connection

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

Print `Assets/camera-corner-markers.svg` in color at actual size, cut the four
individual squares, and place their **centers** exactly at the physical board
corners. The long 30-inch edge runs from magenta (top left) to cyan (top right).
Yellow is bottom right; blue is bottom left. The squares are 30 mm across.
Use matte paper and ensure the full squares are visible, including the portions
outside the board. Colors must be distinct from the terrain. The marker order
defines the normalized board orientation even if the camera is rotated.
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
