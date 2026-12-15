// Run in Scriptable on the iPhone, connected to the same Wi-Fi as the iZiggi.
// Set this to the camera's local IPv4 address if it changes.
const CAMERA_IP = '192.168.1.10';
const GAME_URL = 'https://imthekeymaster.github.io/TombWorldSoloGuide/?camera=scriptable';
const web = new WebView();
await web.loadURL(GAME_URL);
if (!await web.evaluateJavaScript("typeof window.TombWorldCamera?.takeNativeRequest === 'function'")) {
  throw Error('The hosted game does not have the iPhone Camera Bridge yet. Check your Wi-Fi and retry after updating Tomb World Solo.');
}
let closed = false;
const presentation = web.present(true).then(() => { closed = true; }, () => { closed = true; });
// Never accept an address from the web page. Only give the official game frames.
const trusted = `location.origin === 'https://imthekeymaster.github.io' &&
  ['/TombWorldSoloGuide/', '/TombWorldSoloGuide/index.html'].includes(location.pathname) &&
  new URLSearchParams(location.search).get('camera') === 'scriptable'`;
const pause = () => new Promise(resolve => Timer.schedule(350, false, () => resolve()));
while (!closed) {
  let id;
  try {
    id = await web.evaluateJavaScript(`(${trusted}) ? window.TombWorldCamera?.takeNativeRequest?.() || null : null`);
  } catch (e) {
    await pause();
    continue;
  }
  if (!id) { await pause(); continue; }
  let base64 = null, error = null;
  try {
    const req = new Request(`http://${CAMERA_IP}:8080/?action=snapshot&n=${Date.now()}`);
    req.timeoutInterval = 8;
    const data = await req.load();
    if (req.response && req.response.statusCode !== 200) throw Error('Camera returned HTTP ' + req.response.statusCode);
    base64 = data.toBase64String();
    if (!base64.startsWith('/9j/') || base64.length > 16 * 1024 * 1024) throw Error('Camera did not return a valid-sized JPEG.');
  } catch (e) { error = String(e); base64 = null; }
  if (closed) break;
  try {
    await web.evaluateJavaScript(`(${trusted}) && window.TombWorldCamera?.finishNativeRequest?.(${JSON.stringify(id)}, ${JSON.stringify(base64)}, ${JSON.stringify(error)})`);
  } catch (e) { console.log('Camera response could not be delivered: ' + e); }
}
await presentation;
