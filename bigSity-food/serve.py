"""Serve the app locally at http://localhost:5173 with caching turned off,
so the browser always picks up the latest changes.

Run from anywhere:  python bigSity/bigSity-food/serve.py
"""
import functools
import http.server
import pathlib

APP = pathlib.Path(__file__).parent / "app"
PORT = 5173


class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    handler = functools.partial(NoCache, directory=str(APP))
    print(f"bigSity running at http://localhost:{PORT}  (Ctrl+C to stop)")
    http.server.ThreadingHTTPServer(("127.0.0.1", PORT), handler).serve_forever()
