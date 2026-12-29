const authGate = document.getElementById("authGate");
const appShell = document.getElementById("appShell");
const authMsg = document.getElementById("authMsg");
const feedGrid = document.getElementById("feedGrid");

let currentTab = "home";
let timerInterval = null;
let remainingSeconds = 0;
let studiedDelta = 0;
let totalStudiedSeconds = 0;
let totalQuizAnswered = 0;
let totalQuizCorrect = 0;
let shortsList = [];
let shortIndex = 0;
let shortAutoTimer = null;
let searchDebounceTimer = null;
let lastFetchedQuery = "";
let lastFetchedTab = "";

const BLOCKED_CLIENT = [
  "song", "songs", "music", "movie", "trailer", "comedy", "funny",
  "roast", "gaming", "gameplay", "vlog", "dance"
];

const QUIZ_BANK = [
  { q: "SQL में PRIMARY KEY का मुख्य काम क्या है?", opts: ["Duplicate rows बढ़ाना", "हर row को uniquely पहचानना", "Table delete करना", "Index हटाना"], ans: 1 },
  { q: "भारत की राजधानी क्या है?", opts: ["मुंबई", "नई दिल्ली", "कोलकाता", "चेन्नई"], ans: 1 },
  { q: "12 × 8 कितना होता है?", opts: ["84", "92", "96", "104"], ans: 2 },
  { q: "Binary Search की time complexity क्या है?", opts: ["O(n)", "O(n^2)", "O(log n)", "O(1)"], ans: 2 },
  { q: "HTTP में 404 status का क्या अर्थ है?", opts: ["OK", "Not Found", "Created", "Forbidden"], ans: 1 },
  { q: "प्रकाश संश्लेषण में कौन-सी गैस निकलती है?", opts: ["CO2", "Oxygen", "Nitrogen", "Hydrogen"], ans: 1 },
  { q: "HTML में link बनाने के लिए कौन-सा tag है?", opts: ["<p>", "<a>", "<div>", "<span>"], ans: 1 },
  { q: "संविधान सभा के अध्यक्ष कौन थे?", opts: ["डॉ. राजेंद्र प्रसाद", "महात्मा गांधी", "सरदार पटेल", "नेहरू"], ans: 0 },
  { q: "1 KB में कितने bytes होते हैं (binary)?", opts: ["1000", "1024", "512", "2048"], ans: 1 },
  { q: "पाइथागोरस प्रमेय किस त्रिभुज पर लागू होती है?", opts: ["समकोण (Right-angled)", "समबाहु", "विषमबाहु", "अधिककोण"], ans: 0 }
];
let quizQuestions = [...QUIZ_BANK];

function formatHMS(sec) {
  const s = Math.max(0, Number(sec) || 0);
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
    .map((v) => String(v).padStart(2, "0"))
    .join(":");
}

function updateStudyBadge() {
  const badge = document.getElementById("studyBadge");
  if (badge) badge.textContent = `Studied: ${formatHMS(totalStudiedSeconds)}`;
}

function clearShortAutoTimer() {
  if (shortAutoTimer) {
    clearTimeout(shortAutoTimer);
    shortAutoTimer = null;
  }
}

function recordHistory(id, title) {
  if (!id) return;
  const item = { id, title: title || "Study Video" };
  localStorage.setItem("st_last_video", JSON.stringify(item));
  renderContinueBanner();
  fetch("/api/history", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(item)
  }).catch(() => {});
}

function renderContinueBanner() {
  const banner = document.getElementById("continueBanner");
  const text = document.getElementById("continueText");
  const btn = document.getElementById("continueBtn");
  if (!banner || !text || !btn) return;
  try {
    const last = JSON.parse(localStorage.getItem("st_last_video") || "null");
    if (!last || !last.id) {
      banner.style.display = "none";
      return;
    }
    banner.style.display = "flex";
    text.textContent = `Continue Watching: ${last.title}`;
    btn.onclick = () => {
      clearShortAutoTimer();
      recordHistory(last.id, last.title);
      feedGrid.style.display = "block";
      feedGrid.innerHTML = `<div style="border:1px solid #e5e7eb;border-radius:10px;padding:12px;background:#fff;"><h3>${last.title}</h3><iframe width="100%" height="340" src="https://www.youtube.com/embed/${last.id}?autoplay=1" allow="autoplay; encrypted-media" allowfullscreen></iframe></div>`;
    };
  } catch {}
}

function playBeep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator();
    osc.frequency.value = 880;
    osc.connect(ctx.destination);
    osc.start();
    setTimeout(() => {
      osc.stop();
      ctx.close();
    }, 600);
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
    btn.style.background = active ? "#eff6ff" : "transparent";
    btn.style.color = active ? "#1d4ed8" : "#0f172a";
    btn.style.fontWeight = active ? "700" : "400";
  });
}

