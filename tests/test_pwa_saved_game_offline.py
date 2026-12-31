"""Cold-reopen a real saved battle after a failed optional download and a retry."""
import re
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
OPTIONAL_PORTRAIT = "/Assets/Images/TombUI/DeathKorps/Death_Korps_gunner_flamer.png"
SAVE_KEY = "tombWorldBattleGuide.v1"

SETUP = (
    "#newGameBtn", "[data-game-mode=solo]", "[data-mission=shifting-labyrinth]",
    "#setupNext", "#checkAllSetup", "#setupNext", "[data-player-team=deathwatch]",
    "#setupNext",
    # Keep the offline regression independent of the random roster generator.
    # The only leader (Sergeant) is auto-selected; add one Gravis and three specialists.
    "[data-roster-category-toggle=gravis]", "[data-select-player=breacher]",
    "[data-roster-category-toggle=specialists]", "[data-select-player=aegis]",
    "[data-select-player=blademaster]", "[data-select-player=marksman]",
    "#setupNext", "#setupNext",
    "#checkAllDeployment", "#setupNext", "#beginGame",
)


class OfflineFixtureServer(ThreadingHTTPServer):
    reject_portrait = True
    blocked_portrait_requests = 0


class OfflineFixtureHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_GET(self):
        if self.server.reject_portrait and urlsplit(self.path).path == OPTIONAL_PORTRAIT:
            self.server.blocked_portrait_requests += 1
            self.send_error(503, "Test optional portrait unavailable")
            return
        super().do_GET()


def saved_battle(page):
    return page.evaluate("key => JSON.parse(localStorage.getItem(key))", SAVE_KEY)


def prepare_optional_media(page):
    # Ask the real service worker to start immediately instead of waiting for
    # the standalone PWA's timer. No app code or cache implementation is mocked.
    return page.evaluate("""() => new Promise(resolve => {
        const receive = ({data}) => {
          if (['OFFLINE_INSTALL_ERROR', 'OFFLINE_INSTALL_COMPLETE', 'OFFLINE_PACKAGE_READY'].includes(data?.type)) {
            navigator.serviceWorker.removeEventListener('message', receive);
            clearTimeout(timer);
            resolve(data.type);
          }
        };
        const timer = setTimeout(() => {
          navigator.serviceWorker.removeEventListener('message', receive);
          resolve('timed out');
        }, 25000);
        navigator.serviceWorker.addEventListener('message', receive);
        navigator.serviceWorker.controller.postMessage({type:'ENSURE_OFFLINE_PACKAGE'});
    })""")


def reopen_offline(context, previous_page, url):
    previous_page.close()
    context.set_offline(True)
    page = context.new_page()
    response = page.goto(url, wait_until="domcontentloaded")
    assert response.ok and response.from_service_worker
    assert page.evaluate("navigator.onLine === false")
    page.locator(".next-card").wait_for()
    assert page.locator(".startup-recovery").count() == 0
    return page


