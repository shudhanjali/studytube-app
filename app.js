const authGate = document.getElementById("authGate");
const appShell = document.getElementById("appShell");
const authMsg = document.getElementById("authMsg");
const feedGrid = document.getElementById("feedGrid");

let currentTab = "home";
let timerInterval = null;
let remainingSeconds = 0;
let studiedDelta = 0;
let totalStudiedSeconds = 0;

function formatHMS(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = String(Math.floor(s / 3600)).padStart(2, "0");
  const m = String(Math.floor((s % 3600) / 60)).padStart(2, "0");
  const r = String(s % 60).padStart(2, "0");
  return `${h}:${m}:${r}`;
}

function updateStudyBadge() {
  const badge = document.getElementById("studyBadge");
  if (badge) badge.textContent = `Studied: ${formatHMS(totalStudiedSeconds)}`;
}

function playBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    osc.frequency.value = 880;
    osc.connect(ctx.destination);
    osc.start();
    setTimeout(() => { osc.stop(); ctx.close(); }, 600);
  } catch {}
}

async function flushStudyTime() {
  if (studiedDelta < 15) return;
  const send = studiedDelta;
  studiedDelta = 0;
  const res = await fetch("/api/study-time", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ seconds: send })
  }).catch(() => null);
  if (res && res.ok) {
    const d = await res.json().catch(() => ({}));
    if (typeof d.seconds_studied === "number") totalStudiedSeconds = d.seconds_studied;
    updateStudyBadge();
  }
}

function highlightTab(tab) {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.style.background = active ? "#2563EB" : "#fff";
    btn.style.color = active ? "#fff" : "#111827";
    btn.style.borderColor = active ? "#2563EB" : "#cbd5e1";
  });
}

function showApp(email, studiedSec = 0) {
  if (authGate) authGate.style.display = "none";
  if (appShell) appShell.style.display = "block";
  const badge = document.getElementById("userEmailBadge");
  if (badge) badge.textContent = email || "";
  totalStudiedSeconds = studiedSec;
  updateStudyBadge();
  currentTab = "home";
  highlightTab("home");
  loadFeed("study motivation");
}

function showAuth(message = "") {
  if (appShell) appShell.style.display = "none";
  if (authGate) authGate.style.display = "block";
  if (authMsg) authMsg.textContent = message;
}

async function submitAuth(endpoint) {
  const email = (document.getElementById("authEmail")?.value || "").trim().toLowerCase();
  const password = document.getElementById("authPass")?.value || "";
  if (!email.includes("@")) return (authMsg.textContent = "सही Email डालें।");
  if (password.length < 6) return (authMsg.textContent = "Password कम से कम 6 अक्षरों का रखें।");
  authMsg.textContent = "कृपया रुकें...";
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ email, password })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      authMsg.textContent = "";
      const me = await fetch("/api/me", { credentials: "include" }).then((r) => r.json()).catch(() => ({}));
      showApp(data.email || email, me.seconds_studied || 0);
    } else {
      authMsg.textContent = data.error || "Login/Sign Up नहीं हो पाया।";
    }
  } catch {
    authMsg.textContent = "सर्वर से कनेक्ट नहीं हो पा रहा।";
  }
}

document.getElementById("loginBtn")?.addEventListener("click", () => submitAuth("/api/login"));
document.getElementById("signupBtn")?.addEventListener("click", () => submitAuth("/api/signup"));
document.getElementById("logoutBtn")?.addEventListener("click", async () => {
  await flushStudyTime();
  await fetch("/api/logout", { method: "POST", credentials: "include" }).catch(() => {});
  showAuth("Logged out");
});

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    currentTab = btn.dataset.tab || "home";
    highlightTab(currentTab);
    const q = (document.getElementById("searchInput")?.value || "").trim();
    if (currentTab === "subscriptions") renderSubscriptions();
    else if (currentTab === "library") renderLibrary();
    else if (currentTab === "history") renderHistory();
    else if (currentTab === "shorts") loadFeed(q || "study shorts");
    else loadFeed(q || "study motivation");
  });
});

