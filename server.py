import base64
import hashlib
import hmac
import html as html_lib
import json
import os
import random
import re
import secrets
import shutil
import sqlite3
import time
import urllib.parse
import urllib.request
from http.cookies import SimpleCookie
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

DB_PATH = os.environ.get("DB_PATH", "studytube.db")
SECRET = os.environ.get("AUTH_SECRET", "studytube-dev-secret-change-me").encode("utf-8")
GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "").strip()
SESSION_TTL = 60 * 60 * 24 * 7

BLOCKED_WORDS = (
    "song", "songs", "music", "dj", "remix", "movie", "trailer", "teaser",
    "comedy", "funny", "roast", "prank", "dance", "status", "whatsapp",
    "gaming", "gameplay", "bgmi", "free fire", "minecraft", "vlog", "reaction",
    "tiktok", "web series", "serial", "kapil", "shayari", "item song"
)

STUDY_DEFINITIONS = {
    "dsa": "DSA (Data Structures and Algorithms) डेटा को सही तरीके से store करने (Array, Linked List, Stack, Queue, Tree, Graph) और process करने की तकनीक है।",
    "dbms": "DBMS (Database Management System) डेटा को tables में store, query (SQL) और manage करने का सिस्टम है।",
    "sql": "SQL relational database से डेटा निकालने, डालने, बदलने और जोड़ने की भाषा है।",
    "os": "Operating System (OS) यूज़र और हार्डवेयर के बीच का bridge है—CPU, memory और processes संभालता है।",
    "oops": "OOPs कोड को Class, Object, Inheritance, Encapsulation और Polymorphism में बाँटने का तरीका है।",
}


def backup_db_if_exists():
    if os.path.exists(DB_PATH) and os.path.getsize(DB_PATH) > 0:
        try:
            shutil.copy2(DB_PATH, f"{DB_PATH}.bak")
        except Exception:
            pass


def init_db():
    backup_db_if_exists()
    conn = sqlite3.connect(DB_PATH)
    cur = conn.cursor()
    cur.execute("CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, pw_hash TEXT NOT NULL)")
    cur.execute("CREATE TABLE IF NOT EXISTS subscriptions (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, name TEXT NOT NULL, topic TEXT NOT NULL, UNIQUE(email, name))")
    cur.execute("CREATE TABLE IF NOT EXISTS library (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, video_id TEXT NOT NULL, title TEXT NOT NULL, channel TEXT NOT NULL, UNIQUE(email, video_id))")
    cur.execute("CREATE TABLE IF NOT EXISTS history (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, video_id TEXT NOT NULL, title TEXT NOT NULL, watched_at INTEGER NOT NULL)")
    cur.execute("CREATE TABLE IF NOT EXISTS study_stats (email TEXT PRIMARY KEY, seconds_studied INTEGER NOT NULL DEFAULT 0)")
    cur.execute("CREATE TABLE IF NOT EXISTS notes (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, updated_at INTEGER NOT NULL)")
    cur.execute("CREATE TABLE IF NOT EXISTS progress (email TEXT NOT NULL, video_id TEXT NOT NULL, title TEXT NOT NULL, completed INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, PRIMARY KEY(email, video_id))")
    cur.execute("CREATE TABLE IF NOT EXISTS ai_feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, prompt TEXT NOT NULL, rating TEXT NOT NULL, created_at INTEGER NOT NULL)")
    cur.execute("CREATE TABLE IF NOT EXISTS community_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL, subject TEXT NOT NULL, message TEXT NOT NULL, created_at INTEGER NOT NULL)")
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


def call_gemini_text(prompt):
    if not GEMINI_API_KEY:
        return None
    try:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key={urllib.parse.quote(GEMINI_API_KEY)}"
        payload = {"contents": [{"parts": [{"text": prompt}]}]}
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=14) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return (
            data.get("candidates", [{}])[0]
            .get("content", {})
            .get("parts", [{}])[0]
            .get("text", "")
            .strip()
        )
    except Exception:
        return None