def test_saved_game_reopens_and_remains_playable_offline():
    server = OfflineFixtureServer(("127.0.0.1", 0), partial(OfflineFixtureHandler, directory=ROOT))
    Thread(target=server.serve_forever, daemon=True).start()
    base_url = f"http://127.0.0.1:{server.server_port}"
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            context = browser.new_context(viewport={"width": 390, "height": 844},
                                          is_mobile=True, has_touch=True)
            # Disable narration so the gameplay walkthrough is not blocked by
            # its transcript dialog. All battle state is created through the UI.
            context.add_init_script("localStorage.setItem('tombWorldBattleGuide.gameAudioEnabled','false')")
            page = context.new_page()
            page.goto(base_url, wait_until="domcontentloaded")
            page.wait_for_function("Boolean(navigator.serviceWorker.controller)")
            for selector in SETUP:
                page.locator(selector).click()

            completion = page.get_by_role("button", name="Strategy Phase Complete", exact=True)
            completion.wait_for()
            expected = saved_battle(page)
            assert expected["missionId"] == "shifting-labyrinth"
            assert expected["turningPoint"] == 1
            assert expected["phase"] == "strategy"
            assert len(expected["playerRoster"]) == 5
            assert expected["playerTeamId"] == "deathwatch"
            # Simulate one required file going missing while the shell and save
            # remain. A successful online restart must repair the cache before
            # the browser loses its network connection.
            team_file = "./Player_Operatives/DeathWatch.json"
            assert page.evaluate("""async path => {
                const names = await caches.keys();
                const cache = await caches.open(names.find(name => name.startsWith('tomb-world-battle-guide-')));
                return cache.delete(path);
            }""", team_file)
            page.close()
            page = context.new_page()
            page.goto(f"{base_url}/?online=repair", wait_until="domcontentloaded")
            page.get_by_role("button", name="Strategy Phase Complete", exact=True).wait_for()
            assert page.evaluate("async path => Boolean(await caches.match(path))", team_file), (
                "Online reopen did not restore the missing team file to the offline cache"
            )
            assert prepare_optional_media(page) == "OFFLINE_INSTALL_ERROR"
            assert server.blocked_portrait_requests >= 1
            assert not page.evaluate("async () => Boolean(await caches.match('./__offline-package-complete__'))")

            page = reopen_offline(context, page, f"{base_url}/?offline=interrupted")
            for field in ("missionId", "turningPoint", "phase", "threat", "playerRoster", "playerWounds", "roster", "journal"):
                assert saved_battle(page)[field] == expected[field], field

            page.get_by_role("button", name="Strategy Phase Complete", exact=True).click()
            page.wait_for_function("key => JSON.parse(localStorage.getItem(key))?.phase === 'firefight'",
                                   arg=SAVE_KEY)
            progressed = saved_battle(page)
            assert progressed["turningPoint"] == 1
            assert progressed["playerRoster"] == expected["playerRoster"]

            context.set_offline(False)
            server.reject_portrait = False
            assert prepare_optional_media(page) == "OFFLINE_INSTALL_COMPLETE"
            assert page.evaluate("async () => Boolean(await caches.match('./__offline-package-complete__'))")
            assert prepare_optional_media(page) == "OFFLINE_PACKAGE_READY"
            page = reopen_offline(context, page, f"{base_url}/?offline=complete")
            assert page.get_by_role("heading", name=re.compile(r"^(Deathwatch|Necron) Activation$")).is_visible()
            assert saved_battle(page)["phase"] == "firefight"
            assert saved_battle(page)["playerRoster"] == progressed["playerRoster"]
            assert saved_battle(page)["journal"] == progressed["journal"]
    finally:
        server.shutdown()
        server.server_close()


def test_update_recovers_stale_html_and_missing_waiting_cache():
    """Serve an older start page until the worker explicitly requests its release."""
    version = re.search(r"const APP_VERSION = '([^']+)'", (ROOT/'app.js').read_text()).group(1)
    newer = version.rsplit('.', 1)[0] + '.' + str(int(version.split('.')[-1])+1)

    class UpgradeHandler(OfflineFixtureHandler):
        def do_GET(self):
            url = urlsplit(self.path)
            name = url.path.lstrip('/') or 'index.html'
            if self.server.upgrade and (name in ('service-worker.js', 'app.js') or
                                       (name == 'index.html' and 'release=' in url.query)):
                data = (ROOT/name).read_bytes().replace(version.encode(), newer.encode())
                self.send_response(200)
                self.send_header('Content-Type', self.guess_type(name))
                self.send_header('Cache-Control', 'no-store')
                self.send_header('Content-Length', str(len(data)))
                self.end_headers()
                self.wfile.write(data)
                return
            super().do_GET()

    with OfflineFixtureServer(('127.0.0.1', 0), partial(UpgradeHandler, directory=str(ROOT))) as server:
        server.upgrade = False
        server.reject_portrait = False
        Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch()
                context = browser.new_context(viewport={'width':390, 'height':665}, is_mobile=True)
                page = context.new_page()
                page.goto(f'http://127.0.0.1:{server.server_port}/')
                page.wait_for_function('!!navigator.serviceWorker.controller')
                for selector in ('#newGameBtn','[data-game-mode=solo]','[data-mission=destroy-sarcophagus]','#gameMenuBtn'):
                    page.click(selector)
                assert page.locator('#checkForUpdates').count()==0
                page.click('#menuAbout')
                assert page.locator('#aboutUpdate').is_hidden()
                page.click('#aboutBack')
                server.upgrade = True
                page.click('#menuAbout')
                page.wait_for_selector('#aboutUpdate',state='visible')
                assert page.evaluate('key=>caches.delete(key)', 'tomb-world-battle-guide-'+newer)
                with page.expect_navigation():
                    page.click('#aboutUpdate')
                for offline in (False, True):
                    if offline:
                        context.set_offline(True)
                        page.reload(wait_until='domcontentloaded')
                    page.wait_for_function("v=>document.querySelector('.version')?.textContent.toLowerCase()==='v'+v", arg=newer)
                    assert saved_battle(page)['missionId']=='destroy-sarcophagus'
                browser.close()
        finally:
            server.shutdown()


if __name__ == "__main__":
    test_update_recovers_stale_html_and_missing_waiting_cache()
    test_saved_game_reopens_and_remains_playable_offline()
