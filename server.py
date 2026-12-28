import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import time
import urllib.parse
import urllib.request
from http.cookies import SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

DB_PATH = os.environ.get("DB_PATH", "studytube.db")
SECRET = os.environ.get("AUTH_SECRET", "studytube-dev-secret-change-me").encode("utf-8")
SESSION_TTL = 60 * 60 * 24 * 7


def init_db():
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            salt TEXT NOT NULL,
            pw_hash TEXT NOT NULL
        )
        """
    )
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS subscriptions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL,
            name TEXT NOT NULL,
            topic TEXT NOT NULL,
            UNIQUE(email, name)
        )
        """
    )
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS library (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL,
            video_id TEXT NOT NULL,
            title TEXT NOT NULL,
            channel TEXT NOT NULL,
            UNIQUE(email, video_id)
        )
        """
    )
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS history (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT NOT NULL,
            video_id TEXT NOT NULL,
            title TEXT NOT NULL,
            watched_at INTEGER NOT NULL
        )
        """
    )
    cur.execute(
        """
        CREATE TABLE IF NOT EXISTS study_stats (
            email TEXT PRIMARY KEY,
            seconds_studied INTEGER NOT NULL DEFAULT 0
        )
        """
    )
    conn.commit()
    conn.close()


def hash_password(password, salt):
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120000)
    return dk.hex()


def make_token(email):
    exp = int(time.time()) + SESSION_TTL
    payload = base64.urlsafe_b64encode(json.dumps({"e": email, "exp": exp}).encode("utf-8")).decode("ascii")
    sig = hmac.new(SECRET, payload.encode("ascii"), hashlib.sha256).hexdigest()
    return f"{payload}.{sig}"


def verify_token(token):
    if not token or "." not in token:
        return None
    payload, sig = token.rsplit(".", 1)
    expected = hmac.new(SECRET, payload.encode("ascii"), hashlib.sha256).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    try:
        data = json.loads(base64.urlsafe_b64decode(payload.encode("ascii")).decode("utf-8"))
        if int(data.get("exp", 0)) < int(time.time()):
            return None
        email = (data.get("e") or "").strip().lower()
        return email if "@" in email else None
    except Exception:
        return None


