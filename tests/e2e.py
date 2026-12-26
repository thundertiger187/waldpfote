import http.server
import os
import socketserver
import threading
import time
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
SCREENS = ROOT / "screens"
SCREENS.mkdir(exist_ok=True)


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(DOCS), **kwargs)

    def log_message(self, format, *args):
        pass


def start_server():
    httpd = socketserver.TCPServer(("127.0.0.1", 0), QuietHandler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def assert_non_blank(img_path: Path):
    img = Image.open(img_path).convert("RGB")
    extrema = img.getextrema()
    spread = sum(hi - lo for lo, hi in extrema)
    assert spread > 80, f"Screenshot {img_path.name} looks blank/flat (spread={spread})"


def main():
    httpd, port = start_server()
    url = f"http://127.0.0.1:{port}/index.html"
    console_errors = []
    page_errors = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                executable_path="/usr/bin/google-chrome",
                headless=True,
                args=[
                    "--use-gl=angle",
                    "--use-angle=swiftshader",
                    "--enable-webgl",
                    "--ignore-gpu-blocklist",
                ],
            )

            # 1. Portrait Mobile Viewport (Samsung S21 FE class: 390x844)
            context = browser.new_context(
                viewport={"width": 390, "height": 844},
                has_touch=True,
                is_mobile=True,
            )
            page = context.new_page()
            page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: page_errors.append(str(e)))

            page.goto(url, wait_until="networkidle")
            page.wait_for_selector("#btn-play")
            time.sleep(0.9)

            # Screenshot 1: Start screen over live 3D forest
            s1 = SCREENS / "01_start.png"
            page.screenshot(path=str(s1))
            assert_non_blank(s1)

            # Start game
            page.click("#btn-play")
            page.wait_for_selector("#hud:not(.hidden)")
            time.sleep(0.8)

            # Verify WebGL canvas has rendered non-blank pixels
            canvas_ok = page.evaluate("""() => {
                const c = document.getElementById('webgl-canvas');
                return c && c.width > 0 && c.height > 0 && !!window.__WALDPFOTE__;
            }""")
            assert canvas_ok, "WebGL canvas or game hook missing"

            # Screenshot 2: Forest ground-level 18 cm squirrel POV with foreground paws & acorns
            page.evaluate("window.__WALDPFOTE__.teleport(-2.0, 2.35, -17.8, -3.05, 0.04)")
            time.sleep(0.6)
            s2 = SCREENS / "02_wald_pov.png"
            page.screenshot(path=str(s2))
            assert_non_blank(s2)

            # Test touch joystick drag moves the squirrel
            st_before = page.evaluate("window.__WALDPFOTE__.getState()")
            joy_box = page.locator("#joystick-zone").bounding_box()
            cx = joy_box["x"] + joy_box["width"] / 2
            cy = joy_box["y"] + joy_box["height"] / 2
            page.mouse.move(cx, cy)
            page.mouse.down()
            page.mouse.move(cx, cy - 30, steps=6)
            time.sleep(0.45)
            page.mouse.up()
            st_after = page.evaluate("window.__WALDPFOTE__.getState()")
            moved = ((st_after["x"] - st_before["x"]) ** 2 + (st_after["z"] - st_before["z"]) ** 2) ** 0.5
            assert moved > 0.15, f"Joystick did not move squirrel (moved={moved:.3f})"

            # Test nut pickup & bury
            page.evaluate("window.__WALDPFOTE__.teleport(-1.8, 2.0, -15.6, 0, 0)")
            time.sleep(0.25)
            page.evaluate("window.__WALDPFOTE__.triggerInteract()")
            time.sleep(0.2)
            st_carry = page.evaluate("window.__WALDPFOTE__.getState()")
            assert st_carry["carrying"] is True, "Expected squirrel to pick up acorn"
            page.evaluate("window.__WALDPFOTE__.triggerInteract()")
            time.sleep(0.2)
            st_buried = page.evaluate("window.__WALDPFOTE__.getState()")
            assert st_buried["stashes"] == 1, f"Expected 1 buried stash, got {st_buried['stashes']}"

            # Test trunk climbing & canopy view
            page.evaluate("window.__WALDPFOTE__.teleport(-1.5, 4.5, -12.7, 0.2, 0.05)")
            time.sleep(0.25)
            page.evaluate("window.__WALDPFOTE__.triggerClimb()")
            time.sleep(0.35)
            st_climb = page.evaluate("window.__WALDPFOTE__.getState()")
            assert st_climb["climbing"] is True, "Expected climbing state on oak trunk"

            # Screenshot 3: Elevated canopy / climbing view
            page.evaluate("window.__WALDPFOTE__.teleport(-4.2, 6.2, -12.2, -2.5, -0.15)")
            time.sleep(0.6)
            s3 = SCREENS / "03_baumkrone_klettern.png"
            page.screenshot(path=str(s3))
            assert_non_blank(s3)

            # Screenshot 5: Settings / Pause modal & install prompt check
            page.click("#btn-pause")
            page.wait_for_selector("#pause-screen:not(.hidden)")
            page.select_option("#sel-lighting", "daylight")
            page.check("#chk-stabilize")
            page.click("#btn-install-pause")
            time.sleep(0.35)
            install_note = page.locator("#install-note").inner_text()
            assert len(install_note) > 10, "Expected install note feedback"
            s5 = SCREENS / "05_einstellungen.png"
            page.screenshot(path=str(s5))
            assert_non_blank(s5)

            # Restore golden hour and resume
            page.select_option("#sel-lighting", "golden-hour")
            page.click("#btn-resume")
            context.close()

            # 2. Landscape Mobile Viewport (844x390) for Town-Edge Road & Houses
            ctx_land = browser.new_context(
                viewport={"width": 844, "height": 390},
                has_touch=True,
                is_mobile=True,
            )
            page2 = ctx_land.new_page()
            page2.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
            page2.on("pageerror", lambda e: page_errors.append(str(e)))
            page2.goto(url, wait_until="networkidle")
            page2.click("#btn-play")
            page2.wait_for_selector("#hud:not(.hidden)")
            # Position squirrel near park edge overlooking wooden fence, paved road, cars, power lines & houses
            page2.evaluate("window.__WALDPFOTE__.teleport(-10.0, 1.48, 22.0, -2.75, -0.04)")
            time.sleep(0.9)
            s4 = SCREENS / "04_stadtrand_strasse.png"
            page2.screenshot(path=str(s4))
            assert_non_blank(s4)

            ctx_land.close()
            browser.close()

        assert not console_errors, f"Console errors: {console_errors}"
        assert not page_errors, f"Page errors: {page_errors}"
        print("E2E OK: 5 screenshots captured, 0 console errors, 0 page errors.")
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    main()
