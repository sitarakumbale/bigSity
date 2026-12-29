"""TEST ONLY: build a copy of the app wired to the fake Supabase (tools/mock-supabase.js)
and serve it at http://localhost:5174, so sign-in, syncing and the friends' link can be tried
without a real Supabase project. The real app in ../app is not changed.

Run:  python bigSity/bigSity-food/tools/make_test_app.py <output folder>
"""
import functools
import http.server
import pathlib
import shutil
import sys

HERE = pathlib.Path(__file__).parent
APP = HERE.parent / "app"
out = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else HERE / "_test-app"

if out.exists():
    shutil.rmtree(out)
shutil.copytree(APP, out)
shutil.copy(HERE / "mock-supabase.js", out / "vendor" / "supabase" / "supabase.js")
(out / "js" / "config.js").write_text(
    'export const SUPABASE_URL = "https://mock.local";\nexport const SUPABASE_ANON_KEY = "mock";\n', encoding="utf-8"
)


class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


print(f"Test copy (fake Supabase) at http://localhost:5174  from {out}")
http.server.ThreadingHTTPServer(("127.0.0.1", 5174), functools.partial(NoCache, directory=str(out))).serve_forever()
