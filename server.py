import os
import json
import re
import urllib.parse
import urllib.request
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith("/api/search") or self.path.startswith("/api/shorts"):
            is_shorts = self.path.startswith("/api/shorts")
            qs = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            q = qs.get("q", [""])[0]
            items = self.search_yt(q, shorts_only=is_shorts)
            body = json.dumps({"items": items}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()

    def search_yt(self, query, shorts_only=False):
        if not query:
            return []
        search_q = f"{query} shorts" if shorts_only else query
        url = "https://www.youtube.com/results?search_query=" + urllib.parse.quote(search_q)
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=8) as resp:
            html = resp.read().decode("utf-8", errors="ignore")
        ids = []
        for vid in re.findall(r'"videoId":"([a-zA-Z0-9_-]{11})"', html):
            if vid not in ids:
                ids.append(vid)
            if len(ids) >= 15:
                break
        label = "Short" if shorts_only else "Video"
        return [{"id": vid, "title": f"{query} - {label}", "channel": "YouTube"} for vid in ids]

if __name__ == "__main__":
    port = int(os.environ.get("PORT"))
    print("Running on 0.0.0.0:{port}")
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
