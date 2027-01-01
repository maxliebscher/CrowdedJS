"""Rebake the fixed distant landscape and soil with local headless Chromium."""
import base64
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from playwright.sync_api import sync_playwright

class Sources(SimpleHTTPRequestHandler):
    def do_GET(self):
        path = Path(self.translate_path(self.path)).resolve()
        if path.suffix not in ('.js', '.html') or not any(
            path.is_relative_to(Path(base).resolve())
            for base in ('node_modules', 'tools/bake', 'src')
        ):
            return self.send_error(404)
        super().do_GET()

    def log_message(self, *args):
        pass

server = ThreadingHTTPServer(('127.0.0.1', 0), Sources)
Thread(target=server.serve_forever, daemon=True).start()
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path='/usr/bin/chromium',
        args=['--use-angle=swiftshader','--enable-unsafe-swiftshader'])
    page = browser.new_page()
    page.on('console', lambda msg: print(msg.text[:1000]))
    page.on('pageerror', lambda e: print(e))
    page.goto(f'http://127.0.0.1:{server.server_port}/tools/bake/index.html')
    page.wait_for_function('window.tiles', timeout=150000)
    for name, data in page.evaluate('window.tiles').items():
        Path('demo', name+'.webp').write_bytes(base64.b64decode(data.split(',')[1]))
    browser.close()
server.shutdown()