def get_session_user(headers):
    cookie_hdr = headers.get("Cookie")
    if not cookie_hdr:
        return None
    cookie = SimpleCookie()
    try:
        cookie.load(cookie_hdr)
    except Exception:
        return None
    morsel = cookie.get("st_session")
    if not morsel:
        return None
    return verify_token(morsel.value)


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

    def ensure_default_subs(self, conn, email):
        cur = conn.cursor()
        cur.execute("SELECT COUNT(*) FROM subscriptions WHERE email = ?", (email,))
        if cur.fetchone()[0] == 0:
            defaults = [
                (email, "StudyHub", "SQL tutorial"),
                (email, "Code Academy", "Python tutorial"),
                (email, "Digital Logic Lab", "digital electronics"),
            ]
            cur.executemany(
                "INSERT OR IGNORE INTO subscriptions (email, name, topic) VALUES (?, ?, ?)",
                defaults,
            )
            conn.commit()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/me":
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Unauthorized"})
            conn = sqlite3.connect(DB_PATH)
            self.ensure_default_subs(conn, user)
            cur = conn.cursor()
            cur.execute("SELECT seconds_studied FROM study_stats WHERE email = ?", (user,))
            row = cur.fetchone()
            conn.close()
            return self.send_json(200, {"email": user, "seconds_studied": row[0] if row else 0})

        if path.startswith("/api/search") or path.startswith("/api/shorts"):
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Login required"})
            is_shorts = path.startswith("/api/shorts")
            qs = urllib.parse.parse_qs(parsed.query)
            q = qs.get("q", [""])[0]
            items = self.search_yt(q, shorts_only=is_shorts)
            return self.send_json(200, {"items": items})

        if path == "/api/subscriptions":
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Login required"})
            conn = sqlite3.connect(DB_PATH)
            self.ensure_default_subs(conn, user)
            rows = conn.execute(
                "SELECT id, name, topic FROM subscriptions WHERE email = ? ORDER BY id DESC",
                (user,),
            ).fetchall()
            conn.close()
            return self.send_json(200, {"items": [{"id": r[0], "name": r[1], "topic": r[2]} for r in rows]})

        if path == "/api/library":
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Login required"})
            conn = sqlite3.connect(DB_PATH)
            rows = conn.execute(
                "SELECT video_id, title, channel FROM library WHERE email = ? ORDER BY id DESC",
                (user,),
            ).fetchall()
            conn.close()
            return self.send_json(200, {"items": [{"id": r[0], "title": r[1], "channel": r[2]} for r in rows]})

        if path == "/api/history":
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Login required"})
            conn = sqlite3.connect(DB_PATH)
            rows = conn.execute(
                "SELECT video_id, title, watched_at FROM history WHERE email = ? ORDER BY id DESC LIMIT 30",
                (user,),
            ).fetchall()
            conn.close()
            return self.send_json(200, {"items": [{"id": r[0], "title": r[1], "watched_at": r[2]} for r in rows]})

        super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/logout":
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
                    self.ensure_default_subs(conn, email)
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
                self.ensure_default_subs(conn, email)

            conn.close()
            token = make_token(email)
            cookie_val = f"st_session={token}; Path=/; Max-Age={SESSION_TTL}; HttpOnly; SameSite=Lax"
            return self.send_json(200, {"email": email}, [("Set-Cookie", cookie_val)])

        user = get_session_user(self.headers)
        if not user:
            return self.send_json(401, {"error": "Login required"})

        try:
            data = self.read_json()
        except Exception:
            return self.send_json(400, {"error": "Invalid JSON"})

        if path == "/api/subscriptions":
            name = (data.get("name") or "").strip()
            topic = (data.get("topic") or name).strip()
            if not name:
                return self.send_json(400, {"error": "Channel name required"})
            conn = sqlite3.connect(DB_PATH)
            conn.execute(
                "INSERT OR IGNORE INTO subscriptions (email, name, topic) VALUES (?, ?, ?)",
                (user, name, topic),
            )
            conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})

        if path == "/api/library":
            vid = (data.get("id") or "").strip()
            title = (data.get("title") or "Video").strip()
            channel = (data.get("channel") or "StudyTube").strip()
            if not vid:
                return self.send_json(400, {"error": "Video id required"})
            conn = sqlite3.connect(DB_PATH)
            conn.execute(
                "INSERT OR IGNORE INTO library (email, video_id, title, channel) VALUES (?, ?, ?, ?)",
                (user, vid, title, channel),
            )
            conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})

        if path == "/api/history":
            vid = (data.get("id") or "").strip()
            title = (data.get("title") or "Video").strip()
            if not vid:
                return self.send_json(400, {"error": "Video id required"})
            conn = sqlite3.connect(DB_PATH)
            conn.execute(
                "INSERT INTO history (email, video_id, title, watched_at) VALUES (?, ?, ?, ?)",
                (user, vid, title, int(time.time())),
            )
            conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})

        if path == "/api/study-time":
            delta = int(data.get("seconds") or 0)
            if delta <= 0 or delta > 3600:
                return self.send_json(400, {"error": "Invalid seconds"})
            conn = sqlite3.connect(DB_PATH)
            conn.execute(
                """
                INSERT INTO study_stats (email, seconds_studied) VALUES (?, ?)
                ON CONFLICT(email) DO UPDATE SET seconds_studied = seconds_studied + excluded.seconds_studied
                """,
                (user, delta),
            )
            conn.commit()
            total = conn.execute("SELECT seconds_studied FROM study_stats WHERE email = ?", (user,)).fetchone()[0]
            conn.close()
            return self.send_json(200, {"seconds_studied": total})

        self.send_json(404, {"error": "Not found"})

    def do_DELETE(self):
        user = get_session_user(self.headers)
        if not user:
            return self.send_json(401, {"error": "Login required"})
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        conn = sqlite3.connect(DB_PATH)
        if parsed.path == "/api/subscriptions":
            sub_id = qs.get("id", [""])[0]
            conn.execute("DELETE FROM subscriptions WHERE email = ? AND id = ?", (user, sub_id))
            conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})
        if parsed.path == "/api/library":
            vid = qs.get("id", [""])[0]
            conn.execute("DELETE FROM library WHERE email = ? AND video_id = ?", (user, vid))
            conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})
        conn.close()
        self.send_json(404, {"error": "Not found"})

    def search_yt(self, query, shorts_only=False):
        if not query:
            return []
        search_q = f"{query} shorts" if shorts_only else query
        url = "https://www.youtube.com/results?search_query=" + urllib.parse.quote(search_q)
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        try:
            with urllib.request.urlopen(req, timeout=8) as resp:
                html = resp.read().decode("utf-8", errors="ignore")
        except Exception:
            return []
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
