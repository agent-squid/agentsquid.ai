"""Local live preview. Only completed static builds are served."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

root = Path(__file__).resolve().parents[1]
squid = Path(os.environ.get("SQUID_REPO_ROOT", root.parent / "squid")).resolve()
sources = ["demo", "partials", "images", "blog", "docs", "scripts/build-site.mjs"]
current = None
previous = None
error = ""


def inputs():
    for path in root.iterdir():
        if path.is_file() and path.suffix in {".html", ".png", ".json", ".js", ".sh"} or path.name == "CNAME":
            yield path
    for name in sources:
        yield root / name


def signature():
    files = [*inputs(), squid / "ui", squid / "LICENSE"]
    return sorted((str(f), f.stat().st_mtime_ns, f.stat().st_size)
                  for p in files for f in (p.rglob("*") if p.is_dir() else [p])
                  if f.is_file() and f.name != ".DS_Store")


def rebuild():
    global current, previous, error
    build = Path(tempfile.mkdtemp(dir=workspace))
    try:
        for src in inputs():
            dest = build / src.relative_to(root)
            dest.parent.mkdir(exist_ok=True, parents=True)
            (shutil.copytree if src.is_dir() else shutil.copy2)(src, dest)
        subprocess.run(["node", "scripts/build-site.mjs"], cwd=build, check=True,
                       env=dict(os.environ, SQUID_REPO_ROOT=str(squid)))
        site = build / "_site"
        for page in site.rglob("*.html"):
            if page.relative_to(site).parts[0].startswith("demo"):
                continue
            script = """<script>
setInterval(async () => {
  try {
    const response = await fetch('/__preview', {cache:'no-store'});
    if (!response.ok) return;
    const {version, error} = await response.json();
    if (version !== 'BUILD_ID') location.reload();
    if (error) document.title = 'Build failed — see terminal';
  } catch {}
}, 900);
</script>""".replace("BUILD_ID", build.name)
            page.write_text(page.read_text().replace("</body>", script + "</body>"))
        old, previous, current = previous, current, site
        error = ""
        if old:
            shutil.rmtree(old.parent, ignore_errors=True)
    except Exception:
        shutil.rmtree(build, ignore_errors=True)
        raise


def watch():
    global error
    last = initial
    while True:
        time.sleep(.65)
        try:
            now = signature()
            if now != last:
                last = now
                rebuild()
        except Exception as exc:
            error = str(exc)
            print(error, flush=True)


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args):
        super().__init__(*args, directory=str(current))

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def do_GET(self):
        path = urlsplit(self.path).path
        if path == "/__preview":
            import json
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(json.dumps(dict(version=current.parent.name, error=error)).encode())
            return
        if path == "/":
            self.path = "/intro.html"
        super().do_GET()

    def log_request(self, code="-", size="-"):
        if self.path != "/__preview":
            super().log_request(code, size)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8080)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as workspace:
        initial = signature()
        rebuild()
        server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
        threading.Thread(target=watch, daemon=True).start()
        print(f"http://127.0.0.1:{args.port}/intro.html", flush=True)
        server.serve_forever()
