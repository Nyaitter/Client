"""Check startup and Modern Style against local data, without an API server."""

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
        "export const createNyarkDownRenderer = () => ({getEmoji: value => value});"
    ),
    "nap_modules/nyaitter/nyarkdown/dist/nyarkdown.css": "",
}
BOOT_API_CALLS = {"server/status", "server/auth/me"}
JSON_FIXTURES = {
    "server/status": (200, {"client_limits": {}}),
    "server/auth/me": (401, {"error": "Authentication required"}),
    "server/posts/page": (200, {"posts": [], "has_more": False}),
    "server/users/recommended": (200, {"users": []}),
}
TEST_USER = {
    "id": 1, "name": "Browser smoke", "handle_id": "browser-smoke",
    "settings": {"data_saver": True},
}
SIGNED_IN_FIXTURES = {
    "server/auth/me": (200, {"user": TEST_USER}),
    "server/auth/accounts": (200, {"accounts": [TEST_USER]}),
    "server/uploads/storage": (200, {"files": []}),
    "server/verification-applications/me": (200, {"application": None}),
}
ASSETS = {"css", "emoji", "icons", "js", "langs"}
ROOT_FILES = {
    "bootstrap.js", "config.js", "dm-key-code-store.js", "emoji.js",
    "favicon.png", "i18n.js", "logo.png", "manifest.json",
    "manifest.webmanifest", "pwa-icon-192.png", "pwa-icon-512.png",
}


def guest_timeline(page, url):
    page.goto(url, wait_until="domcontentloaded", timeout=10000)
    expect(page.locator("#main-screen")).to_be_visible(timeout=12000)
    expect(page.locator("#login-banner")).to_be_visible()
    empty_text = json.loads((ROOT / "langs/ja.json").read_text(encoding="utf-8"))
    expect(page.locator("#timeline .load-more-trigger")).to_have_text(
        empty_text["pagination.empty_timeline"]
    )


def modern_style(page, url):
    page.goto(f"{url}#settings/ui", wait_until="domcontentloaded", timeout=10000)
    settings = page.get_by_label("UI Style", exact=True)
    appearance = page.locator("html")
    expect(settings).to_be_visible(timeout=12000)
    expect(settings).to_have_value("nyax")
    expect(appearance).to_have_attribute("data-ui-style", "nyax")
    body = page.locator("body")
    expect(body).not_to_have_css("background-color", "rgba(0, 0, 0, 0)")

    settings.select_option("modern")
    expect(appearance).to_have_attribute("data-ui-style", "modern")
    page.wait_for_function(
        "() => localStorage.getItem('nyaitter-ui-style') === 'modern'", timeout=5000
    )
    # Modern places the theme canvas on html rather than in the scrolling body.
    expect(body).to_have_css("background-color", "rgba(0, 0, 0, 0)")

    page.reload(wait_until="domcontentloaded", timeout=10000)
    expect(settings).to_be_visible(timeout=12000)
    expect(settings).to_have_value("modern")
    expect(appearance).to_have_attribute("data-ui-style", "modern")
    expect(body).to_have_css("background-color", "rgba(0, 0, 0, 0)")

    # A narrow viewport should show a dock inside the viewport, not a sidebar.
    page.set_viewport_size({"width": 390, "height": 844})
    dock = page.locator("#left-nav")
    expect(dock.locator('#nav-menu-top > a[href="#"]')).to_be_visible()
    page.wait_for_function(
        """() => {
            const { left, right, top, bottom, width, height } = document
                .getElementById('left-nav').getBoundingClientRect();
            return left > 0 && right < innerWidth && top > innerHeight / 2 &&
                bottom <= innerHeight && width > height;
        }""",
        timeout=5000,
    )