async function refreshSidebarSubs() {
  const box = document.getElementById("sidebarSubsList");
  if (!box) return;
  const data = await fetch("/api/subscriptions", { credentials: "include" })
    .then((r) => r.json())
    .catch(() => ({ items: [] }));
  const subs = data.items || [];
  box.innerHTML = subs.length
    ? subs.map((ch) => `<button type="button" class="side-sub-btn" data-topic="${ch.topic}" style="display:flex;align-items:center;gap:8px;padding:6px 10px;border:0;border-radius:8px;background:transparent;color:#0f172a;font-size:13px;cursor:pointer;text-align:left;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">📺 ${ch.name}</button>`).join("")
    : `<div style="padding:6px 10px;font-size:12px;color:#64748b;">No channels yet</div>`;
  box.querySelectorAll(".side-sub-btn").forEach((b) =>
    b.addEventListener("click", () => {
      currentTab = "home";
      highlightTab("home");
      loadFeed(b.dataset.topic);
    })
  );
}

document.getElementById("menuToggleBtn")?.addEventListener("click", () => {
  const sb = document.getElementById("ytSidebar");
  if (sb) sb.style.display = sb.style.display === "none" ? "flex" : "none";
});

function showApp(email, studiedSec = 0) {
  authGate.style.display = "none";
  appShell.style.display = "block";
  document.getElementById("userEmailBadge").textContent = email || "";
  totalStudiedSeconds = studiedSec;
  updateStudyBadge();
  renderContinueBanner();
  refreshSidebarSubs();
  currentTab = "home";
  highlightTab("home");
  loadFeed("study education learning");
}

function showAuth(msg = "") {
  clearShortAutoTimer();
  appShell.style.display = "none";
  authGate.style.display = "block";
  authMsg.textContent = msg;
}

async function submitAuth(endpoint) {
  const email = (document.getElementById("authEmail")?.value || "").trim().toLowerCase();
  const password = document.getElementById("authPass")?.value || "";
  if (!email.includes("@")) return (authMsg.textContent = "सही Email डालें।");
  if (password.length < 6) return (authMsg.textContent = "Password कम से कम 6 अक्षरों का रखें।");
  authMsg.textContent = "कृपया रुकें...";
  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ email, password })
  }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : {};
  if (res && res.ok) {
    const me = await fetch("/api/me", { credentials: "include" }).then((r) => r.json()).catch(() => ({}));
    showApp(data.email || email, me.seconds_studied || 0);
  } else {
    showAuth(data.error || "Login/Sign Up नहीं हो पाया।");
  }
}

document.getElementById("loginBtn")?.addEventListener("click", () => submitAuth("/api/login"));
document.getElementById("signupBtn")?.addEventListener("click", () => submitAuth("/api/signup"));
document.getElementById("logoutBtn")?.addEventListener("click", async () => {
  await flushStudyTime();
  await fetch("/api/logout", { method: "POST", credentials: "include" }).catch(() => {});
  showAuth("Logged out");
});

document.getElementById("privacyBtn")?.addEventListener("click", () => {
  clearShortAutoTimer();
  feedGrid.style.display = "block";
  feedGrid.innerHTML = `<div style="border:1px solid #e5e7eb;border-radius:10px;padding:16px;background:#fff;"><h3>Privacy Policy & Data Protection</h3><p>हर student का डेटा उसके अपने account तक सीमित है। API keys repo में नहीं रखी जातीं; DRM-protected वीडियो का offline download नहीं किया जाता।</p></div>`;
});

document.querySelectorAll(".cat-btn").forEach((b) =>
  b.addEventListener("click", () => {
    clearShortAutoTimer();
    currentTab = "home";
    highlightTab("home");
    const q = b.dataset.q || "study education learning";
    const inp = document.getElementById("searchInput");
    if (inp) inp.value = q;
    loadFeed(q);
  })
);

function openTab(tab, filterQuery = "", forceFetch = false) {
  clearShortAutoTimer();
  currentTab = tab || "home";
  highlightTab(currentTab);
  const q = (filterQuery || document.getElementById("searchInput")?.value || "").trim();
  if (currentTab === "subscriptions") renderSubscriptions(q);
  else if (currentTab === "library") renderLibrary(q);
  else if (currentTab === "notes") renderNotes(q);
  else if (currentTab === "quiz") renderQuiz(q || "General Study", Boolean(filterQuery));
  else if (currentTab === "progress") renderProgress();
  else if (currentTab === "tutor") renderTutor(q);
  else if (currentTab === "community") renderCommunity(q);
  else if (currentTab === "dashboard") renderDashboard();
  else if (currentTab === "history") renderHistory(q);
  else if (currentTab === "shorts") loadShortsPlayer(q || "study shorts", forceFetch);
  else loadFeed(q || "study education learning", forceFetch);
}

document.querySelectorAll(".nav-btn").forEach((btn) =>
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    openTab(btn.dataset.tab || "home");
  })
);