async function renderSubscriptions() {
  if (!feedGrid) return;
  feedGrid.style.display = "block";
  feedGrid.innerHTML = "<p>Loading subscriptions...</p>";
  const res = await fetch("/api/subscriptions", { credentials: "include" });
  if (res.status === 401) return showAuth("पहले Login करें।");
  const data = await res.json().catch(() => ({ items: [] }));
  const subs = data.items || [];
  feedGrid.innerHTML = `
    <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">
      <input id="newChannelInput" type="text" placeholder="नया चैनल या विषय जोड़ें" style="flex:1;min-width:200px;padding:10px;border:1px solid #cbd5e1;border-radius:8px;" />
      <button id="addChannelBtn" type="button" style="padding:10px 14px;background:#2563EB;color:#fff;border:0;border-radius:8px;cursor:pointer;">Subscribe</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;">
      ${subs.map((ch) => `
        <div style="border:1px solid #e5e7eb;border-radius:10px;padding:14px;background:#fff;">
          <div style="font-weight:700;font-size:15px;">📺 ${ch.name}</div>
          <div style="color:#64748b;font-size:13px;margin:4px 0 10px;">Topic: ${ch.topic}</div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="open-sub-btn" data-topic="${ch.topic}" style="padding:6px 10px;background:#2563EB;color:#fff;border:0;border-radius:6px;cursor:pointer;">Videos देखें</button>
            <button type="button" class="remove-sub-btn" data-id="${ch.id}" style="padding:6px 10px;border:1px solid #cbd5e1;background:#fff;border-radius:6px;cursor:pointer;">Unsubscribe</button>
          </div>
        </div>
      `).join("")}
    </div>
  `;
  document.getElementById("addChannelBtn")?.addEventListener("click", async () => {
    const val = (document.getElementById("newChannelInput")?.value || "").trim();
    if (!val) return;
    await fetch("/api/subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ name: val, topic: val })
    });
    renderSubscriptions();
  });
  feedGrid.querySelectorAll(".open-sub-btn").forEach((b) => b.addEventListener("click", () => {
    currentTab = "home"; highlightTab("home"); loadFeed(b.dataset.topic || "study");
  }));
  feedGrid.querySelectorAll(".remove-sub-btn").forEach((b) => b.addEventListener("click", async () => {
    await fetch(`/api/subscriptions?id=${encodeURIComponent(b.dataset.id)}`, { method: "DELETE", credentials: "include" });
    renderSubscriptions();
  }));
}

async function renderLibrary() {
  if (!feedGrid) return;
  feedGrid.style.display = "grid";
  feedGrid.style.gridTemplateColumns = "repeat(auto-fill,minmax(260px,1fr))";
  const res = await fetch("/api/library", { credentials: "include" });
  if (res.status === 401) return showAuth("पहले Login करें।");
  const data = await res.json().catch(() => ({ items: [] }));
  const saved = data.items || [];
  if (!saved.length) return (feedGrid.innerHTML = "<p style='color:#64748b;'>Library खाली है।</p>");
  feedGrid.innerHTML = saved.map((v) => `
    <div style="border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;background:#fff;">
      <iframe width="100%" height="170" src="https://www.youtube.com/embed/${v.id}" title="${v.title}" frameborder="0" allowfullscreen></iframe>
      <div style="padding:10px;">
        <div style="font-weight:600;font-size:14px;">${v.title}</div>
        <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;">
          <a href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener" style="font-size:12px;color:#2563EB;">YouTube पर खोलें</a>
          <button type="button" class="remove-lib-btn" data-id="${v.id}" style="padding:4px 8px;border:1px solid #cbd5e1;background:#fff;border-radius:6px;cursor:pointer;">Remove</button>
        </div>
      </div>
    </div>
  `).join("");
  feedGrid.querySelectorAll(".remove-lib-btn").forEach((b) => b.addEventListener("click", async () => {
    await fetch(`/api/library?id=${encodeURIComponent(b.dataset.id)}`, { method: "DELETE", credentials: "include" });
    renderLibrary();
  }));
}

async function renderHistory() {
  if (!feedGrid) return;
  feedGrid.style.display = "block";
  const res = await fetch("/api/history", { credentials: "include" });
  if (res.status === 401) return showAuth("पहले Login करें।");
  const data = await res.json().catch(() => ({ items: [] }));
  const items = data.items || [];
  if (!items.length) return (feedGrid.innerHTML = "<p style='color:#64748b;'>अभी तक कोई history नहीं है।</p>");
  feedGrid.innerHTML = items.map((v) => `
    <div style="border:1px solid #e5e7eb;border-radius:8px;padding:10px;margin-bottom:8px;background:#fff;display:flex;justify-content:space-between;align-items:center;gap:8px;">
      <span>🕒 ${v.title}</span>
      <a href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener" style="color:#2563EB;font-size:13px;">Open</a>
    </div>
  `).join("");
}

