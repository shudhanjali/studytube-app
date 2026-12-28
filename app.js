const authGate = document.getElementById("authGate");
const appShell = document.getElementById("appShell");
const authMsg = document.getElementById("authMsg");
const feedGrid = document.getElementById("feedGrid");

let currentTab = "home";
let timerInterval = null;
let remainingSeconds = 0;

const DEFAULT_CHANNELS = [
  { id: "studyhub", name: "StudyHub", topic: "SQL tutorial" },
  { id: "codeacademy", name: "Code Academy", topic: "Python tutorial" },
  { id: "logiclab", name: "Digital Logic Lab", topic: "digital electronics" }
];

function getSubs() {
  try {
    return JSON.parse(localStorage.getItem("st_subs") || "null") || DEFAULT_CHANNELS;
  } catch {
    return DEFAULT_CHANNELS;
  }
}

function setSubs(list) {
  localStorage.setItem("st_subs", JSON.stringify(list));
}

function getLibrary() {
  try {
    return JSON.parse(localStorage.getItem("st_library") || "[]");
  } catch {
    return [];
  }
}

function setLibrary(list) {
  localStorage.setItem("st_library", JSON.stringify(list));
}

function highlightTab(tab) {
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.style.background = active ? "#2563EB" : "#fff";
    btn.style.color = active ? "#fff" : "#111827";
    btn.style.borderColor = active ? "#2563EB" : "#cbd5e1";
  });
}

function showApp(email) {
  if (authGate) authGate.style.display = "none";
  if (appShell) appShell.style.display = "block";
  const badge = document.getElementById("userEmailBadge");
  if (badge) badge.textContent = email || "";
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

  if (!email.includes("@")) {
    authMsg.textContent = "सही Email डालें।";
    return;
  }
  if (password.length < 6) {
    authMsg.textContent = "Password कम से कम 6 अक्षरों का रखें।";
    return;
  }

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
      showApp(data.email || email);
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
  await fetch("/api/logout", { method: "POST", credentials: "include" }).catch(() => {});
  showAuth("Logged out");
});

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", (e) => {
    e.preventDefault();
    currentTab = btn.dataset.tab || "home";
    highlightTab(currentTab);
    const q = (document.getElementById("searchInput")?.value || "").trim();
    if (currentTab === "subscriptions") {
      renderSubscriptions();
    } else if (currentTab === "library") {
      renderLibrary();
    } else if (currentTab === "shorts") {
      loadFeed(q || "study shorts");
    } else {
      loadFeed(q || "study motivation");
    }
  });
});

function renderSubscriptions() {
  if (!feedGrid) return;
  const subs = getSubs();
  feedGrid.style.display = "block";
  feedGrid.innerHTML = `
    <div style="display:flex;gap:8px;margin-bottom:14px;flex-wrap:wrap;">
      <input id="newChannelInput" type="text" placeholder="नया चैनल या विषय जोड़ें (जैसे: Physics Wallah)" style="flex:1;min-width:200px;padding:10px;border:1px solid #cbd5e1;border-radius:8px;" />
      <button id="addChannelBtn" type="button" style="padding:10px 14px;background:#2563EB;color:#fff;border:0;border-radius:8px;cursor:pointer;">Subscribe</button>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:12px;">
      ${subs.map((ch, idx) => `
        <div style="border:1px solid #e5e7eb;border-radius:10px;padding:14px;background:#fff;">
          <div style="font-weight:700;font-size:15px;">📺 ${ch.name}</div>
          <div style="color:#64748b;font-size:13px;margin:4px 0 10px;">Topic: ${ch.topic}</div>
          <div style="display:flex;gap:8px;">
            <button type="button" class="open-sub-btn" data-topic="${ch.topic}" style="padding:6px 10px;background:#2563EB;color:#fff;border:0;border-radius:6px;cursor:pointer;">Videos देखें</button>
            <button type="button" class="remove-sub-btn" data-idx="${idx}" style="padding:6px 10px;border:1px solid #cbd5e1;background:#fff;border-radius:6px;cursor:pointer;">Unsubscribe</button>
          </div>
        </div>
      `).join("")}
    </div>
  `;

  document.getElementById("addChannelBtn")?.addEventListener("click", () => {
    const val = (document.getElementById("newChannelInput")?.value || "").trim();
    if (!val) return;
    const updated = [...getSubs(), { id: Date.now().toString(), name: val, topic: val }];
    setSubs(updated);
    renderSubscriptions();
  });

  feedGrid.querySelectorAll(".open-sub-btn").forEach((b) => {
    b.addEventListener("click", () => {
      currentTab = "home";
      highlightTab("home");
      loadFeed(b.dataset.topic || "study");
    });
  });

  feedGrid.querySelectorAll(".remove-sub-btn").forEach((b) => {
    b.addEventListener("click", () => {
      const idx = Number(b.dataset.idx);
      const updated = getSubs().filter((_, i) => i !== idx);
      setSubs(updated);
      renderSubscriptions();
    });
  });
}