def generate_tutor_answer(prompt):
    low = prompt.lower()
    gemini_reply = call_gemini_text(
        f"You are a concise study tutor for students. Explain clearly in Hindi/English mix with examples and verify note: {prompt}"
    )
    if gemini_reply:
        return gemini_reply, "gemini"

    for key, desc in STUDY_DEFINITIONS.items():
        if re.search(rf"\b{re.escape(key)}\b", low):
            return f"{desc}\n\nStudy Plan: 1) परिभाषा और उदाहरण लिखें 2) MCQs हल करें 3) Textbook से verify करें।", "built-in"

    return (
        f'"{prompt}" का सीधा अर्थ और तैयारी का तरीका:\n'
        f"1) Core definition और उदाहरण समझें।\n"
        f"2) Notes में key points लिखें।\n"
        f"3) MCQs हल करें और textbook से verify करें।"
    ), "built-in"


def generate_quiz_questions(topic, count=10, offset=0):
    topic_clean = (topic or "General Study").strip()[:80]
    ai_raw = call_gemini_text(
        f"Generate {count} fresh study MCQ questions on '{topic_clean}' (offset {offset}). "
        f"Return strictly JSON array of objects with keys: q, opts (4 strings), ans (0..3). No markdown."
    )
    if ai_raw:
        clean = re.sub(r"^```(?:json)?|```$", "", ai_raw.strip(), flags=re.MULTILINE).strip()
        try:
            parsed = json.loads(clean)
            if isinstance(parsed, list) and parsed:
                valid = []
                for item in parsed[:count]:
                    opts = item.get("opts")
                    if item.get("q") and isinstance(opts, list) and len(opts) == 4:
                        ans = int(item.get("ans", 0))
                        valid.append({"q": str(item["q"]), "opts": [str(o) for o in opts], "ans": ans if 0 <= ans < 4 else 0})
                if valid:
                    return valid, "gemini"
        except Exception:
            pass

    rng = random.Random(f"{topic_clean.lower()}:{offset}:{int(time.time() // 5)}")
    templates = [
        ("{t} में time/space trade-off का क्या अर्थ है?", ["तेज़ execution के लिए extra memory", "Memory बचाकर code delete करना", "Syntax error बढ़ाना", "Loop बंद करना"], 0),
        ("{t} के concept को exam में verify करने का भरोसेमंद स्रोत क्या है?", ["Textbook / official syllabus", "Random comment", "अंदाज़ा", "बिना पढ़े tick"], 0),
        ("{t} में normalization या modularity का मुख्य लाभ क्या है?", ["Redundancy कम और maintenance आसान", "File size बढ़ाना", "Bugs छिपाना", "Output रोकना"], 0),
        ("{t} की practice के लिए active recall क्यों ज़रूरी है?", ["बिना देखे याद करने से retention बढ़ता है", "पेज पलटने से समय बचता है", "Notes की ज़रूरत नहीं", "Exam cancel होता है"], 0),
        ("{t} में edge cases test न करने से क्या समस्या आती है?", ["Hidden bugs और wrong answers", "Compile तेज़ होता है", "RAM कम लगती है", "कोई असर नहीं"], 0),
    ]
    out = []
    for i in range(count):
        if (i + 1) % 3 == 0:
            a = rng.randint(11, 49)
            b = rng.randint(3, 12)
            ans_val = a * b
            opts = [str(ans_val), str(ans_val + b), str(max(1, ans_val - b)), str(ans_val + 10)]
            rng.shuffle(opts)
            out.append({"q": f"[{topic_clean} #{offset + i + 1}] {a} × {b} = ?", "opts": opts, "ans": opts.index(str(ans_val))})
        else:
            tpl_q, tpl_opts, correct_idx = templates[(offset + i) % len(templates)]
            correct_str = tpl_opts[correct_idx]
            opts = list(tpl_opts)
            rng.shuffle(opts)
            out.append({"q": f"[{topic_clean} #{offset + i + 1}] " + tpl_q.format(t=topic_clean), "opts": opts, "ans": opts.index(correct_str)})
    return out, "built-in"