async function loadFeed(query) {
  if (!feedGrid) return;
  feedGrid.style.display = "grid";
  feedGrid.style.gridTemplateColumns = "repeat(auto-fill,minmax(260px,1fr))";
  feedGrid.innerHTML = "<p>Loading...</p>";
  const endpoint = currentTab === "shorts" ? "/api/shorts" : "/api/search";
  const res = await fetch(`${endpoint}?q=${encodeURIComponent(query)}`, { credentials: "include" });
  if (res.status === 401) return showAuth("पहले Login करें।");
  const data = await res.json().catch(() => ({ items: [] }));
  const items = data.items || [];
  if (!items.length) return (feedGrid.innerHTML = "<p>कोई वीडियो नहीं मिला (YouTube search limit या network)।</p>");

  feedGrid.innerHTML = items.map((v) => `
    <div style="border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;background:#fff;">
      <iframe width="100%" height="170" src="https://www.youtube.com/embed/${v.id}" title="${v.title}" frameborder="0" allowfullscreen></iframe>
      <div style="padding:10px;">
        <div style="font-weight:600;font-size:14px;">${v.title}</div>
        <div style="color:#64748b;font-size:12px;margin-top:4px;">${v.channel}</div>
        <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap;align-items:center;">
          <button type="button" class="save-lib-btn" data-id="${v.id}" data-title="${encodeURIComponent(v.title)}" data-channel="${encodeURIComponent(v.channel)}" style="padding:6px 10px;border:1px solid #2563EB;color:#2563EB;background:#fff;border-radius:6px;cursor:pointer;">Save</button>
          <a class="yt-open-link" data-id="${v.id}" data-title="${encodeURIComponent(v.title)}" href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener" style="font-size:12px;color:#2563EB;">YouTube</a>
        </div>
      </div>
    </div>
  `).join("");

  feedGrid.querySelectorAll(".save-lib-btn").forEach((b) => b.addEventListener("click", async () => {
    await fetch("/api/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({
        id: b.dataset.id,
        title: decodeURIComponent(b.dataset.title || "Video"),
        channel: decodeURIComponent(b.dataset.channel || "StudyTube")
      })
    });
    b.textContent = "Saved ✓";
  }));

  feedGrid.querySelectorAll(".yt-open-link").forEach((a) => a.addEventListener("click", () => {
    fetch("/api/history", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ id: a.dataset.id, title: decodeURIComponent(a.dataset.title || "Video") })
    }).catch(() => {});
  }));
}

document.getElementById("searchBtn")?.addEventListener("click", () => {
  const q = (document.getElementById("searchInput")?.value || "").trim() || "study";
  if (currentTab === "subscriptions" || currentTab === "library" || currentTab === "history") {
    currentTab = "home";
    highlightTab("home");
  }
  loadFeed(q);
});

function startCountdown() {
  clearInterval(timerInterval);
  const display = document.getElementById("timerDisplay");
  if (display) display.textContent = formatHMS(remainingSeconds);
  timerInterval = setInterval(() => {
    if (remainingSeconds <= 0) {
      clearInterval(timerInterval);
      playBeep();
      flushStudyTime();
      return;
    }
    remainingSeconds -= 1;
    studiedDelta += 1;
    totalStudiedSeconds += 1;
    updateStudyBadge();
    if (display) display.textContent = formatHMS(remainingSeconds);
    if (studiedDelta >= 15) flushStudyTime();
  }, 1000);
}

document.getElementById("startTimerBtn")?.addEventListener("click", () => {
  const h = parseInt(document.getElementById("timerHours")?.value || "0", 10) || 0;
  const m = parseInt(document.getElementById("timerMinutes")?.value || "0", 10) || 0;
  const s = parseInt(document.getElementById("timerSeconds")?.value || "0", 10) || 0;
  remainingSeconds = Math.max(0, h * 3600 + m * 60 + s);
  startCountdown();
});

document.getElementById("pauseTimerBtn")?.addEventListener("click", () => {
  clearInterval(timerInterval);
  flushStudyTime();
});

document.getElementById("resetTimerBtn")?.addEventListener("click", () => {
  clearInterval(timerInterval);
  remainingSeconds = 0;
  const display = document.getElementById("timerDisplay");
  if (display) display.textContent = "00:00:00";
  flushStudyTime();
});

(async function boot() {
  try {
    const res = await fetch("/api/me", { credentials: "include" });
    if (res.ok) {
      const data = await res.json();
      showApp(data.email, data.seconds_studied || 0);
    } else {
      showAuth("");
    }
  } catch {
    showAuth("");
  }
})();
