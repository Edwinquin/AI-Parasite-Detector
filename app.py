from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import os


PORT = int(os.environ.get("PORT", "8501"))
ROOT = Path(__file__).resolve().parent


class AppHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


if __name__ == "__main__":
    print(f"AI Parasite Detector prototype running at http://localhost:{PORT}")
    ThreadingHTTPServer(("0.0.0.0", PORT), AppHandler).serve_forever()
