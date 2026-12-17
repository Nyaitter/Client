"""Run the guest landing page against local data, without an API server."""

import argparse
import json
import os
from pathlib import Path
import re
import socket
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
ORIGIN = "http://localhost:4173"
PREFIX = "/client/"
SDK_FILE = "nap_modules/nyaitter/nyaitter.js/dist/nyaitter.js"
NAP_FIXTURES = {
    "nap_modules/nyaitter/nap/client/nap-page.js": (
        "export const createNapPage = () => ({"
        "storedVersions: async () => ['smoke'], latest: async () => null"
        "}); export const ensurePersistentStorage = async () => {};"
    ),
    "nap_modules/nyaitter/nyaitterui/dist/nyaitter-ui.js": "",
    "nap_modules/nyaitter/nyaitterui/dist/nyaitter-ui.css": "",
    "nap_modules/nyaitter/nyarkdown/dist/index.js": (
        "export const createNyarkDownRenderer = () => ({});"
    ),
    "nap_modules/nyaitter/nyarkdown/dist/nyarkdown.css": "",
}
REQUIRED_API_CALLS = {"server/status", "server/auth/me", "server/posts/page"}
JSON_FIXTURES = {
    "server/status": (200, {"client_limits": {}}),
    "server/auth/me": (401, {"error": "Authentication required"}),
    "server/posts/page": (200, {"posts": [], "has_more": False}),
    "server/users/recommended": (200, {"users": []}),
}
ASSETS = {"css", "emoji", "icons", "js", "langs"}
ROOT_FILES = {
    "bootstrap.js", "config.js", "dm-key-code-store.js", "emoji.js",
    "favicon.png", "i18n.js", "logo.png", "manifest.json",
    "manifest.webmanifest", "pwa-icon-192.png", "pwa-icon-512.png",
}


def run_smoke(browser, sdk):
    problems = []
    api_calls = set()
    with browser.new_context(service_workers="block", locale="ja-JP") as context:
        def route_request(route):
            request = route.request
            url = urlsplit(request.url)
            if f"{url.scheme}://{url.netloc}" != ORIGIN:
                route.abort()
                return
            if request.method != "GET" or not url.path.startswith(PREFIX):
                problems.append(f"Unexpected local request: {request.method} {url.path}")
                route.fulfill(status=404)
                return

            filename = url.path[len(PREFIX):]
            if not filename:
                # Stop speculative DNS/connection setup before the test page is parsed.
                html = (ROOT / "index.html").read_text(encoding="utf-8")
                html = re.sub(r'<link\s+rel="(?:preconnect|dns-prefetch)"[^>]*>', "", html)
                route.fulfill(content_type="text/html; charset=utf-8", body=html)
            elif filename == SDK_FILE:
                route.fulfill(path=sdk, content_type="application/javascript")
            elif filename in NAP_FIXTURES:
                content_type = "text/css" if filename.endswith(".css") else "application/javascript"
                route.fulfill(content_type=content_type, body=NAP_FIXTURES[filename])
            elif filename in JSON_FIXTURES:
                status, data = JSON_FIXTURES[filename]
                api_calls.add(filename)
                route.fulfill(status=status, json=data)
            else:
                file = (ROOT / filename).resolve()
                if (
                    (filename in ROOT_FILES or filename.split("/")[0] in ASSETS)
                    and file.is_relative_to(ROOT)
                    and file.is_file()
                ):
                    route.fulfill(path=file)
                else:
                    problems.append(f"Missing fixture or local asset: {url.path}")
                    route.fulfill(status=404)

        context.route("**/*", route_request)
        context.route_web_socket("**/*", lambda ws: ws.close())
        context.add_init_script(
            "addEventListener('nyaitter-bootstrap-error', event => {"
            "window.smokeBootError = String(event.detail); });"
        )
        page = context.new_page()
        page.on("pageerror", lambda error: problems.append(f"Uncaught page error: {error}"))
        try:
            page.goto(f"{ORIGIN}{PREFIX}", wait_until="domcontentloaded", timeout=10000)
            expect(page.locator("#main-screen")).to_be_visible(timeout=12000)
            expect(page.locator("#login-banner")).to_be_visible()
            expect(page.locator("#loading-overlay")).to_be_hidden()
            empty_text = json.loads((ROOT / "langs/ja.json").read_text(encoding="utf-8"))
            expect(page.locator("#timeline .load-more-trigger")).to_have_text(
                empty_text["pagination.empty_timeline"]
            )
            expect(page.locator("#connection-error-overlay")).to_be_hidden()
            if missing := REQUIRED_API_CALLS - api_calls:
                problems.append(f"Missing API requests: {sorted(missing)}")
            if problems:
                raise AssertionError("Unexpected browser behavior")
        except Exception as error:
            boot_error = page.evaluate("window.smokeBootError")
            raise RuntimeError(f"{error}\nBootstrap error: {boot_error}\nProblems: {problems}") from error


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", choices=["both", "chromium", "webkit"], default="both")
    parser.add_argument("--sdk", type=Path, default=ROOT / SDK_FILE, help="Local Nyaitter.js browser bundle")
    args = parser.parse_args()
    sdk = args.sdk.resolve()
    if not sdk.is_file():
        parser.error("Nyaitter.js not found: pass --sdk /path/to/dist/nyaitter.js")

    engines = ["chromium", "webkit"] if args.browser == "both" else [args.browser]
    # An unlistened loopback port gives any unrouted traffic nowhere to go.
    with socket.socket() as proxy_guard, sync_playwright() as playwright:
        proxy_guard.bind(("127.0.0.1", 0))
        proxy = {"server": f"http://127.0.0.1:{proxy_guard.getsockname()[1]}"}
        for engine in engines:
            options = {"proxy": proxy}
            if executable := os.environ.get(f"{engine.upper()}_PATH"):
                options["executable_path"] = executable
            with getattr(playwright, engine).launch(**options) as browser:
                run_smoke(browser, sdk)
                print(f"{engine} {browser.version}: guest timeline OK", flush=True)


if __name__ == "__main__":
    main()
