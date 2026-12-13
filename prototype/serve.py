"""Serve the prototype on http://127.0.0.1:8765/ with caching disabled, so edits always show on reload."""
import functools, http.server, os

class NoCache(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()

root = os.path.dirname(os.path.abspath(__file__))
handler = functools.partial(NoCache, directory=root)
http.server.ThreadingHTTPServer(("127.0.0.1", 8765), handler).serve_forever()
