"""Optional Chromium integration test; run only in an authorized dev checkout.
Requires Python Playwright and its Chromium browser. No external API calls.
Usage from repository root: python scripts/practice_browser_smoke.py
"""
import json
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1] / "public"
PACKAGE = json.dumps({"version": 1, "questions": [
    {"prompt": "2 + 2?", "choices": ["3", "4"], "key": 1, "explanation": "2 + 2 = 4."}
]})

class Handler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      ".mjs": "text/javascript; charset=utf-8"}

def main():
    server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Handler, directory=str(ROOT)))
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    origin = f"http://127.0.0.1:{server.server_port}"
    calls, violations, errors = [], [], []
    try:
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page(viewport={"width": 390, "height": 844},
                                    service_workers="block")
            page.on("pageerror", lambda error: errors.append(str(error)))

            def route_request(route):
                request = route.request
                url = request.url
                if not url.startswith(origin + "/"):
                    violations.append(url)
                    return route.abort()
                path = url[len(origin):]
                if not path.startswith("/api/"):
                    return route.continue_()
                calls.append(path)
                if path == "/api/auth/session":
                    body = {"required": True, "authenticated": True, "csrf": "test"}
                elif path == "/api/models":
                    body = {"defaultModel": "mock/model"}
                elif path == "/api/agents":
                    body = {"defaultAgent": "mock-agent"}
                elif path == "/api/chat":
                    sent = request.post_data_json
                    assert request.headers.get("x-hafize-csrf") == "test"
                    assert len(sent["messages"]) == 1
                    assert "Temel geometri" in sent["messages"][0]["content"]
                    assert "memory" not in sent and "tools" not in sent
                    body = {"content": PACKAGE}
                else:
                    violations.append(path)
                    return route.abort()
                return route.fulfill(status=200, json=body)

            page.route("**/*", route_request)
            page.goto(origin + "/practice/index.html")
            loc = page.locator
            expect(loc("#begin")).to_be_disabled()
            expect(loc("#gen-start")).to_be_disabled()
            loc("#example").click()
            loc("#begin").click()
            loc("#choices button").first.click()
            expect(loc("#feedback")).to_contain_text("Tekrar gözden")
            loc("#next").click()
            expect(loc("#score")).to_contain_text("1 yanlış")
            loc("#retry").click()
            loc("#choices button").nth(2).click()
            loc("#next").click()
            expect(loc("#score")).to_contain_text("%100")
            expect(loc("#first-score")).to_contain_text("%0")
            loc("#edit").click()
            assert not calls, "Local practice must not call APIs"
            loc("#gen-consent").check()
            loc("#gen-start").click()
            expect(loc("#gen-status")).to_contain_text("özgün soru geldi")
            expect(loc("#accept-pack")).to_be_disabled()
            loc("#preview-pack").click()
            expect(loc("#review-pack")).to_be_enabled()
            loc("#review-pack").check()
            loc("#accept-pack").click()
            expect(loc("#bank-count")).to_contain_text("2 / 2")
            assert sorted(calls) == sorted(["/api/auth/session", "/api/models", "/api/agents", "/api/chat"])
            assert not errors, errors
            assert not violations, violations
            assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
            browser.close()
            print("Chromium smoke passed (mock provider, no external network).")
    finally:
        server.shutdown()
        server.server_close()
        thread.join()

if __name__ == "__main__":
    main()
