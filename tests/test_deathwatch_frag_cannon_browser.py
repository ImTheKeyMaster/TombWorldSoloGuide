"""Exercise the actual shooting wizard with a Deathwatch Bombard and fixed dice."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright


ROOT = Path(__file__).resolve().parents[1]
SOURCE = (ROOT / "app.js").read_text().rstrip()
HOOK = r"""
  const originalRequestDiceResults = requestDiceResults;
  window.__fragFixture = {
    ready: () => Boolean(playerManifest?.teams?.length && missions?.length),
    open: async experimental => {
      closeModal();
      state = initialState();
      Object.assign(state, {gameMode:'solo', screen:'game', tab:'play', phase:'between',
        turningPoint:1, missionId:'shifting-labyrinth', playerTeamId:'deathwatch'});
      await loadPlayerTeamData('deathwatch');
      state.playerRoster = ['bombard'];
      state.playerCount = state.playerReady = 1;
      initializePlayerWounds();
      const target = createNpo('Necron Warrior', undefined, {ready:true});
      Object.assign(target, {deployed:true, battlefieldState:'deployed', dormant:false});
      state.roster = [target];
      requestDiceResults = request => {
        if (request.title === 'ATTACK ROLL' && request.count === 4) return [6, 4, 3, 2];
        if (request.title === 'DEFENSE ROLL' && request.count === 2) return [2, 2];
        return originalRequestDiceResults(request);
      };
      setExperimentalFeatures(experimental);
      showPendingPlayerAttackWizard({playerOperativeId:'bombard'}, 'shoot', ()=>{}, ()=>{}, target.id);
    }
  };
"""


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def test_deathwatch_frag_cannon_shooting_wizard():
    assert SOURCE.endswith("})();")
    app = SOURCE[:-5] + HOOK + "})();"
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=ROOT))
    Thread(target=server.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            page = browser.new_page(viewport={"width": 390, "height": 844},
                                    has_touch=True, service_workers="block")
            errors = []
            page.on("pageerror", lambda error: errors.append(str(error)))
            page.route("**/app.js?*", lambda route: route.fulfill(
                content_type="application/javascript", body=app))
            page.route("**/analytics.js?*", lambda route: route.fulfill(
                content_type="application/javascript", body=""))
            page.goto(f"http://127.0.0.1:{server.server_port}/index.html",
                      wait_until="domcontentloaded")
            page.wait_for_function("window.__fragFixture?.ready()")
            for experimental in (False, True):
                page.evaluate("mode => __fragFixture.open(mode)", experimental)
                picker = page.locator("#playerWeaponSelect")
                summary = page.locator("#playerWeaponSummary")
                picker.select_option(label="Frag cannon (shrapnel)")
                text = summary.inner_text()
                assert 'Torrent 2"' in text and "5 dice · 3+ · 4/5" in text
                assert "Rending" not in text and "Piercing" not in text
                picker.select_option(label="Frag cannon (shell)")
                text = summary.inner_text()
                assert "4 dice · 3+ · 5/7" in text
                assert "Piercing 1:" in text and "Rending: Handled automatically." in text
                page.locator("#openCombatResolution").click()
                applied = page.locator(".combat-applied-rules")
                applied.wait_for(state="visible")
                assert "Rending: 1 normal success became a critical success." in applied.inner_text()
                assert "Piercing 1: defense dice 3 → 2." in applied.inner_text()
            assert not errors, errors
    finally:
        server.shutdown()


if __name__ == "__main__":
    test_deathwatch_frag_cannon_shooting_wizard()