async function subscribeChannel(name, topic) {
  const cleanName = (name || "").trim();
  if (!cleanName) return;
  await fetch("/api/subscriptions", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ name: cleanName, topic: (topic || cleanName).trim() })
  });
  refreshSidebarSubs();
}

function videoCardHTML(v, topicForSub = "study lecture") {
  return `
    <div style="border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;background:#fff;">
      <iframe class="yt-frame" data-id="${v.id}" data-title="${encodeURIComponent(v.title)}" width="100%" height="175" src="https://www.youtube.com/embed/${v.id}" allowfullscreen></iframe>
      <div style="padding:10px;">
        <div style="font-weight:600;font-size:14px;">${v.title}</div>
        <div style="font-size:12px;color:#475569;margin-top:2px;">${v.channel}</div>
        <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;align-items:center;">
          <button class="sub-ch-btn" data-name="${encodeURIComponent(v.channel)}" data-topic="${encodeURIComponent(topicForSub)}" style="padding:5px 8px;background:#dc2626;color:#fff;border:0;border-radius:6px;cursor:pointer;">Subscribe</button>
          <button class="save-lib-btn" data-id="${v.id}" data-title="${encodeURIComponent(v.title)}" data-channel="${encodeURIComponent(v.channel)}" style="padding:5px 8px;border:1px solid #2563EB;color:#2563EB;background:#fff;border-radius:6px;cursor:pointer;">Bookmark</button>
          <button class="done-btn" data-id="${v.id}" data-title="${encodeURIComponent(v.title)}" style="padding:5px 8px;border:1px solid #16a34a;color:#16a34a;background:#fff;border-radius:6px;cursor:pointer;">Completed</button>
          <a class="yt-open-link" data-id="${v.id}" data-title="${encodeURIComponent(v.title)}" href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener" style="font-size:12px;color:#2563EB;">YouTube</a>
        </div>
      </div>
    </div>`;
}

function bindCardActions(container) {
  container.querySelectorAll(".sub-ch-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      await subscribeChannel(decodeURIComponent(b.dataset.name), decodeURIComponent(b.dataset.topic));
      b.textContent = "Subscribed ✓";
    })
  );
  container.querySelectorAll(".save-lib-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      await fetch("/api/library", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({
          id: b.dataset.id,
          title: decodeURIComponent(b.dataset.title),
          channel: decodeURIComponent(b.dataset.channel)
        })
      });
      b.textContent = "Saved ✓";
    })
  );
  container.querySelectorAll(".done-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      const id = b.dataset.id;
      const title = decodeURIComponent(b.dataset.title);
      recordHistory(id, title);
      await fetch("/api/progress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id, title, completed: true })
      });
      b.textContent = "Done ✓";
    })
  );
  container.querySelectorAll(".yt-open-link").forEach((a) =>
    a.addEventListener("click", () => {
      recordHistory(a.dataset.id, decodeURIComponent(a.dataset.title));
    })
  );
  container.querySelectorAll(".yt-frame").forEach((f) =>
    f.addEventListener("mouseenter", () => {
      recordHistory(f.dataset.id, decodeURIComponent(f.dataset.title));
    }, { once: true })
  );
}

