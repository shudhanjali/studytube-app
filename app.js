const authGate = document.getElementById("authGate");
const appShell = document.getElementById("appShell");
const authMsg = document.getElementById("authMsg");
const feedGrid = document.getElementById("feedGrid");

let currentTab = "home";
let timerInterval = null;
let remainingSeconds = 0;
let studiedDelta = 0;
let totalStudiedSeconds = 0;

const BLOCKED_CLIENT = ["song", "songs", "music", "movie", "trailer", "comedy", "funny", "roast", "gaming", "gameplay", "vlog", "dance"];

const QUIZ_BANK = [
  { q: "SQL में PRIMARY KEY का मुख्य काम क्या है?", opts: ["Duplicate rows बढ़ाना", "हर row को uniquely पहचानना", "Table delete करना", "Index हटाना"], ans: 1 },
  { q: "भारत की राजधानी क्या है?", opts: ["मुंबई", "नई दिल्ली", "कोलकाता", "चेन्नई"], ans: 1 },
  { q: "12 × 8 कितना होता है?", opts: ["84", "92", "96", "104"], ans: 2 }
];

function formatHMS(sec) {
  const s = Math.max(0, Number(sec) || 0);
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map((v) => String(v).padStart(2, "0")).join(":");
}

function updateStudyBadge() {
  const badge = document.getElementById("studyBadge");
  if (badge) badge.textContent = `Studied: ${formatHMS(totalStudiedSeconds)}`;
}

function renderContinueBanner() {
  const banner = document.getElementById("continueBanner");
  const text = document.getElementById("continueText");
  const btn = document.getElementById("continueBtn");
  if (!banner || !text || !btn) return;
  try {
    const last = JSON.parse(localStorage.getItem("st_last_video") || "null");
    if (!last || !last.id) return (banner.style.display = "none");
    banner.style.display = "flex";
    text.textContent = `Continue Watching: ${last.title}`;
    btn.onclick = () => {
      feedGrid.style.display = "block";
      feedGrid.innerHTML = `<div style="border:1px solid #e5e7eb;border-radius:10px;padding:12px;background:#fff;"><h3>${last.title}</h3><iframe width="100%" height="300" src="https://www.youtube.com/embed/${last.id}" allowfullscreen></iframe></div>`;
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
    setTimeout(() => { osc.stop(); ctx.close(); }, 600);
  } catch {}
}

async function flushStudyTime() {
  if (studiedDelta < 15) return;
  const send = studiedDelta;
  studiedDelta = 0;
  const res = await fetch("/api/study-time", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ seconds: send }) }).catch(() => null);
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
  authGate.style.display = "none";
  appShell.style.display = "block";
  document.getElementById("userEmailBadge").textContent = email || "";
  totalStudiedSeconds = studiedSec;
  updateStudyBadge();
  renderContinueBanner();
  currentTab = "home";
  highlightTab("home");
  loadFeed("study education learning");
}

function showAuth(msg = "") {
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
  const res = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ email, password }) }).catch(() => null);
  const data = res ? await res.json().catch(() => ({})) : {};
  if (res && res.ok) {
    const me = await fetch("/api/me", { credentials: "include" }).then((r) => r.json()).catch(() => ({}));
    showApp(data.email || email, me.seconds_studied || 0);
  } else showAuth(data.error || "Login/Sign Up नहीं हो पाया।");
}

document.getElementById("loginBtn")?.addEventListener("click", () => submitAuth("/api/login"));
document.getElementById("signupBtn")?.addEventListener("click", () => submitAuth("/api/signup"));
document.getElementById("logoutBtn")?.addEventListener("click", async () => {
  await flushStudyTime();
  await fetch("/api/logout", { method: "POST", credentials: "include" }).catch(() => {});
  showAuth("Logged out");
});

document.getElementById("privacyBtn")?.addEventListener("click", () => {
  feedGrid.style.display = "block";
  feedGrid.innerHTML = `<div style="border:1px solid #e5e7eb;border-radius:10px;padding:16px;background:#fff;"><h3>Privacy Policy & Data Protection</h3><p>हर student का डेटा उसके अपने account तक सीमित है। API keys repo में नहीं रखी जातीं; DRM-protected वीडियो का offline download नहीं किया जाता।</p></div>`;
});

document.querySelectorAll(".cat-btn").forEach((b) => b.addEventListener("click", () => {
  currentTab = "home"; highlightTab("home");
  document.getElementById("searchInput").value = b.dataset.q || "";
  loadFeed(b.dataset.q || "study education learning");
}));