def modern_style_with_glass(page, url):
    modern_style(page, url)
    appearance = page.locator("html")
    settings = page.get_by_label("UI Style", exact=True)
    dock = page.locator("#left-nav")
    engine = page.context.browser.browser_type.name
    for scheme in ("light", "dark"):
        for width in (390, 1100):
            page.set_viewport_size({"width": width, "height": 844})
            page.evaluate(
                """async scheme => {
                    const { applyInterfaceTheme } = await import('./js/modules/theme.js');
                    applyInterfaceTheme(scheme);
                }""",
                scheme,
            )
            expect(appearance).to_have_attribute("data-theme", scheme)
            if engine == "chromium":
                expect(dock).to_have_attribute("data-modern-glass", re.compile("^modern-glass-"))
                assert "url(" in dock.evaluate("node => getComputedStyle(node).backdropFilter")
            else:
                # A working fallback must not rely on a compositor painting the blur.
                panels = page.locator("#left-nav, #page-header, .settings-group-list")
                details = panels.evaluate_all(
                    """nodes => {
                        const canvas = document.createElement("canvas");
                        canvas.width = canvas.height = 1;
                        const ctx = canvas.getContext("2d", {willReadFrequently: true});
                        return nodes.map(node => {
                            const style = getComputedStyle(node);
                            ctx.clearRect(0, 0, 1, 1);
                            ctx.fillStyle = style.backgroundColor;
                            ctx.fillRect(0, 0, 1, 1);
                            return {
                                color: Array.from(ctx.getImageData(0, 0, 1, 1).data),
                                blur: style.backdropFilter || style.webkitBackdropFilter,
                                reference: node.hasAttribute("data-modern-glass"),
                            };
                        });
                    }"""
                )
                assert len(details) >= 2
                for panel in details:
                    r, g, b, alpha = panel["color"]
                    assert 204 <= alpha <= 242, panel
                    assert (max(r, g, b) < 100) == (scheme == "dark"), panel
                    assert not panel["reference"] and "url(" not in panel["blur"], panel
                    assert "blur(" in panel["blur"], panel
    settings.select_option("nyax")
    expect(appearance).to_have_attribute("data-ui-style", "nyax")
    expect(page.locator("[data-modern-glass]")).to_have_count(0)


def run_smoke(browser, sdk, check, *, fixtures=None, required=BOOT_API_CALLS):
    responses = JSON_FIXTURES | (fixtures or {})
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
            elif fixtures and filename == f"server/api/users/{TEST_USER['id']}/icon":
                route.fulfill(path=ROOT / "favicon.png", content_type="image/png")
            elif filename in responses:
                status, data = responses[filename]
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
            "console.error('[smoke bootstrap]', event.detail); });"
        )
        page = context.new_page()
        page.on("pageerror", lambda error: problems.append(f"Uncaught page error: {error}"))
        def record_console(message):
            if message.type == "error" and message.text.startswith(
                ("[smoke bootstrap]", "[startup]", "Routing error:")
            ):
                problems.append(message.text)

        page.on("console", record_console)
        try:
            check(page, f"{ORIGIN}{PREFIX}")
            expect(page.locator("#loading-overlay")).to_be_hidden()
            expect(page.locator("#connection-error-overlay")).to_be_hidden()
            if missing := required - api_calls:
                problems.append(f"Missing API requests: {sorted(missing)}")
            if problems:
                raise AssertionError("Unexpected browser behavior")
        except Exception as error:
            raise RuntimeError(f"{check.__name__}: {error}\nProblems: {problems}") from error


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", choices=["both", "chromium", "webkit"], default="both")
    parser.add_argument("--sdk", type=Path, default=ROOT / SDK_FILE, help="Local Nyaitter.js browser bundle")
    parser.add_argument(
        "--check-modern-glass", action="store_true",
        help="Check glass rendering in a checkout that includes the Modern Style WebKit fix",
    )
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
                run_smoke(browser, sdk, guest_timeline, required=BOOT_API_CALLS | {"server/posts/page"})
                print(f"{engine} {browser.version}: guest timeline OK", flush=True)
                style_check = modern_style_with_glass if args.check_modern_glass else modern_style
                run_smoke(browser, sdk, style_check, fixtures=SIGNED_IN_FIXTURES)
                print(f"{engine} {browser.version}: Modern Style settings and narrow dock OK", flush=True)
                if args.check_modern_glass:
                    print(f"{engine} {browser.version}: Modern Style glass OK", flush=True)


if __name__ == "__main__":
    main()