async function renderSubscriptions(filterQ = "") {
  feedGrid.style.display = "block";
  const data = await fetch("/api/subscriptions", { credentials: "include" })
    .then((r) => r.json())
    .catch(() => ({ items: [] }));
  const subs = (data.items || []).filter(
    (ch) => !filterQ || `${ch.name} ${ch.topic}`.toLowerCase().includes(filterQ.toLowerCase())
  );

  let latestVideos = [];
  if (subs.length) {
    const queries = subs.map((s) => s.topic || s.name);
    const results = await Promise.all(
      queries.map((q) =>
        fetch(`/api/search?q=${encodeURIComponent(q)}`, { credentials: "include" })
          .then((r) => r.json())
          .then((d) => d.items || [])
          .catch(() => [])
      )
    );
    const seen = new Set();
    latestVideos = results.flat().filter((v) => {
      if (!v || !v.id || seen.has(v.id)) return false;
      seen.add(v.id);
      return true;
    });
  }

  feedGrid.innerHTML = `
    <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">
      <input id="newChannelInput" type="text" placeholder="चैनल का नाम लिखें (जैसे: GATE Wallah, NPTEL)" style="flex:1;min-width:220px;padding:10px;border:1px solid #cbd5e1;border-radius:8px;" />
      <button id="addChannelBtn" type="button" style="padding:10px 14px;background:#dc2626;color:#fff;border:0;border-radius:8px;cursor:pointer;">Subscribe</button>
    </div>
    ${subs.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:14px;">${subs.map((ch) => `<span style="background:#fff;border:1px solid #cbd5e1;padding:6px 10px;border-radius:999px;font-size:13px;">📺 ${ch.name} <button class="remove-sub-btn" data-id="${ch.id}" style="border:0;background:none;color:#dc2626;cursor:pointer;font-weight:700;">×</button></span>`).join("")}</div>` : ""}
    <div id="subsVideoGrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:14px;">
      ${latestVideos.map((v) => videoCardHTML(v, subs[0]?.topic || "study")).join("")}
    </div>`;

  document.getElementById("addChannelBtn")?.addEventListener("click", async () => {
    const val = (document.getElementById("newChannelInput")?.value || "").trim();
    if (!val) return;
    await subscribeChannel(val, val);
    renderSubscriptions(filterQ);
  });
  feedGrid.querySelectorAll(".remove-sub-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      await fetch(`/api/subscriptions?id=${b.dataset.id}`, { method: "DELETE", credentials: "include" });
      refreshSidebarSubs();
      renderSubscriptions(filterQ);
    })
  );
  bindCardActions(document.getElementById("subsVideoGrid") || feedGrid);
}

async function renderShortsFrame() {
  clearShortAutoTimer();
  feedGrid.style.display = "block";
  if (!shortsList.length) return (feedGrid.innerHTML = "<p>कोई study short नहीं मिला।</p>");
  shortIndex = ((shortIndex % shortsList.length) + shortsList.length) % shortsList.length;
  const v = shortsList[shortIndex];
  const autoOn = localStorage.getItem("st_shorts_auto") === "1";

  feedGrid.innerHTML = `
    <div style="max-width:440px;margin:0 auto;border:1px solid #e5e7eb;border-radius:14px;overflow:hidden;background:#0f172a;color:#fff;">
      <div style="padding:10px 14px;display:flex;justify-content:space-between;align-items:center;font-size:13px;background:#1e293b;">
        <span>⚡ Shorts (${shortIndex + 1}/${shortsList.length})</span>
        <label style="display:flex;align-items:center;gap:6px;cursor:pointer;">
          <input id="autoNextChk" type="checkbox" ${autoOn ? "checked" : ""} /> Auto-Next
        </label>
      </div>
      <iframe width="100%" height="520" src="https://www.youtube.com/embed/${v.id}?autoplay=1&rel=0" allow="autoplay; encrypted-media" allowfullscreen></iframe>
      <div style="padding:12px;background:#fff;color:#0f172a;">
        <div style="font-weight:700;">${v.title}</div>
        <div style="font-size:12px;color:#475569;margin-bottom:8px;">${v.channel}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button id="prevShortBtn" type="button" style="padding:8px 12px;border:1px solid #cbd5e1;background:#fff;border-radius:8px;cursor:pointer;">⬆ Prev</button>
          <button id="nextShortBtn" type="button" style="flex:1;padding:8px 12px;background:#2563EB;color:#fff;border:0;border-radius:8px;cursor:pointer;font-weight:600;">⬇ Next Short</button>
          <button id="subShortBtn" type="button" style="padding:8px 12px;background:#dc2626;color:#fff;border:0;border-radius:8px;cursor:pointer;">Subscribe</button>
          <button id="saveShortBtn" type="button" style="padding:8px 12px;border:1px solid #2563EB;color:#2563EB;background:#fff;border-radius:8px;cursor:pointer;">Bookmark</button>
        </div>
      </div>
    </div>`;

  recordHistory(v.id, v.title);

  document.getElementById("autoNextChk")?.addEventListener("change", (e) => {
    localStorage.setItem("st_shorts_auto", e.target.checked ? "1" : "0");
    renderShortsFrame();
  });
  if (autoOn) shortAutoTimer = setTimeout(() => { shortIndex += 1; renderShortsFrame(); }, 45000);
  document.getElementById("prevShortBtn")?.addEventListener("click", () => { shortIndex -= 1; renderShortsFrame(); });
  document.getElementById("nextShortBtn")?.addEventListener("click", () => { shortIndex += 1; renderShortsFrame(); });
  document.getElementById("subShortBtn")?.addEventListener("click", async (e) => {
    await subscribeChannel(v.channel || "Study Channel", v.title);
    e.target.textContent = "Subscribed ✓";
  });
  document.getElementById("saveShortBtn")?.addEventListener("click", async (e) => {
    await fetch("/api/library", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ id: v.id, title: v.title, channel: v.channel || "Study Channel" })
    });
    e.target.textContent = "Saved ✓";
  });
}

async function loadShortsPlayer(query, forceFetch = false) {
  if (!forceFetch && query === lastFetchedQuery && lastFetchedTab === "shorts" && shortsList.length) {
    return renderShortsFrame();
  }
  feedGrid.style.display = "block";
  feedGrid.innerHTML = "<p>Loading Shorts...</p>";
  const res = await fetch(`/api/shorts?q=${encodeURIComponent(query)}`, { credentials: "include" });
  if (res.status === 401) return showAuth("पहले Login करें।");
  const data = await res.json().catch(() => ({ items: [] }));
  shortsList = data.items || [];
  shortIndex = 0;
  lastFetchedQuery = query;
  lastFetchedTab = "shorts";
  renderShortsFrame();
}

async function renderLibrary(filterQ = "") {
  feedGrid.style.display = "grid";
  feedGrid.style.gridTemplateColumns = "repeat(auto-fill,minmax(270px,1fr))";
  const data = await fetch("/api/library", { credentials: "include" }).then((r) => r.json()).catch(() => ({ items: [] }));
  const saved = (data.items || []).filter(
    (v) => !filterQ || `${v.title} ${v.channel}`.toLowerCase().includes(filterQ.toLowerCase())
  );
  if (!saved.length) return (feedGrid.innerHTML = "<p>No bookmarks yet.</p>");
  feedGrid.innerHTML = saved
    .map((v) => `<a href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;background:#fff;display:block;"><img src="https://img.youtube.com/vi/${v.id}/hqdefault.jpg" style="width:100%;height:160px;object-fit:cover;display:block;" /><div style="padding:10px;font-weight:600;">${v.title}</div></a>`)
    .join("");
}