document.querySelectorAll(".nav-btn").forEach((btn) => btn.addEventListener("click", (e) => {
  e.preventDefault();
  currentTab = btn.dataset.tab || "home";
  highlightTab(currentTab);
  const q = (document.getElementById("searchInput")?.value || "").trim();
  if (currentTab === "subscriptions") renderSubscriptions();
  else if (currentTab === "library") renderLibrary();
  else if (currentTab === "notes") renderNotes();
  else if (currentTab === "quiz") renderQuiz();
  else if (currentTab === "progress") renderProgress();
  else if (currentTab === "tutor") renderTutor();
  else if (currentTab === "community") renderCommunity();
  else if (currentTab === "dashboard") renderDashboard();
  else if (currentTab === "history") renderHistory();
  else if (currentTab === "shorts") loadFeed(q || "study learning shorts");
  else loadFeed(q || "study education learning");
}));

async function renderSubscriptions() {
  feedGrid.style.display = "block";
  const data = await fetch("/api/subscriptions", { credentials: "include" }).then((r) => r.json()).catch(() => ({ items: [] }));
  const subs = data.items || [];
  feedGrid.innerHTML = `
    <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">
      <input id="newChannelInput" type="text" placeholder="नया study चैनल या विषय जोड़ें" style="flex:1;min-width:200px;padding:10px;border:1px solid #cbd5e1;border-radius:8px;" />
      <button id="addChannelBtn" type="button" style="padding:10px 14px;background:#2563EB;color:#fff;border:0;border-radius:8px;">Subscribe</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;">
      ${subs.map((ch) => `<div style="border:1px solid #e5e7eb;border-radius:10px;padding:14px;background:#fff;"><b>📺 ${ch.name}</b><div style="color:#64748b;font-size:13px;margin:4px 0 10px;">${ch.topic}</div><button class="open-sub-btn" data-topic="${ch.topic}" style="padding:6px 10px;background:#2563EB;color:#fff;border:0;border-radius:6px;">देखें</button> <button class="remove-sub-btn" data-id="${ch.id}" style="padding:6px 10px;border:1px solid #cbd5e1;background:#fff;border-radius:6px;">Remove</button></div>`).join("")}
    </div>`;
  document.getElementById("addChannelBtn")?.addEventListener("click", async () => {
    const val = (document.getElementById("newChannelInput")?.value || "").trim();
    if (!val) return;
    await fetch("/api/subscriptions", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ name: val, topic: val }) });
    renderSubscriptions();
  });
  feedGrid.querySelectorAll(".open-sub-btn").forEach((b) => b.addEventListener("click", () => { currentTab = "home"; highlightTab("home"); loadFeed(b.dataset.topic); }));
  feedGrid.querySelectorAll(".remove-sub-btn").forEach((b) => b.addEventListener("click", async () => { await fetch(`/api/subscriptions?id=${b.dataset.id}`, { method: "DELETE", credentials: "include" }); renderSubscriptions(); }));
}

async function renderLibrary() {
  feedGrid.style.display = "grid";
  feedGrid.style.gridTemplateColumns = "repeat(auto-fill,minmax(260px,1fr))";
  const data = await fetch("/api/library", { credentials: "include" }).then((r) => r.json()).catch(() => ({ items: [] }));
  const saved = data.items || [];
  if (!saved.length) return (feedGrid.innerHTML = "<p>Bookmarks खाली हैं।</p>");
  feedGrid.innerHTML = saved.map((v) => `<div style="border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;background:#fff;"><iframe width="100%" height="170" src="https://www.youtube.com/embed/${v.id}" allowfullscreen></iframe><div style="padding:10px;"><b>${v.title}</b><div style="margin-top:8px;display:flex;gap:8px;"><a href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener">YouTube</a><button class="remove-lib-btn" data-id="${v.id}">Remove</button></div></div></div>`).join("");
  feedGrid.querySelectorAll(".remove-lib-btn").forEach((b) => b.addEventListener("click", async () => { await fetch(`/api/library?id=${b.dataset.id}`, { method: "DELETE", credentials: "include" }); renderLibrary(); }));
}

async function renderNotes() {
  feedGrid.style.display = "block";
  const data = await fetch("/api/notes", { credentials: "include" }).then((r) => r.json()).catch(() => ({ items: [] }));
  const items = data.items || [];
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
    await fetch("/api/notes", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ title, body }) });
    renderNotes();
  });
  feedGrid.querySelectorAll(".del-note-btn").forEach((b) => b.addEventListener("click", async () => { await fetch(`/api/notes?id=${b.dataset.id}`, { method: "DELETE", credentials: "include" }); renderNotes(); }));
}

