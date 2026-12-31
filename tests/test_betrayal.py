"""Mobile setup, mission state and camera bridge for the Archivist."""
import os
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

def test_betrayal():
    with ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=str(ROOT))) as server, sync_playwright() as pw:
        Thread(target=server.serve_forever,daemon=True).start()
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
        page=browser.new_page(viewport={'width':390,'height':665},service_workers='block')
        page.set_default_timeout(5000)
        errors=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        page.add_init_script("localStorage.setItem('tombWorldSolo.experimentalFeatures.v1','on')")
        page.goto(f'http://127.0.0.1:{server.server_port}/')
        for selector in ['#newGameBtn','[data-game-mode=solo]','[data-mission=betrayal]','#setupNext','#setupNext','[data-player-team=deathwatch]','#setupNext','#randomPlayerTeam','#setupNext']:
            page.click(selector)
        assert 'Weapon for all Necron Warriors' in page.locator('#gauss').locator('..').inner_text()
        rows=page.locator('.vault-deployment > label')
        assert rows.count()==3
        bounds=[row.bounding_box() for row in rows.all()]
        assert all(b['y']-a['y']-a['height']>=12 for a,b in zip(bounds,bounds[1:]))
        page.select_option('#gauss','reaper')
        page.check('#setupCameraEnabled')
        page.check('#deployCheck')
        page.evaluate("""()=>{
          window.TombWorldReconTracking.open=(host,c)=>{
            window.scan=[c.missionNumber,c.models.length,c.models.find(m=>m.key==='A').base];
            c.complete({A:{x:1,y:2,r:1}},null,null,{A:{x:130,y:280}});
          };
        }""")
        page.click('#setupNext')
        assert page.evaluate('window.scan')==['13',13,50],errors
        assert 'Artifact' in page.inner_text('.vault')
        page.click('[data-vault-unit=A]')
        page.click('[data-vault-action]:has-text("Shoot")')
        page.click('#vaultRoll')
        page.fill('#dealt','3')
        page.click('#applyCombat')
        assert '4 AP' in page.inner_text('.vault-controls')
        page.click('#vaultEnd')
        page.click('#drawCard')
        assert page.evaluate('document.documentElement.scrollWidth<=390')
        page.reload()
        page.wait_for_selector('.vault')
        assert '12 remaining' in page.text_content('.vault')
        page.click('#gameMenuBtn')
        page.click('#menuAbout')
        assert page.locator('#aboutUpdate').is_hidden()
        page.click('#aboutBack')
        page.click('[data-game-view=play]')
        page.evaluate("""()=>{
          for(let i=0;i<400;i++){
            const b=document.querySelector('.vault-controls [data-vault-unit],#vaultEnd,#drawCard,#nextTurn,#playerFirst,#scoreVault');
            if(!b)break;
            b.click();
          }
        }""")
        assert 'DEFEAT' in page.inner_text('.vault'),errors
        assert 'Hostile' in page.inner_text('.vault')
        assert not errors,errors
        browser.close()
        server.shutdown()