function dedupeHistory(items) {
  const seen = new Set();
  return items.filter((v) => {
    if (!v.id || seen.has(v.id)) return false;
    seen.add(v.id);
    return true;
  });
}

async function renderHistory(filterQ = "") {
  feedGrid.style.display = "block";
  const data = await fetch("/api/history", { credentials: "include" }).then((r) => r.json()).catch(() => ({ items: [] }));
  const items = dedupeHistory(data.items || []).filter(
    (v) => !filterQ || v.title.toLowerCase().includes(filterQ.toLowerCase())
  );
  feedGrid.innerHTML = `
    <h2 style="margin:0 0 12px;">Watch history</h2>
    <div style="font-weight:700;margin-bottom:10px;">Today</div>
    ${items.length ? items.map((v) => `<a href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;display:flex;gap:12px;align-items:center;border:1px solid #e5e7eb;border-radius:10px;padding:10px;margin-bottom:10px;background:#fff;"><img src="https://img.youtube.com/vi/${v.id}/mqdefault.jpg" style="width:140px;height:80px;object-fit:cover;border-radius:6px;" /><div style="font-weight:600;">${v.title}</div></a>`).join("") : "<p>No watch history yet.</p>"}`;
}

async function renderDashboard() {
  feedGrid.style.display = "block";
  const [summary, hist, lib] = await Promise.all([
    fetch("/api/account-summary", { credentials: "include" }).then((r) => r.json()).catch(() => ({})),
    fetch("/api/history", { credentials: "include" }).then((r) => r.json()).then((d) => dedupeHistory(d.items || [])).catch(() => []),
    fetch("/api/library", { credentials: "include" }).then((r) => r.json()).then((d) => d.items || []).catch(() => [])
  ]);
  feedGrid.innerHTML = `
    <div style="border:1px solid #e5e7eb;border-radius:12px;padding:18px;background:#fff;margin-bottom:16px;">
      <h2 style="margin:0 0 6px;">${summary.email || "Student"}</h2>
      <div style="color:#475569;font-size:14px;">Notes: ${summary.notes || 0} • Bookmarks: ${summary.bookmarks || 0} • Completed: ${summary.completed || 0} • Study Time: ${formatHMS(summary.seconds_studied || 0)}</div>
    </div>
    <h3 style="margin:0 0 10px;">History</h3>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;margin-bottom:18px;">
      ${hist.map((v) => `<a href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;background:#fff;display:block;"><img src="https://img.youtube.com/vi/${v.id}/mqdefault.jpg" style="width:100%;height:125px;object-fit:cover;display:block;" /><div style="padding:8px;font-size:13px;font-weight:600;">${v.title}</div></a>`).join("") || "<p>No history</p>"}
    </div>
    <h3 style="margin:0 0 10px;">Bookmarks / Playlists</h3>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px;">
      ${lib.map((v) => `<a href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener" style="text-decoration:none;color:inherit;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;background:#fff;display:block;"><img src="https://img.youtube.com/vi/${v.id}/mqdefault.jpg" style="width:100%;height:125px;object-fit:cover;display:block;" /><div style="padding:8px;font-size:13px;font-weight:600;">${v.title}</div></a>`).join("") || "<p>No bookmarks</p>"}
    </div>`;
}

async function renderNotes(filterQ = "") {
  feedGrid.style.display = "block";
  const data = await fetch("/api/notes", { credentials: "include" }).then((r) => r.json()).catch(() => ({ items: [] }));
  const items = (data.items || []).filter(
    (n) => !filterQ || `${n.title} ${n.body}`.toLowerCase().includes(filterQ.toLowerCase())
  );
  feedGrid.innerHTML = `
    <div style="border:1px solid #e5e7eb;border-radius:10px;padding:12px;background:#fff;margin-bottom:14px;">
      <input id="noteTitle" placeholder="Topic / Note Title" style="width:100%;padding:8px;margin-bottom:8px;box-sizing:border-box;" />
      <textarea id="noteBody" rows="3" placeholder="अपने Study Notes लिखें..." style="width:100%;padding:8px;margin-bottom:8px;box-sizing:border-box;"></textarea>
      <button id="saveNoteBtn" style="padding:8px 14px;background:#2563EB;color:#fff;border:0;border-radius:6px;">Save Note</button>
    </div>
    ${items.map((n) => `<div style="border:1px solid #e5e7eb;border-radius:10px;padding:12px;background:#fff;margin-bottom:8px;"><b>${n.title}</b><p style="margin:6px 0;">${n.body}</p><button class="del-note-btn" data-id="${n.id}">Delete</button></div>`).join("")}`;
  document.getElementById("saveNoteBtn")?.addEventListener("click", async () => {
    const title = (document.getElementById("noteTitle")?.value || "").trim() || "Note";
    const body = (document.getElementById("noteBody")?.value || "").trim();
    if (!body) return;
    await fetch("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ title, body })
    });
    renderNotes(filterQ);
  });
  feedGrid.querySelectorAll(".del-note-btn").forEach((b) =>
    b.addEventListener("click", async () => {
      await fetch(`/api/notes?id=${b.dataset.id}`, { method: "DELETE", credentials: "include" });
      renderNotes(filterQ);
    })
  );
}

async function fetchMoreQuizQuestions(topic, count = 10, replace = false) {
  const st = document.getElementById("quizStatus");
  if (st) st.textContent = "नए study MCQ questions बन रहे हैं...";
  const res = await fetch("/api/quiz-generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ topic, count, offset: replace ? 0 : quizQuestions.length })
  }).catch(() => null);
  const d = res ? await res.json().catch(() => ({})) : {};
  if (d.blocked) {
    if (st) st.textContent = "सिर्फ़ study topic के MCQ questions बन सकते हैं।";
    return;
  }
  const added = d.items || [];
  if (!added.length) return;
  quizQuestions = replace ? added : [...quizQuestions, ...added];
  renderQuiz(topic, false);
}

function renderQuiz(topic = "General Study", autoGenerate = false) {
  feedGrid.style.display = "block";
  feedGrid.innerHTML = `
    <div style="border:1px solid #e5e7eb;border-radius:10px;padding:16px;background:#fff;">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-bottom:10px;">
        <div>
          <h3 style="margin:0;">Unlimited Study MCQ Quiz (${quizQuestions.length} Loaded)</h3>
          <div style="font-size:12px;color:#475569;">Total Answered: ${totalQuizAnswered} | Correct: ${totalQuizCorrect}</div>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <input id="quizTopicInput" value="${topic}" placeholder="Topic लिखें..." style="padding:7px 10px;border:1px solid #cbd5e1;border-radius:6px;" />
          <button id="genMoreQuizBtn" type="button" style="padding:7px 12px;background:#2563EB;color:#fff;border:0;border-radius:6px;cursor:pointer;">+10 More Questions</button>
          <button id="resetQuizBtn" type="button" style="padding:7px 12px;border:1px solid #cbd5e1;background:#fff;border-radius:6px;cursor:pointer;">Reset</button>
        </div>
      </div>
      <div id="quizStatus" style="font-size:12px;color:#2563EB;margin-bottom:10px;"></div>
      ${quizQuestions.map((item, idx) => `<div style="margin-bottom:14px;"><div><b>${idx + 1}. ${item.q}</b></div>${item.opts.map((o, oi) => `<label style="display:block;margin-top:4px;"><input type="radio" name="q${idx}" value="${oi}" /> ${o}</label>`).join("")}</div>`).join("")}
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <button id="submitQuizBtn" style="padding:8px 16px;background:#16a34a;color:#fff;border:0;border-radius:6px;cursor:pointer;">Submit & Load Next Batch</button>
        <p id="quizResult" style="font-weight:700;margin:0;"></p>
      </div>
    </div>`;
  if (autoGenerate) return fetchMoreQuizQuestions(topic, 10, true);
  document.getElementById("quizTopicInput")?.addEventListener("input", (e) => {
    clearTimeout(searchDebounceTimer);
    const val = e.target.value.trim();
    if (!val) return;
    searchDebounceTimer = setTimeout(() => fetchMoreQuizQuestions(val, 10, true), 500);
  });
  document.getElementById("genMoreQuizBtn")?.addEventListener("click", () =>
    fetchMoreQuizQuestions((document.getElementById("quizTopicInput")?.value || "General Study").trim(), 10, false)
  );
  document.getElementById("resetQuizBtn")?.addEventListener("click", () => {
    quizQuestions = [...QUIZ_BANK];
    renderQuiz("General Study", false);
  });
  document.getElementById("submitQuizBtn")?.addEventListener("click", async () => {
    let score = 0, answered = 0;
    quizQuestions.forEach((item, idx) => {
      const picked = document.querySelector(`input[name="q${idx}"]:checked`);
      if (picked) {
        answered += 1;
        if (Number(picked.value) === item.ans) score += 1;
      }
    });
    totalQuizAnswered += answered;
    totalQuizCorrect += score;
    document.getElementById("quizResult").textContent = `Batch Score: ${score}/${quizQuestions.length} — अगले 10 सवाल लोड हो रहे हैं...`;
    await fetchMoreQuizQuestions((document.getElementById("quizTopicInput")?.value || topic || "General Study").trim(), 10, true);
  });
}

async function renderProgress() {
  feedGrid.style.display = "block";
  const data = await fetch("/api/progress", { credentials: "include" }).then((r) => r.json()).catch(() => ({ items: [], completed_count: 0, total_count: 0 }));
  const pct = data.total_count ? Math.round((data.completed_count / data.total_count) * 100) : 0;
  feedGrid.innerHTML = `<div style="border:1px solid #e5e7eb;border-radius:10px;padding:16px;background:#fff;"><h3>Course Progress: ${pct}% (${data.completed_count}/${data.total_count})</h3>${(data.items || []).map((p) => `<div style="padding:8px 0;border-bottom:1px solid #f1f5f9;">${p.completed ? "✅" : "⏳"} ${p.title}</div>`).join("")}</div>`;
}

function renderTutor(prefill = "") {
  feedGrid.style.display = "block";
  feedGrid.innerHTML = `
    <div style="border:1px solid #e5e7eb;border-radius:10px;padding:16px;background:#fff;">
      <h3>AI Study Tutor</h3>
      <input id="tutorPrompt" value="${prefill}" placeholder="कोई study सवाल पूछें..." style="width:100%;padding:8px;margin-bottom:8px;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:6px;" />
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button id="askTutorBtn" style="padding:8px 14px;background:#2563EB;color:#fff;border:0;border-radius:6px;cursor:pointer;">Ask AI Tutor</button>
        <button id="saveTutorNoteBtn" style="padding:8px 14px;border:1px solid #2563EB;color:#2563EB;background:#fff;border-radius:6px;cursor:pointer;">Save as Note</button>
      </div>
      <div id="tutorReply" style="margin-top:12px;padding:12px;background:#f8fafc;border-radius:8px;white-space:pre-line;">सवाल लिखें और Ask AI Tutor दबाएँ।</div>
      <div style="display:flex;gap:8px;margin-top:10px;align-items:center;">
        <button id="fbHelpful" style="padding:6px 10px;cursor:pointer;">Helpful ✓</button>
        <button id="fbVerify" style="padding:6px 10px;cursor:pointer;">Needs Verification ⚠</button>
        <span id="fbStatus" style="font-size:12px;color:#16a34a;"></span>
      </div>
    </div>`;
  let lastPrompt = "", lastReply = "";
  const replyBox = document.getElementById("tutorReply"), fbStatus = document.getElementById("fbStatus");
  document.getElementById("askTutorBtn")?.addEventListener("click", async () => {
    lastPrompt = (document.getElementById("tutorPrompt")?.value || "").trim();
    if (!lastPrompt) return (replyBox.textContent = "पहले कोई study सवाल लिखें।");
    replyBox.textContent = "सोच रहा हूँ...";
    const res = await fetch("/api/ai-tutor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ prompt: lastPrompt })
    }).catch(() => null);
    const d = res ? await res.json().catch(() => ({})) : {};
    lastReply = d.reply || "जवाब नहीं मिल पाया।";
    replyBox.textContent = lastReply;
  });
  document.getElementById("saveTutorNoteBtn")?.addEventListener("click", async () => {
    if (!lastReply) return (fbStatus.textContent = "पहले जवाब generate करें।");
    await fetch("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ title: `AI Tutor: ${lastPrompt || "Study"}`, body: lastReply })
    });
    fbStatus.textContent = "Note में सेव हो गया ✓";
  });
  const sendFb = async (rating) => {
    const res = await fetch("/api/ai-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ prompt: lastPrompt, rating })
    }).catch(() => null);
    if (res && res.ok) fbStatus.textContent = rating === "helpful" ? "Feedback saved: Helpful ✓" : "Flagged for verification ⚠";
  };
  document.getElementById("fbHelpful")?.addEventListener("click", () => sendFb("helpful"));
  document.getElementById("fbVerify")?.addEventListener("click", () => sendFb("needs_verification"));
}

async function renderCommunity(filterQ = "") {
  feedGrid.style.display = "block";
  const data = await fetch("/api/community", { credentials: "include" }).then((r) => r.json()).catch(() => ({ items: [] }));
  const items = (data.items || []).filter(
    (p) => !filterQ || `${p.subject} ${p.message}`.toLowerCase().includes(filterQ.toLowerCase())
  );
  feedGrid.innerHTML = `
    <div style="border:1px solid #e5e7eb;border-radius:10px;padding:12px;background:#fff;margin-bottom:12px;">
      <input id="commSubj" placeholder="Subject" style="width:100%;padding:8px;margin-bottom:8px;box-sizing:border-box;" />
      <textarea id="commMsg" rows="2" placeholder="Doubt या study tip लिखें..." style="width:100%;padding:8px;margin-bottom:8px;box-sizing:border-box;"></textarea>
      <button id="postCommBtn" style="padding:8px 14px;background:#2563EB;color:#fff;border:0;border-radius:6px;">Post</button>
    </div>
    ${items.map((p) => `<div style="border:1px solid #e5e7eb;border-radius:8px;padding:10px;background:#fff;margin-bottom:8px;"><b>[${p.subject}]</b> ${p.message}</div>`).join("")}`;
  document.getElementById("postCommBtn")?.addEventListener("click", async () => {
    const subject = (document.getElementById("commSubj")?.value || "Study").trim();
    const message = (document.getElementById("commMsg")?.value || "").trim();
    if (!message) return;
    await fetch("/api/community", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ subject, message })
    });
    renderCommunity(filterQ);
  });
}

async function loadFeed(query, forceFetch = false) {
  const low = (query || "").toLowerCase();
  if (BLOCKED_CLIENT.some((w) => low.includes(w))) {
    feedGrid.style.display = "block";
    feedGrid.innerHTML = `<p style="color:#dc2626;font-weight:600;">StudyTube में सिर्फ़ पढ़ाई से जुड़े टॉपिक ही allowed हैं।</p>`;
    return;
  }
  if (!forceFetch && query === lastFetchedQuery && lastFetchedTab === "home" && feedGrid.children.length) {
    return;
  }
  feedGrid.style.display = "grid";
  feedGrid.style.gridTemplateColumns = "repeat(auto-fill,minmax(270px,1fr))";
  feedGrid.innerHTML = "<p>Loading study lectures...</p>";
  const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, { credentials: "include" });
  if (res.status === 401) return showAuth("पहले Login करें।");
  const data = await res.json().catch(() => ({ items: [] }));
  if (data.blocked) {
    feedGrid.style.display = "block";
    feedGrid.innerHTML = `<p style="color:#dc2626;font-weight:600;">StudyTube में सिर्फ़ पढ़ाई से जुड़े टॉपिक ही allowed हैं।</p>`;
    return;
  }
  const items = data.items || [];
  lastFetchedQuery = query;
  lastFetchedTab = "home";
  if (!items.length) return (feedGrid.innerHTML = "<p>कोई study वीडियो नहीं मिला।</p>");
  feedGrid.innerHTML = items.map((v) => videoCardHTML(v, query)).join("");
  bindCardActions(feedGrid);
}

const searchInputEl = document.getElementById("searchInput");
searchInputEl?.addEventListener("input", () => {
  clearTimeout(searchDebounceTimer);
  const q = (searchInputEl.value || "").trim();
  searchDebounceTimer = setTimeout(() => {
    openTab(currentTab, q, true);
  }, 350);
});
searchInputEl?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    clearTimeout(searchDebounceTimer);
    openTab(currentTab, (searchInputEl.value || "").trim(), true);
  }
});
document.getElementById("searchBtn")?.addEventListener("click", () => {
  clearTimeout(searchDebounceTimer);
  openTab(currentTab, (searchInputEl?.value || "").trim(), true);
});

function startCountdown() {
  clearInterval(timerInterval);
  const display = document.getElementById("timerDisplay");
  display.textContent = formatHMS(remainingSeconds);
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
    display.textContent = formatHMS(remainingSeconds);
    if (studiedDelta >= 15) flushStudyTime();
  }, 1000);
}

document.getElementById("startTimerBtn")?.addEventListener("click", () => {
  remainingSeconds = Math.max(
    0,
    (Number(timerHours.value) || 0) * 3600 +
      (Number(timerMinutes.value) || 0) * 60 +
      (Number(timerSeconds.value) || 0)
  );
  startCountdown();
});
document.getElementById("pauseTimerBtn")?.addEventListener("click", () => {
  clearInterval(timerInterval);
  flushStudyTime();
});
document.getElementById("resetTimerBtn")?.addEventListener("click", () => {
  clearInterval(timerInterval);
  remainingSeconds = 0;
  timerDisplay.textContent = "00:00:00";
  flushStudyTime();
});

(async function boot() {
  const res = await fetch("/api/me", { credentials: "include" }).catch(() => null);
  if (res && res.ok) {
    const d = await res.json();
    showApp(d.email, d.seconds_studied || 0);
  } else {
    showAuth("");
  }
})();