function renderQuiz() {
  feedGrid.style.display = "block";
  feedGrid.innerHTML = `
    <div style="border:1px solid #e5e7eb;border-radius:10px;padding:16px;background:#fff;">
      <h3>Quick Study MCQ Quiz</h3>
      ${QUIZ_BANK.map((item, idx) => `<div style="margin-bottom:14px;"><div><b>${idx + 1}. ${item.q}</b></div>${item.opts.map((o, oi) => `<label style="display:block;margin-top:4px;"><input type="radio" name="q${idx}" value="${oi}" /> ${o}</label>`).join("")}</div>`).join("")}
      <button id="submitQuizBtn" style="padding:8px 16px;background:#2563EB;color:#fff;border:0;border-radius:6px;">Submit Quiz</button>
      <p id="quizResult" style="font-weight:700;margin-top:10px;"></p>
    </div>`;
  document.getElementById("submitQuizBtn")?.addEventListener("click", () => {
    let score = 0;
    QUIZ_BANK.forEach((item, idx) => {
      const picked = document.querySelector(`input[name="q${idx}"]:checked`);
      if (picked && Number(picked.value) === item.ans) score += 1;
    });
    document.getElementById("quizResult").textContent = `Score: ${score} / ${QUIZ_BANK.length}`;
  });
}

async function renderProgress() {
  feedGrid.style.display = "block";
  const data = await fetch("/api/progress", { credentials: "include" }).then((r) => r.json()).catch(() => ({ items: [], completed_count: 0, total_count: 0 }));
  const pct = data.total_count ? Math.round((data.completed_count / data.total_count) * 100) : 0;
  feedGrid.innerHTML = `<div style="border:1px solid #e5e7eb;border-radius:10px;padding:16px;background:#fff;"><h3>Course Progress: ${pct}% (${data.completed_count}/${data.total_count})</h3>${(data.items || []).map((p) => `<div style="padding:8px 0;border-bottom:1px solid #f1f5f9;">${p.completed ? "✅" : "⏳"} ${p.title}</div>`).join("")}</div>`;
}

function renderTutor() {
  feedGrid.style.display = "block";
  feedGrid.innerHTML = `
    <div style="border:1px solid #e5e7eb;border-radius:10px;padding:16px;background:#fff;">
      <h3>AI Study Tutor (Verification Mode)</h3>
      <input id="tutorPrompt" placeholder="कोई study सवाल पूछें (जैसे: dsa means, dbms normalization)..." style="width:100%;padding:8px;margin-bottom:8px;box-sizing:border-box;border:1px solid #cbd5e1;border-radius:6px;" />
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button id="askTutorBtn" style="padding:8px 14px;background:#2563EB;color:#fff;border:0;border-radius:6px;cursor:pointer;">Ask AI Tutor</button>
        <button id="saveTutorNoteBtn" style="padding:8px 14px;border:1px solid #2563EB;color:#2563EB;background:#fff;border-radius:6px;cursor:pointer;">Save as Note</button>
      </div>
      <div id="tutorReply" style="margin-top:12px;padding:12px;background:#f8fafc;border-radius:8px;white-space:pre-line;line-height:1.5;">सवाल लिखें और Ask AI Tutor दबाएँ।</div>
      <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;align-items:center;">
        <button id="fbHelpful" style="padding:6px 10px;cursor:pointer;">Helpful ✓</button>
        <button id="fbVerify" style="padding:6px 10px;cursor:pointer;">Needs Verification ⚠</button>
        <span id="fbStatus" style="font-size:12px;color:#16a34a;"></span>
      </div>
    </div>`;
  let lastPrompt = "";
  let lastReply = "";
  const replyBox = document.getElementById("tutorReply");
  const fbStatus = document.getElementById("fbStatus");

  document.getElementById("askTutorBtn")?.addEventListener("click", async () => {
    lastPrompt = (document.getElementById("tutorPrompt")?.value || "").trim();
    if (!lastPrompt) return (replyBox.textContent = "पहले कोई study सवाल लिखें।");
    replyBox.textContent = "सोच रहा हूँ...";
    const res = await fetch("/api/ai-tutor", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ prompt: lastPrompt }),
    }).catch(() => null);
    const d = res ? await res.json().catch(() => ({})) : {};
    lastReply = d.reply || "जवाब नहीं मिल पाया।";
    replyBox.textContent = `${lastReply}\n\n`;
  });

  document.getElementById("saveTutorNoteBtn")?.addEventListener("click", async () => {
    if (!lastReply) return (fbStatus.textContent = "पहले जवाब generate करें।");
    await fetch("/api/notes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ title: `AI Tutor: ${lastPrompt || "Study"}`, body: lastReply }),
    });
    fbStatus.textContent = "Note में सेव हो गया ✓";
  });

  const sendFb = async (rating) => {
    const res = await fetch("/api/ai-feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ prompt: lastPrompt, rating }),
    }).catch(() => null);
    if (res && res.ok) {
      fbStatus.textContent = rating === "helpful" ? "Feedback saved: Helpful ✓" : "Flagged for verification ⚠";
    }
  };
  document.getElementById("fbHelpful")?.addEventListener("click", () => sendFb("helpful"));
  document.getElementById("fbVerify")?.addEventListener("click", () => sendFb("needs_verification"));
}

