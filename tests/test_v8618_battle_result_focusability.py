"""Exercise accessibility on the current battle result screen, not old source markup."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SOURCE = (ROOT / "app.js").read_text().rstrip()
HOOK = """
window.__battleResultFixture = {
  ready: () => Boolean(playerManifest?.teams?.length && missions?.length),
  show: outcome => {
    state = initialState();
    Object.assign(state, {screen:'game', tab:'play', missionId:'shifting-labyrinth', gameEnd:outcome});
    render();
  }
};
"""


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


def test_victory_and_defeat_are_readable_but_not_tabbable():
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
            page.wait_for_function("window.__battleResultFixture?.ready()")
            for outcome in ("victory", "defeat"):
                page.evaluate("outcome => __battleResultFixture.show(outcome)", outcome)
                heading = page.get_by_role("heading", name=f"MISSION {outcome.upper()}", exact=True)
                assert heading.is_visible()
                assert heading.evaluate("element => element.tabIndex === -1")
                assert heading.evaluate("element => getComputedStyle(element).cursor !== 'pointer'")
                assert page.locator(".game-end-image").get_attribute("alt") == ""
                page.wait_for_function("document.activeElement.id === 'reviewCompletedMission'")
                page.keyboard.press("Tab")
                assert page.evaluate("document.activeElement.id") == "gameEndNewGame"
                page.keyboard.press("Shift+Tab")
                assert page.evaluate("document.activeElement.id") == "reviewCompletedMission"
                page.get_by_role("button", name="Review Mission", exact=True).click()
                assert page.get_by_role("dialog").filter(has_text="Outcome:").is_visible()
                page.get_by_role("button", name="Done", exact=True).click()
            assert not errors, errors
    finally:
        server.shutdown()


if __name__ == "__main__":
    test_victory_and_defeat_are_readable_but_not_tabbable()
