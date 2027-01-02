"""Exercise the first relay capture under virtual time, without a physical camera."""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]


def test_camera_startup():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
        page.clock.install(time="2026-01-01T00:00:00Z")
        page.clock.pause_at("2026-01-01T00:00:01Z")
        page.set_content('<html data-camera="on"><body><div id="host"></div></body></html>')
        for name in ["styles.css", "battlefield-recon.css", "battlefield-tracking.css"]:
            page.add_style_tag(path=str(ROOT / name))
        for name in ["camera-feed.js", "battlefield-tracking.js"]:
            page.add_script_tag(path=str(ROOT / name))
        page.evaluate("""()=>{
          window.scan=(newSession=true,setup=false)=>{
            window.calls=0;
            if(newSession)window.token={};
            TombWorldReconTracking.open(document.querySelector('#host'),{
              token,setup,models:[],activated:[],ready:[],turn:1,scanKey:'1',
              valid:()=>true,actionOrder:()=>[],manual:()=>{},accept:()=>{},complete:()=>{}
            });
          };
          window.failure='PC relay: Camera unreachable or identity mismatch. Check power, Wi-Fi, camera IP and MAC in setup.';
          window.available=false;
          TombWorldCamera.isWebRTC=()=>true;
          TombWorldCamera.frame=async signal=>{
            calls++;
            if(!available)throw Error(failure);
            const c=document.createElement('canvas');c.width=600;c.height=440;
            c.getContext('2d').fillRect(0,0,600,440);return c;
          };
          scan();
        }""")
        status = page.locator(".rt-camera-state")
        refresh = page.locator(".rt-refresh")
        assert "120s remaining" in status.inner_text()
        assert refresh.inner_text() == "Cancel" and refresh.is_visible()
        assert page.evaluate("document.documentElement.scrollWidth<=390")
        page.clock.run_for(64000)
        assert page.evaluate("calls") == 13 and "56s remaining" in status.inner_text()
        page.evaluate("available=true")
        page.clock.run_for(2100)
        assert page.evaluate("calls") == 16 and "connected" in status.inner_text().lower(), status.inner_text()
        page.evaluate("available=false; scan(false)")
        page.clock.run_for(6000)
        assert page.evaluate("calls") == 1 and "unreachable" in status.inner_text()
        page.evaluate("scan(true,true)")
        refresh.evaluate("button=>button.click()")
        page.clock.run_for(6000)
        assert page.evaluate("calls") == 1 and "cancelled" in status.inner_text()
        refresh.evaluate("button=>button.click()")
        page.clock.run_for(121000)
        assert page.evaluate("calls") == 25 and "timed out" in status.inner_text()
        assert "identity mismatch" in status.inner_text() and refresh.is_enabled()
        page.evaluate("failure='Invalid pairing code';scan()")
        assert status.inner_text() == "Invalid pairing code"
        page.evaluate("""()=>{
          failure='WebRTC snapshot timed out. Check the camera and relay log.';
          scan();
        }""")
        page.evaluate("""()=>{
          TombWorldCamera.frame=signal=>new Promise((resolve,reject)=>{
            window.pending=signal;
            signal.addEventListener('abort',()=>reject(Error('Cancelled')));
          });
        }""")
        page.clock.run_for(5100)
        refresh.evaluate("button=>button.click()")
        assert page.evaluate("pending.aborted") and "cancelled" in status.inner_text()
        assert not errors, errors
        browser.close()


if __name__ == "__main__":
    test_camera_startup()