async function renderCommunity() {
  feedGrid.style.display = "block";
  const data = await fetch("/api/community", { credentials: "include" }).then((r) => r.json()).catch(() => ({ items: [] }));
  feedGrid.innerHTML = `
    <div style="border:1px solid #e5e7eb;border-radius:10px;padding:12px;background:#fff;margin-bottom:12px;">
      <input id="commSubj" placeholder="Subject (जैसे: Maths, GK, Coding)" style="width:100%;padding:8px;margin-bottom:8px;box-sizing:border-box;" />
      <textarea id="commMsg" rows="2" placeholder="Doubt या study tip लिखें..." style="width:100%;padding:8px;margin-bottom:8px;box-sizing:border-box;"></textarea>
      <button id="postCommBtn" style="padding:8px 14px;background:#2563EB;color:#fff;border:0;border-radius:6px;">Post</button>
    </div>
    ${(data.items || []).map((p) => `<div style="border:1px solid #e5e7eb;border-radius:8px;padding:10px;background:#fff;margin-bottom:8px;"><b>[${p.subject}]</b> ${p.message}</div>`).join("")}`;
  document.getElementById("postCommBtn")?.addEventListener("click", async () => {
    const subject = (document.getElementById("commSubj")?.value || "Study").trim();
    const message = (document.getElementById("commMsg")?.value || "").trim();
    if (!message) return;
    await fetch("/api/community", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ subject, message }) });
    renderCommunity();
  });
}

async function renderDashboard() {
  feedGrid.style.display = "block";
  const d = await fetch("/api/account-summary", { credentials: "include" }).then((r) => r.json()).catch(() => ({}));
  feedGrid.innerHTML = `<div style="border:1px solid #e5e7eb;border-radius:10px;padding:16px;background:#fff;"><h3>My Account Panel</h3><p>Account: ${d.email || ""}</p><p>Notes: ${d.notes || 0} | Bookmarks: ${d.bookmarks || 0} | Completed: ${d.completed || 0}</p><p>Total Study Time: ${formatHMS(d.seconds_studied || 0)}</p></div>`;
}

async function renderHistory() {
  feedGrid.style.display = "block";
  const data = await fetch("/api/history", { credentials: "include" }).then((r) => r.json()).catch(() => ({ items: [] }));
  const items = data.items || [];
  feedGrid.innerHTML = items.length ? items.map((v) => `<div style="border:1px solid #e5e7eb;border-radius:8px;padding:10px;margin-bottom:8px;background:#fff;display:flex;justify-content:space-between;"><span>🕒 ${v.title}</span><a href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener">Open</a></div>`).join("") : "<p>अभी तक कोई history नहीं है।</p>";
}

