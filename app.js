const authGate = document.getElementById("authGate");
const appShell = document.getElementById("appShell");
const authMsg = document.getElementById("authMsg");
const feedGrid = document.getElementById("feedGrid");

let currentTab = "home";
let timerInterval = null;
let remainingSeconds = 0;

function showApp(email) {
  if (authGate) authGate.style.display = "none";
  if (appShell) appShell.style.display = "block";
  const badge = document.getElementById("userEmailBadge");
  if (badge) badge.textContent = email || "";
  loadFeed("study motivation");
}

function showAuth(message = "") {
  if (appShell) appShell.style.display = "none";
  if (authGate) authGate.style.display = "block";
  if (authMsg) authMsg.textContent = message;
}

async function submitAuth(endpoint) {
  const email = document.getElementById("authEmail")?.value.trim() || "";
  const password = document.getElementById("authPass")?.value || "";
  authMsg.textContent = "Please wait...";

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json().catch(() => ({}));
  if (res.ok) {
    authMsg.textContent = "";
    showApp(data.email);
  } else {
    showAuth(data.error || "Login failed");
  }
}

document.getElementById("loginBtn")?.addEventListener("click", () => submitAuth("/api/login"));
document.getElementById("signupBtn")?.addEventListener("click", () => submitAuth("/api/signup"));
document.getElementById("logoutBtn")?.addEventListener("click", async () => {
  await fetch("/api/logout", { method: "POST", credentials: "include" });
  showAuth("Logged out");
});

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    currentTab = btn.dataset.tab || "home";
    const q = document.getElementById("searchInput")?.value.trim() || "study";
    loadFeed(q);
  });
});

async function loadFeed(query) {
  if (!feedGrid) return;
  const endpoint = currentTab === "shorts" ? "/api/shorts" : "/api/search";
  const res = await fetch(`${endpoint}?q=${encodeURIComponent(query)}`, {
    credentials: "include",
  });
  if (res.status === 401) {
    showAuth("Please login first");
    return;
  }
  const data = await res.json().catch(() => ({ items: [] }));
  const items = data.items || [];
  if (!items.length) {
    feedGrid.innerHTML = "<p>No videos found.</p>";
    return;
  }
  feedGrid.innerHTML = items
    .map(
      (v) => `
      <div style="border:1px solid #e5e7eb;border-radius:10px;overflow:hidden;background:#fff;">
        <iframe width="100%" height="170" src="https://www.youtube.com/embed/${v.id}" title="${v.title}" frameborder="0" allowfullscreen></iframe>
        <div style="padding:10px;">
          <div style="font-weight:600;font-size:14px;">${v.title}</div>
          <div style="color:#64748b;font-size:12px;margin-top:4px;">${v.channel}</div>
        </div>
      </div>`
    )
    .join("");
}

document.getElementById("searchBtn")?.addEventListener("click", () => {
  const q = document.getElementById("searchInput")?.value.trim() || "study";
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
  const res = await fetch("/api/me", { credentials: "include" });
  if (res.ok) {
    const data = await res.json();
    showApp(data.email);
  } else {
    showAuth("");
  }
})();