function renderLibrary() {
  if (!feedGrid) return;
  const saved = getLibrary();
  feedGrid.style.display = "grid";
  feedGrid.style.gridTemplateColumns = "repeat(auto-fill,minmax(260px,1fr))";
  if (!saved.length) {
    feedGrid.innerHTML = `<p style="color:#64748b;">Library खाली है। Home या Shorts में किसी वीडियो पर <b>Save to Library</b> दबाएँ।</p>`;
    return;
  }
  feedGrid.innerHTML = saved.map((v, i) => `
    <div style="border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;background:#fff;">
      <iframe width="100%" height="170" src="https://www.youtube.com/embed/${v.id}" title="${v.title}" frameborder="0" allowfullscreen></iframe>
      <div style="padding:10px;">
        <div style="font-weight:600;font-size:14px;">${v.title}</div>
        <button type="button" class="remove-lib-btn" data-idx="${i}" style="margin-top:8px;padding:6px 10px;border:1px solid #cbd5e1;background:#fff;border-radius:6px;cursor:pointer;">Remove</button>
      </div>
    </div>
  `).join("");

  feedGrid.querySelectorAll(".remove-lib-btn").forEach((b) => {
    b.addEventListener("click", () => {
      const idx = Number(b.dataset.idx);
      const updated = getLibrary().filter((_, i) => i !== idx);
      setLibrary(updated);
      renderLibrary();
    });
  });
}

async function loadFeed(query) {
  if (!feedGrid) return;
  feedGrid.style.display = "grid";
  feedGrid.style.gridTemplateColumns = "repeat(auto-fill,minmax(260px,1fr))";
  feedGrid.innerHTML = "<p>Loading...</p>";

  const endpoint = currentTab === "shorts" ? "/api/shorts" : "/api/search";
  const res = await fetch(`${endpoint}?q=${encodeURIComponent(query)}`, {
    credentials: "include"
  });
  if (res.status === 401) {
    showAuth("पहले Login करें।");
    return;
  }
  const data = await res.json().catch(() => ({ items: [] }));
  const items = data.items || [];
  if (!items.length) {
    feedGrid.innerHTML = "<p>कोई वीडियो नहीं मिला।</p>";
    return;
  }

  feedGrid.innerHTML = items.map((v) => `
    <div style="border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;background:#fff;">
      <iframe width="100%" height="170" src="https://www.youtube.com/embed/${v.id}" title="${v.title}" frameborder="0" allowfullscreen></iframe>
      <div style="padding:10px;">
        <div style="font-weight:600;font-size:14px;">${v.title}</div>
        <div style="color:#64748b;font-size:12px;margin-top:4px;">${v.channel}</div>
        <button type="button" class="save-lib-btn" data-id="${v.id}" data-title="${encodeURIComponent(v.title)}" style="margin-top:8px;padding:6px 10px;border:1px solid #2563EB;color:#2563EB;background:#fff;border-radius:6px;cursor:pointer;">Save to Library</button>
      </div>
    </div>
  `).join("");

  feedGrid.querySelectorAll(".save-lib-btn").forEach((b) => {
    b.addEventListener("click", () => {
      const id = b.dataset.id;
      const title = decodeURIComponent(b.dataset.title || "Video");
      const lib = getLibrary();
      if (!lib.some((x) => x.id === id)) {
        lib.unshift({ id, title });
        setLibrary(lib);
      }
      b.textContent = "Saved ✓";
    });
  });
}

document.getElementById("searchBtn")?.addEventListener("click", () => {
  const q = (document.getElementById("searchInput")?.value || "").trim() || "study";
  if (currentTab === "subscriptions" || currentTab === "library") {
    currentTab = "home";
    highlightTab("home");
  }
  loadFeed(q);
});

function formatHMS(sec) {
  const h = String(Math.floor(sec / 3600)).padStart(2, "0");
  const m = String(Math.floor((sec % 3600) / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${h}:${m}:${s}`;
}

document.getElementById("startTimerBtn")?.addEventListener("click", () => {
  const h = parseInt(document.getElementById("timerHours")?.value || "0", 10) || 0;
  const m = parseInt(document.getElementById("timerMinutes")?.value || "0", 10) || 0;
  const s = parseInt(document.getElementById("timerSeconds")?.value || "0", 10) || 0;
  remainingSeconds = Math.max(0, h * 3600 + m * 60 + s);

  clearInterval(timerInterval);
  const display = document.getElementById("timerDisplay");
  if (display) display.textContent = formatHMS(remainingSeconds);

  timerInterval = setInterval(() => {
    if (remainingSeconds <= 0) {
      clearInterval(timerInterval);
      return;
    }
    remainingSeconds -= 1;
    if (display) display.textContent = formatHMS(remainingSeconds);
  }, 1000);
});

document.getElementById("stopTimerBtn")?.addEventListener("click", () => {
  clearInterval(timerInterval);
});

(async function boot() {
  try {
    const res = await fetch("/api/me", { credentials: "include" });
    if (res.ok) {
      const data = await res.json();
      showApp(data.email);
    } else {
      showAuth("");
    }
  } catch {
    showAuth("");
  }
})();