async function loadFeed(query) {
  const low = (query || "").toLowerCase();
  if (BLOCKED_CLIENT.some((w) => low.includes(w))) {
    feedGrid.style.display = "block";
    feedGrid.innerHTML = `<p style="color:#dc2626;font-weight:600;">StudyTube में सिर्फ़ पढ़ाई से जुड़े टॉपिक ही allowed हैं।</p>`;
    return;
  }
  feedGrid.style.display = "grid";
  feedGrid.style.gridTemplateColumns = "repeat(auto-fill,minmax(260px,1fr))";
  feedGrid.innerHTML = "<p>Loading study videos...</p>";
  const res = await fetch(`${currentTab === "shorts" ? "/api/shorts" : "/api/search"}?q=${encodeURIComponent(query)}`, { credentials: "include" });
  if (res.status === 401) return showAuth("पहले Login करें।");
  const data = await res.json().catch(() => ({ items: [] }));
  if (data.blocked) {
    feedGrid.style.display = "block";
    feedGrid.innerHTML = `<p style="color:#dc2626;font-weight:600;">StudyTube में सिर्फ़ पढ़ाई से जुड़े टॉपिक ही allowed हैं।</p>`;
    return;
  }
  const items = data.items || [];
  if (!items.length) return (feedGrid.innerHTML = "<p>कोई study वीडियो नहीं मिला।</p>");

  feedGrid.innerHTML = items.map((v) => `
    <div style="border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;background:#fff;">
      <iframe width="100%" height="170" src="https://www.youtube.com/embed/${v.id}" allowfullscreen></iframe>
      <div style="padding:10px;">
        <div style="font-weight:600;font-size:14px;">${v.title}</div>
        <div style="display:flex;gap:6px;margin-top:8px;flex-wrap:wrap;align-items:center;">
          <button class="save-lib-btn" data-id="${v.id}" data-title="${encodeURIComponent(v.title)}" data-channel="${encodeURIComponent(v.channel)}" style="padding:5px 8px;border:1px solid #2563EB;color:#2563EB;background:#fff;border-radius:6px;">Bookmark</button>
          <button class="done-btn" data-id="${v.id}" data-title="${encodeURIComponent(v.title)}" style="padding:5px 8px;border:1px solid #16a34a;color:#16a34a;background:#fff;border-radius:6px;">Completed</button>
          <a class="yt-open-link" data-id="${v.id}" data-title="${encodeURIComponent(v.title)}" href="https://www.youtube.com/watch?v=${v.id}" target="_blank" rel="noopener" style="font-size:12px;color:#2563EB;">YouTube</a>
        </div>
      </div>
    </div>`).join("");

  feedGrid.querySelectorAll(".save-lib-btn").forEach((b) => b.addEventListener("click", async () => {
    await fetch("/api/library", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ id: b.dataset.id, title: decodeURIComponent(b.dataset.title), channel: decodeURIComponent(b.dataset.channel) }) });
    b.textContent = "Saved ✓";
  }));
  feedGrid.querySelectorAll(".done-btn").forEach((b) => b.addEventListener("click", async () => {
    await fetch("/api/progress", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify({ id: b.dataset.id, title: decodeURIComponent(b.dataset.title), completed: true }) });
    b.textContent = "Done ✓";
  }));
  feedGrid.querySelectorAll(".yt-open-link").forEach((a) => a.addEventListener("click", () => {
    const item = { id: a.dataset.id, title: decodeURIComponent(a.dataset.title) };
    localStorage.setItem("st_last_video", JSON.stringify(item));
    renderContinueBanner();
    fetch("/api/history", { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "include", body: JSON.stringify(item) }).catch(() => {});
  }));
}

document.getElementById("searchBtn")?.addEventListener("click", () => {
  const q = (document.getElementById("searchInput")?.value || "").trim() || "study education learning";
  if (!["home", "shorts"].includes(currentTab)) { currentTab = "home"; highlightTab("home"); }
  loadFeed(q);
});

function startCountdown() {
  clearInterval(timerInterval);
  const display = document.getElementById("timerDisplay");
  display.textContent = formatHMS(remainingSeconds);
  timerInterval = setInterval(() => {
    if (remainingSeconds <= 0) { clearInterval(timerInterval); playBeep(); flushStudyTime(); return; }
    remainingSeconds -= 1; studiedDelta += 1; totalStudiedSeconds += 1;
    updateStudyBadge();
    display.textContent = formatHMS(remainingSeconds);
    if (studiedDelta >= 15) flushStudyTime();
  }, 1000);
}

document.getElementById("startTimerBtn")?.addEventListener("click", () => {
  remainingSeconds = Math.max(0, (Number(timerHours.value) || 0) * 3600 + (Number(timerMinutes.value) || 0) * 60 + (Number(timerSeconds.value) || 0));
  startCountdown();
});
document.getElementById("pauseTimerBtn")?.addEventListener("click", () => { clearInterval(timerInterval); flushStudyTime(); });
document.getElementById("resetTimerBtn")?.addEventListener("click", () => { clearInterval(timerInterval); remainingSeconds = 0; timerDisplay.textContent = "00:00:00"; flushStudyTime(); });

(async function boot() {
  const res = await fetch("/api/me", { credentials: "include" }).catch(() => null);
  if (res && res.ok) { const d = await res.json(); showApp(d.email, d.seconds_studied || 0); }
  else showAuth("");
})();
