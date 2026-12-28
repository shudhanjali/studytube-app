import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import urllib.parse
import urllib.request
from http.cookies import SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

DB_PATH = os.environ.get("DB_PATH", "studytube.db")
SESSIONS = {}


def init_db():
    conn = sqlite3.connect(DB_PATH)
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            salt TEXT NOT NULL,
            pw_hash TEXT NOT NULL
        )
        """
    )
    conn.commit()
    conn.close()


def hash_password(password, salt):
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120000)
    return dk.hex()


def get_session_user(headers):
    cookie_hdr = headers.get("Cookie")
    if not cookie_hdr:
        return None
    cookie = SimpleCookie()
    cookie.load(cookie_hdr)
    morsel = cookie.get("st_session")
    if not morsel:
        return None
    return SESSIONS.get(morsel.value)


class Handler(SimpleHTTPRequestHandler):
    def send_json(self, status, payload, extra_headers=None):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        if extra_headers:
            for k, v in extra_headers:
                self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(raw.decode("utf-8"))

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/me":
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Unauthorized"})
            return self.send_json(200, {"email": user})

        if path.startswith("/api/search") or path.startswith("/api/shorts"):
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Login required"})
            is_shorts = path.startswith("/api/shorts")
            qs = urllib.parse.parse_qs(parsed.query)
            q = qs.get("q", [""])[0]
            items = self.search_yt(q, shorts_only=is_shorts)
            return self.send_json(200, {"items": items})

        super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/logout":
            cookie_hdr = self.headers.get("Cookie", "")
            cookie = SimpleCookie()
            cookie.load(cookie_hdr)
            if "st_session" in cookie:
                SESSIONS.pop(cookie["st_session"].value, None)
            return self.send_json(
                200,
                {"ok": True},
                [("Set-Cookie", "st_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax")],
            )

        if path in ("/api/signup", "/api/login"):
            try:
                data = self.read_json()
            except Exception:
                return self.send_json(400, {"error": "Invalid JSON"})

            email = (data.get("email") or "").strip().lower()
            password = data.get("password") or ""
            if "@" not in email or len(password) < 6:
                return self.send_json(400, {"error": "Valid email and 6+ char password required"})

            conn = sqlite3.connect(DB_PATH)
            cur = conn.cursor()

            if path == "/api/signup":
                salt = secrets.token_hex(16)
                pw_hash = hash_password(password, salt)
                try:
                    cur.execute(
                        "INSERT INTO users (email, salt, pw_hash) VALUES (?, ?, ?)",
                        (email, salt, pw_hash),
                    )
                    conn.commit()
                except sqlite3.IntegrityError:
                    conn.close()
                    return self.send_json(409, {"error": "Account already exists"})
            else:
                cur.execute("SELECT salt, pw_hash FROM users WHERE email = ?", (email,))
                row = cur.fetchone()
                if not row:
                    conn.close()
                    return self.send_json(401, {"error": "Invalid email or password"})
                salt, stored_hash = row
                if not hmac.compare_digest(hash_password(password, salt), stored_hash):
                    conn.close()
                    return self.send_json(401, {"error": "Invalid email or password"})

            conn.close()
            token = secrets.token_urlsafe(32)
            SESSIONS[token] = email
            cookie_val = f"st_session={token}; Path=/; HttpOnly; SameSite=Lax; Secure"
            return self.send_json(200, {"email": email}, [("Set-Cookie", cookie_val)])

        self.send_json(404, {"error": "Not found"})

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
        return [{"id": vid, "title": f"{query} - {label}", "channel": "StudyTube"} for vid in ids]


if __name__ == "__main__":
    init_db()
    port = int(os.environ.get("PORT", 5500))
    print(f"Running on 0.0.0.0:{port}")
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
