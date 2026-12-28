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

BLOCKED_WORDS = (
    "song", "songs", "music", "dj", "remix", "movie", "trailer", "teaser",
    "comedy", "funny", "roast", "prank", "dance", "status", "whatsapp",
    "gaming", "gameplay", "bgmi", "free fire", "minecraft", "vlog", "reaction",
    "tiktok", "web series", "serial", "kapil", "shayari", "item song"
)


def init_db():
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()
    cur.execute("CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, pw_hash TEXT NOT NULL)")
    cur.execute("CREATE TABLE IF NOT EXISTS subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, name TEXT NOT NULL, topic TEXT NOT NULL, UNIQUE(email, name))")
    cur.execute("CREATE TABLE IF NOT EXISTS library (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, video_id TEXT NOT NULL, title TEXT NOT NULL, channel TEXT NOT NULL, UNIQUE(email, video_id))")
    cur.execute("CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, video_id TEXT NOT NULL, title TEXT NOT NULL, watched_at INTEGER NOT NULL)")
    cur.execute("CREATE TABLE IF NOT EXISTS study_stats (email TEXT PRIMARY KEY, seconds_studied INTEGER NOT NULL DEFAULT 0)")
    cur.execute("CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, updated_at INTEGER NOT NULL)")
    cur.execute("CREATE TABLE IF NOT EXISTS progress (email TEXT NOT NULL, video_id TEXT NOT NULL, title TEXT NOT NULL, completed INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY(email, video_id))")
    conn.commit()
    conn.close()


def hash_password(password, salt):
    return hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), 120000).hex()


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
    return verify_token(morsel.value) if morsel else None


