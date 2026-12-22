import argparse
import html
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def check(browser, directory, source, width, height):
    probe = Path(__file__).with_name("guide-check.js").read_text(encoding="utf-8")
    page = source.replace("</body>", f"<script>{probe}</script></body>")
    file = directory / "check.html"
    file.write_text(page, encoding="utf-8")
    args = [
        browser, "--headless", "--disable-background-networking", "--disable-component-update",
        "--disable-sync", "--no-first-run", "--no-default-browser-check", "--disable-gpu",
        f"--user-data-dir={directory / 'profile'}", f"--window-size={width},{height}",
        "--dump-dom", file.as_uri(),
    ]
    reply = subprocess.run(args, cwd=ROOT, capture_output=True, text=True, timeout=30)
    match = re.search(r'<pre id="verification">(.*?)</pre>', reply.stdout, flags=re.DOTALL)
    if not match:
        raise AssertionError(f"Browser did not finish checks at {width}px\n{reply.stderr[-1200:]}")
    result = json.loads(html.unescape(match[1]))
    assert reply.returncode == 0 and not result.get("error"), result
    print(f"{width} × {height} passed {result['checks']} passenger checks")


def main():
    parser = argparse.ArgumentParser(description="Exercise the standalone guide locally in headless Chromium")
    parser.add_argument("file", type=Path, default=ROOT / "build" / "bracken.html", nargs="?")
    parser.add_argument("--browser", default="chromium")
    args = parser.parse_args()
    browser = shutil.which(args.browser)
    if not browser:
        parser.error("Pass --browser with a local Chromium executable")
    source = args.file.read_text(encoding="utf-8")
    assert "<script src=" not in source and "<link " not in source
    with tempfile.TemporaryDirectory(dir=ROOT / "build") as directory:
        for width, height in [(1366, 850), (920, 740), (390, 844), (320, 680)]:
            check(browser, Path(directory), source, width, height)


if __name__ == "__main__":
    main()