class ReusableThreadingHTTPServer(ThreadingHTTPServer):
    allow_reuse_address = True


class Handler(SimpleHTTPRequestHandler):
    def send_json(self, status, payload, extra_headers=None):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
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

        if path == "/api/health":
            return self.send_json(200, {"ok": True, "backup_exists": os.path.exists(f"{DB_PATH}.bak"), "ai_live": bool(GEMINI_API_KEY)})

        if path == "/api/me":
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Unauthorized"})
            conn = sqlite3.connect(DB_PATH)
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
            rows = conn.execute("SELECT video_id, title, watched_at FROM history WHERE email = ? ORDER BY id DESC", (user,)).fetchall()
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

        if path == "/api/account-summary":
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Login required"})
            conn = sqlite3.connect(DB_PATH)
            notes_c = conn.execute("SELECT COUNT(*) FROM notes WHERE email = ?", (user,)).fetchone()[0]
            lib_c = conn.execute("SELECT COUNT(*) FROM library WHERE email = ?", (user,)).fetchone()[0]
            prog_c = conn.execute("SELECT COUNT(*) FROM progress WHERE email = ? AND completed = 1", (user,)).fetchone()[0]
            sec_r = conn.execute("SELECT seconds_studied FROM study_stats WHERE email = ?", (user,)).fetchone()
            conn.close()
            return self.send_json(200, {"email": user, "notes": notes_c, "bookmarks": lib_c, "completed": prog_c, "seconds_studied": sec_r[0] if sec_r else 0})

        if path == "/api/community":
            user = get_session_user(self.headers)
            if not user:
                return self.send_json(401, {"error": "Login required"})
            conn = sqlite3.connect(DB_PATH)
            rows = conn.execute("SELECT id, subject, message, created_at FROM community_posts ORDER BY id DESC", (user,)).fetchall()
            conn.close()
            return self.send_json(200, {"items": [{"id": r[0], "author": "Student", "subject": r[1], "message": r[2], "created_at": r[3]} for r in rows]})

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
                except sqlite3.IntegrityError:
                    conn.close()
                    return self.send_json(409, {"error": "Account already exists"})
            else:
                row = cur.execute("SELECT salt, pw_hash FROM users WHERE email = ?", (email,)).fetchone()
                if not row or not hmac.compare_digest(hash_password(password, row[0]), row[1]):
                    conn.close()
                    return self.send_json(401, {"error": "Invalid email or password"})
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

        if path == "/api/ai-tutor":
            prompt = (data.get("prompt") or "").strip()[:500]
            if not prompt:
                return self.send_json(400, {"error": "सवाल लिखें।"})
            if not is_study_safe(prompt):
                return self.send_json(200, {"blocked": True, "reply": "StudyTube AI Tutor केवल पढ़ाई से जुड़े सवालों का उत्तर देता है।"})
            reply, mode = generate_tutor_answer(prompt)
            return self.send_json(200, {"reply": reply, "mode": mode})

        if path == "/api/quiz-generate":
            topic = (data.get("topic") or "General Study").strip()[:80]
            try:
                count = max(1, int(data.get("count") or 10))
            except Exception:
                count = 10
            offset = max(0, int(data.get("offset") or 0))
            if not is_study_safe(topic):
                return self.send_json(200, {"blocked": True, "items": []})
            items, mode = generate_quiz_questions(topic, count=count, offset=offset)
            return self.send_json(200, {"items": items, "mode": mode})

        conn = sqlite3.connect(DB_PATH)
        if path == "/api/subscriptions":
            name = (data.get("name") or "").strip()[:80]
            topic = (data.get("topic") or name).strip()[:100]
            if name and is_study_safe(name):
                conn.execute("INSERT OR IGNORE INTO subscriptions (email, name, topic) VALUES (?, ?, ?)", (user, name, topic))
                conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})

        if path == "/api/library":
            vid = (data.get("id") or "").strip()[:20]
            if vid:
                conn.execute("INSERT OR IGNORE INTO library (email, video_id, title, channel) VALUES (?, ?, ?, ?)", (user, vid, (data.get("title") or "Study Video").strip()[:120], (data.get("channel") or "StudyTube").strip()[:60]))
                conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})

        if path == "/api/history":
            vid = (data.get("id") or "").strip()[:20]
            if vid:
                conn.execute("INSERT INTO history (email, video_id, title, watched_at) VALUES (?, ?, ?, ?)", (user, vid, (data.get("title") or "Study Video").strip()[:120], int(time.time())))
                conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})

        if path == "/api/notes":
            title = (data.get("title") or "Study Note").strip()[:100]
            body = (data.get("body") or "").strip()[:2000]
            if body:
                conn.execute("INSERT INTO notes (email, title, body, updated_at) VALUES (?, ?, ?, ?)", (user, title, body, int(time.time())))
                conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})

        if path == "/api/progress":
            vid = (data.get("id") or "").strip()[:20]
            if vid:
                conn.execute(
                    "INSERT INTO progress (email, video_id, title, completed, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(email, video_id) DO UPDATE SET title=excluded.title, completed=excluded.completed, updated_at=excluded.updated_at",
                    (user, vid, (data.get("title") or "Study Video").strip()[:120], 1 if data.get("completed") else 0, int(time.time())),
                )
                conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True})

        if path == "/api/ai-feedback":
            prompt = (data.get("prompt") or "").strip()[:300]
            rating = "needs_verification" if data.get("rating") == "needs_verification" else "helpful"
            conn.execute("INSERT INTO ai_feedback (email, prompt, rating, created_at) VALUES (?, ?, ?, ?)", (user, prompt, rating, int(time.time())))
            conn.commit()
            conn.close()
            return self.send_json(200, {"ok": True, "rating": rating})

        if path == "/api/community":
            subj = (data.get("subject") or "General Study").strip()[:60]
            msg = (data.get("message") or "").strip()[:500]
            if msg and is_study_safe(msg):
                conn.execute("INSERT INTO community_posts (email, subject, message, created_at) VALUES (?, ?, ?, ?)", (user, subj, msg, int(time.time())))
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

    def _fetch_yt_html(self, url):
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
                "Accept-Language": "en-US,en;q=0.9,hi;q=0.8",
            },
        )
        try:
            with urllib.request.urlopen(req, timeout=14) as resp:
                return resp.read().decode("utf-8", errors="ignore")
        except Exception:
            return ""

    def search_yt(self, query, shorts_only=False):
        base = query if query else "study education learning"
        variants = (
            [f"{base} #shorts", f"{base} shorts", f"{base} short video"]
            if shorts_only
            else [f"{base} lecture tutorial", f"{base} full course", f"{base} explanation"]
        )

        items = []
        seen = set()
        pattern = re.compile(
            r'"videoId":"([a-zA-Z0-9_-]{11})".{0,1600}?"title":\{"runs":\[\{"text":"([^"]+)"\}.{0,1600}?"longBylineText":\{"runs":\[\{"text":"([^"]+)"\}',
            re.S,
        )

        for search_q in variants:
            url = "https://www.youtube.com/results?search_query=" + urllib.parse.quote(search_q)
            html = self._fetch_yt_html(url)
            if not html:
                continue

            matched_any = False
            for vid, raw_title, raw_channel in pattern.findall(html):
                if vid in seen:
                    continue
                seen.add(vid)
                matched_any = True
                title = html_lib.unescape(raw_title).strip()
                channel = html_lib.unescape(raw_channel).strip() or "Study Channel"
                items.append({"id": vid, "title": title, "channel": channel})

            if not matched_any:
                for vid in re.findall(r'"videoId":"([a-zA-Z0-9_-]{11})"', html):
                    if vid in seen:
                        continue
                    seen.add(vid)
                    label = "Short" if shorts_only else "Lecture"
                    items.append({"id": vid, "title": f"{base} — {label}", "channel": f"{base} Channel"})

        return items


if __name__ == "__main__":
    init_db()
    port = int(os.environ.get("PORT", 5500))
    print(f"Running on 0.0.0.0:{port}", flush=True)
    ReusableThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