def is_study_safe(text):
    low = (text or "").lower()
    return not any(word in low for word in BLOCKED_WORDS)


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
        if cur.execute("SELECT COUNT(*) FROM subscriptions WHERE email = ?", (email,)).fetchone()[0] == 0:
            cur.executemany(
                "INSERT OR IGNORE INTO subscriptions (email, name, topic) VALUES (?, ?, ?)",
                [
                    (email, "Kids & Basics", "1 2 3 counting kids learning"),
                    (email, "General Knowledge & Exams", "GK current affairs study"),
                    (email, "College & Coding", "study lecture explanation"),
                ],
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
            row = conn.execute("SELECT seconds_studied FROM study_stats WHERE email = ?", (user,)).fetchone()
            conn.close()
            return self.send_json(200, {"email": user, "seconds_studied": row[0] if row else 0})

        if path.startswith("/api/search") or path.startswith("/api/shorts"):
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Login required"})
            qs = urllib.parse.parse_qs(parsed.query)
            raw_q = (qs.get("q", [""])[0] or "").strip()
            if not is_study_safe(raw_q):
                return self.send_json(200, {"items": [], "blocked": True})
            return self.send_json(200, {"items": self.search_yt(raw_q, shorts_only=path.startswith("/api/shorts"))})

        if path == "/api/subscriptions":
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Login required"})
            conn = sqlite3.connect(DB_PATH)
            self.ensure_default_subs(conn, user)
            rows = conn.execute("SELECT id, name, topic FROM subscriptions WHERE email = ? ORDER BY id DESC", (user,)).fetchall()
            conn.close()
            return self.send_json(200, {"items": [{"id": r[0], "name": r[1], "topic": r[2]} for r in rows]})

        if path == "/api/library":
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Login required"})
            conn = sqlite3.connect(DB_PATH)
            rows = conn.execute("SELECT video_id, title, channel FROM library WHERE email = ? ORDER BY id DESC", (user,)).fetchall()
            conn.close()
            return self.send_json(200, {"items": [{"id": r[0], "title": r[1], "channel": r[2]} for r in rows]})

        if path == "/api/history":
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Login required"})
            conn = sqlite3.connect(DB_PATH)
            rows = conn.execute("SELECT video_id, title, watched_at FROM history WHERE email = ? ORDER BY id DESC LIMIT 30", (user,)).fetchall()
            conn.close()
            return self.send_json(200, {"items": [{"id": r[0], "title": r[1], "watched_at": r[2]} for r in rows]})

        if path == "/api/notes":
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Login required"})
            conn = sqlite3.connect(DB_PATH)
            rows = conn.execute("SELECT id, title, body, updated_at FROM notes WHERE email = ? ORDER BY id DESC", (user,)).fetchall()
            conn.close()
            return self.send_json(200, {"items": [{"id": r[0], "title": r[1], "body": r[2], "updated_at": r[3]} for r in rows]})

        if path == "/api/progress":
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Login required"})
            conn = sqlite3.connect(DB_PATH)
            rows = conn.execute("SELECT video_id, title, completed, updated_at FROM progress WHERE email = ? ORDER BY updated_at DESC", (user,)).fetchall()
            conn.close()
            items = [{"id": r[0], "title": r[1], "completed": bool(r[2]), "updated_at": r[3]} for r in rows]
            done = sum(1 for x in items if x["completed"])
            return self.send_json(200, {"items": items, "completed_count": done, "total_count": len(items)})

        super().do_GET()

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path

        if path == "/api/logout":
            return self.send_json(200, {"ok": True}, [("Set-Cookie", "st_session=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax")])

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
                try:
                    cur.execute("INSERT INTO users (email, salt, pw_hash) VALUES (?, ?, ?)", (email, salt, hash_password(password, salt)))
                    conn.commit()
                    self.ensure_default_subs(conn, email)
                except sqlite3.IntegrityError:
                    conn.close()
                    return self.send_json(409, {"error": "Account already exists"})
            else:
                row = cur.execute("SELECT salt, pw_hash FROM users WHERE email = ?", (email,)).fetchone()
                if not row or not hmac.compare_digest(hash_password(password, row[0]), row[1]):
                    conn.close()
                    return self.send_json(401, {"error": "Invalid email or password"})
                self.ensure_default_subs(conn, email)
            conn.close()
            token = make_token(email)
            return self.send_json(200, {"email": email}, [("Set-Cookie", f"st_session={token}; Path=/; Max-Age={SESSION_TTL}; HttpOnly; SameSite=Lax")])

        user = get_session_user(self.headers)
        if not user:
            return self.send_json(401, {"error": "Login required"})

        try:
            data = self.read_json()
        except Exception:
            return self.send_json(400, {"error": "Invalid JSON"})

        conn = sqlite3.connect(DB_PATH)
        if path == "/api/subscriptions":
            name = (data.get("name") or "").strip()
            topic = (data.get("topic") or name).strip()
            if name and is_study_safe(name):
                conn.execute("INSERT OR IGNORE INTO subscriptions (email, name, topic) VALUES (?, ?, ?)", (user, name, topic))
                conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})

        if path == "/api/library":
            vid = (data.get("id") or "").strip()
            if vid:
                conn.execute("INSERT OR IGNORE INTO library (email, video_id, title, channel) VALUES (?, ?, ?, ?)", (user, vid, (data.get("title") or "Study Video").strip(), (data.get("channel") or "StudyTube").strip()))
                conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})

        if path == "/api/history":
            vid = (data.get("id") or "").strip()
            if vid:
                conn.execute("INSERT INTO history (email, video_id, title, watched_at) VALUES (?, ?, ?, ?)", (user, vid, (data.get("title") or "Study Video").strip(), int(time.time())))
                conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})

        if path == "/api/notes":
            title = (data.get("title") or "Study Note").strip()
            body = (data.get("body") or "").strip()
            if body:
                conn.execute("INSERT INTO notes (email, title, body, updated_at) VALUES (?, ?, ?, ?)", (user, title, body, int(time.time())))
                conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})

        if path == "/api/progress":
            vid = (data.get("id") or "").strip()
            if vid:
                conn.execute(
                    """
                    INSERT INTO progress (email, video_id, title, completed, updated_at) VALUES (?, ?, ?, ?, ?)
                    ON CONFLICT(email, video_id) DO UPDATE SET title=excluded.title, completed=excluded.completed, updated_at=excluded.updated_at
                    """,
                    (user, vid, (data.get("title") or "Study Video").strip(), 1 if data.get("completed") else 0, int(time.time())),
                )
                conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})

        if path == "/api/study-time":
            delta = int(data.get("seconds") or 0)
            if delta <= 0 or delta > 3600:
                conn.close()
                return self.send_json(400, {"error": "Invalid seconds"})
            conn.execute(
                "INSERT INTO study_stats (email, seconds_studied) VALUES (?, ?) ON CONFLICT(email) DO UPDATE SET seconds_studied = seconds_studied + excluded.seconds_studied",
                (user, delta),
            )
            conn.commit()
            total = conn.execute("SELECT seconds_studied FROM study_stats WHERE email = ?", (user,)).fetchone()[0]
            conn.close()
            return self.send_json(200, {"seconds_studied": total})

        conn.close()
        self.send_json(404, {"error": "Not found"})

    def do_DELETE(self):
        user = get_session_user(self.headers)
        if not user:
            return self.send_json(401, {"error": "Login required"})
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        conn = sqlite3.connect(DB_PATH)
        if parsed.path == "/api/subscriptions":
            conn.execute("DELETE FROM subscriptions WHERE email = ? AND id = ?", (user, qs.get("id", [""])[0]))
        elif parsed.path == "/api/library":
            conn.execute("DELETE FROM library WHERE email = ? AND video_id = ?", (user, qs.get("id", [""])[0]))
        elif parsed.path == "/api/notes":
            conn.execute("DELETE FROM notes WHERE email = ? AND id = ?", (user, qs.get("id", [""])[0]))
        else:
            conn.close()
            return self.send_json(404, {"error": "Not found"})
        conn.commit()
        conn.close()
        self.send_json(200, {"ok": True})

    def search_yt(self, query, shorts_only=False):
        base = query if query else "study education learning"
        search_q = f"{base} shorts" if shorts_only else base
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
            if len(ids) >= 12:
                break
        label = "Study Short" if shorts_only else "Study"
        return [{"id": vid, "title": f"{base} — {label}", "channel": "StudyTube"} for vid in ids]


if __name__ == "__main__":
    init_db()
    port = int(os.environ.get("PORT", 5500))
    print(f"Running on 0.0.0.0:{port}")
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
