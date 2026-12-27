const API_BASE = ""; // Live backend URL if hosted (e.g. "https://studytube-api.onrender.com")

const defaultVideos = [
  { id: "HXV3zeQKqGY", title: "SQL Full Course", channel: "StudyHub" },
  { id: "_uQrJ0TkZlc", title: "Python One Shot", channel: "Code Academy" },
  { id: "M0mx8S05v60", title: "Digital Logic Design", channel: "CS Lectures" }
];

const defaultShorts = [
  { id: "mNBmG24djoY", title: "Focus Short 1" },
  { id: "IlU-zDU6aQ0", title: "Focus Short 2" },
  { id: "ukLnPbIffxE", title: "Active Recall Short" },
  { id: "rfscVS0vtbw", title: "Coding Tip Short" }
];

let videos = JSON.parse(localStorage.getItem("st_videos") || "null") || defaultVideos;
let shorts = JSON.parse(localStorage.getItem("st_shorts") || "null") || defaultShorts;
let subs = JSON.parse(localStorage.getItem("st_subs") || "[]");
let downloads = JSON.parse(localStorage.getItem("st_downloads") || "[]");

let activeVideo = null;
let shortIdx = 0;
let remainingSec = 300;
let timerId = null;
let isPaused = false;
let currentView = "home";
let camStream = null;

const videoGrid = document.getElementById("videoGrid");
const shortsFrame = document.getElementById("shortsFrame");
const lockScreen = document.getElementById("lockScreen");
const timerBadge = document.getElementById("timerBadge");

function renderHome(list = videos) {
  videoGrid.innerHTML = "";
  list.forEach((v) => {
    const el = document.createElement("div");
    el.className = "card";
    el.innerHTML = `
      <img class="thumb" src="https://i.ytimg.com/vi/${v.id}/hqdefault.jpg" alt="${v.title}" />
      <div class="card-body"><h4>${v.title}</h4><p>${v.channel}</p></div>
    `;
    el.onclick = () => openWatch(v);
    videoGrid.appendChild(el);
  });
}

function renderSubs() {
  const box = document.getElementById("subList");
  box.innerHTML = subs.length
    ? subs.map((c) => `<div class="list-item"><span>${c}</span><span>Subscribed</span></div>`).join("")
    : `<div class="list-item"><span>अभी कोई Subscription नहीं है।</span></div>`;
}

function renderLibrary() {
  const box = document.getElementById("libraryList");
  box.innerHTML = downloads.length
    ? downloads.map((d) => `<div class="list-item"><span>${d.title}</span><a class="btn-light" href="https://www.youtube.com/watch?v=${d.id}" target="_blank" rel="noopener">Open</a></div>`).join("")
    : `<div class="list-item"><span>Library खाली है। वीडियो खोलकर Download दबाएँ।</span></div>`;
}

function openWatch(v) {
  activeVideo = v;
  document.getElementById("watchTitle").textContent = v.title;
  document.getElementById("watchFrame").src = `https://www.youtube-nocookie.com/embed/${v.id}?autoplay=1`;
  document.getElementById("watchModal").classList.add("show");
}

function switchView(view) {
  currentView = view;
  document.querySelectorAll(".view").forEach((s) => s.classList.remove("active"));
  document.getElementById(`view-${view}`).classList.add("active");
  document.querySelectorAll(".side-btn").forEach((b) => b.classList.toggle("active", b.dataset.view === view));

  if (view === "shorts") {
    if (!shorts.length) shorts = defaultShorts;
    loadShort();
    if (!isPaused) startTimer();
  } else {
    stopTimer();
    shortsFrame.src = "";
  }
  if (view === "subscriptions") renderSubs();
  if (view === "library") renderLibrary();
}

function loadShort() {
  if (remainingSec <= 0) return lockShorts();
  lockScreen.classList.remove("show");
  const s = shorts[shortIdx % shorts.length];
  document.getElementById("shortsTitle").textContent = s.title;
  shortsFrame.src = `https://www.youtube-nocookie.com/embed/${s.id}?autoplay=1&mute=1&loop=1&playlist=${s.id}`;
}

function updateTimerText() {
  const h = String(Math.floor(remainingSec / 3600)).padStart(2, "0");
  const m = String(Math.floor((remainingSec % 3600) / 60)).padStart(2, "0");
  const s = String(remainingSec % 60).padStart(2, "0");
  timerBadge.textContent = `Shorts: ${h}:${m}:${s}`;
  timerBadge.classList.toggle("warn", remainingSec > 0 && remainingSec <= 30);
}

function startTimer() {
  stopTimer();
  isPaused = false;
  document.getElementById("pauseTimerBtn").textContent = "Pause";
  if (remainingSec <= 0) return lockShorts();
  timerId = setInterval(() => {
    remainingSec -= 1;
    updateTimerText();
    if (remainingSec <= 0) {
      stopTimer();
      lockShorts();
    }
  }, 1000);
}

function stopTimer() {
  if (timerId) clearInterval(timerId);
  timerId = null;
}

function lockShorts() {
  shortsFrame.src = "";
  lockScreen.classList.add("show");
}

async function fetchSearch(endpoint, q) {
  const res = await fetch(`${API_BASE}${endpoint}?q=${encodeURIComponent(q)}`);
  if (!res.ok) throw new Error("server");
  const data = await res.json();
  return Array.isArray(data.items) ? data.items : [];
}

async function doMainSearch() {
  const q = document.getElementById("searchInput").value.trim();
  if (currentView === "shorts") {
    document.getElementById("shortSearchInput").value = q;
    return doShortsSearch();
  }
  switchView("home");
  if (!q) return renderHome(videos);

  try {
    const items = await fetchSearch("/api/search", q);
    if (items.length) return renderHome(items);
  } catch (_) {}
  renderHome(videos.filter((v) => v.title.toLowerCase().includes(q.toLowerCase())));
}

async function doShortsSearch() {
  const q = document.getElementById("shortSearchInput").value.trim() || "study shorts";
  switchView("shorts");
  try {
    const items = await fetchSearch("/api/shorts", q);
    if (items.length) {
      shorts = items;
      shortIdx = 0;
      loadShort();
      return;
    }
  } catch (_) {}
  loadShort();
}

document.querySelectorAll(".side-btn").forEach((b) => b.addEventListener("click", () => switchView(b.dataset.view)));
document.getElementById("searchBtn").addEventListener("click", doMainSearch);
document.getElementById("searchInput").addEventListener("keydown", (e) => e.key === "Enter" && doMainSearch());
document.getElementById("shortSearchBtn").addEventListener("click", doShortsSearch);
document.getElementById("shortSearchInput").addEventListener("keydown", (e) => e.key === "Enter" && doShortsSearch());

document.getElementById("setTimerBtn").addEventListener("click", () => {
  const h = Math.max(0, parseInt(document.getElementById("timerHr").value, 10) || 0);
  const m = Math.max(0, parseInt(document.getElementById("timerMin").value, 10) || 0);
  const s = Math.min(59, Math.max(0, parseInt(document.getElementById("timerSec").value, 10) || 0));
  remainingSec = h * 3600 + m * 60 + s;
  updateTimerText();
  lockScreen.classList.remove("show");
  if (currentView === "shorts") {
    loadShort();
    startTimer();
  }
});

document.getElementById("pauseTimerBtn").addEventListener("click", () => {
  if (!isPaused) {
    stopTimer();
    isPaused = true;
    document.getElementById("pauseTimerBtn").textContent = "Resume";
  } else {
    startTimer();
  }
});

document.getElementById("resetTimerBtn").addEventListener("click", () => document.getElementById("setTimerBtn").click());
document.getElementById("goHomeBtn").addEventListener("click", () => switchView("home"));
document.getElementById("prevShort").addEventListener("click", () => { shortIdx = (shortIdx - 1 + shorts.length) % shorts.length; loadShort(); });
document.getElementById("nextShort").addEventListener("click", () => { shortIdx = (shortIdx + 1) % shorts.length; loadShort(); });

document.getElementById("closeWatch").addEventListener("click", () => {
  document.getElementById("watchModal").classList.remove("show");
  document.getElementById("watchFrame").src = "";
});

document.getElementById("subChannelBtn").addEventListener("click", () => {
  if (activeVideo && !subs.includes(activeVideo.channel)) {
    subs.push(activeVideo.channel);
    localStorage.setItem("st_subs", JSON.stringify(subs));
  }
});

document.getElementById("downloadBtn").addEventListener("click", () => {
  if (!activeVideo) return;
  downloads.unshift(activeVideo);
  localStorage.setItem("st_downloads", JSON.stringify(downloads));
  window.open(`https://www.youtube.com/watch?v=${activeVideo.id}`, "_blank", "noopener");
});

document.getElementById("openUploadBtn").addEventListener("click", () => document.getElementById("uploadModal").classList.add("show"));
document.getElementById("closeUpload").addEventListener("click", () => document.getElementById("uploadModal").classList.remove("show"));

document.getElementById("uploadForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const title = document.getElementById("upTitle").value.trim();
  const channel = document.getElementById("upChannel").value.trim();
  const type = document.getElementById("upType").value;
  const item = { id: "HXV3zeQKqGY", title, channel };
  if (type === "short") {
    shorts.unshift(item);
    localStorage.setItem("st_shorts", JSON.stringify(shorts));
  } else {
    videos.unshift(item);
    localStorage.setItem("st_videos", JSON.stringify(videos));
    renderHome(videos);
  }
  e.target.reset();
  document.getElementById("uploadModal").classList.remove("show");
});

document.getElementById("openLiveBtn").addEventListener("click", () => document.getElementById("liveModal").classList.add("show"));
document.getElementById("closeLive").addEventListener("click", () => {
  document.getElementById("liveModal").classList.remove("show");
  if (camStream) camStream.getTracks().forEach((t) => t.stop());
});

document.getElementById("startCamBtn").addEventListener("click", async () => {
  camStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
  document.getElementById("livePreview").srcObject = camStream;
});

document.getElementById("stopCamBtn").addEventListener("click", () => {
  if (camStream) camStream.getTracks().forEach((t) => t.stop());
});

// PWA INSTALL LOGIC (Android + iPhone)
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}

let deferredPrompt = null;
const banner = document.getElementById("installBanner");
const bannerInstallBtn = document.getElementById("bannerInstallBtn");
const dismissBannerBtn = document.getElementById("dismissBannerBtn");
const installMsg = document.getElementById("installMsg");
const navInstallBtn = document.getElementById("navInstallBtn");

const isStandalone =
  window.matchMedia("(display-mode: standalone)").matches ||
  window.navigator.standalone === true;
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);

if (!isStandalone && isIOS && banner) {
  installMsg.textContent = "iPhone में: Share (↑) → Add to Home Screen दबाएँ";
  bannerInstallBtn.style.display = "none";
  banner.style.display = "flex";
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredPrompt = e;
  if (!isStandalone && banner) {
    installMsg.textContent = "StudyTube अपने फ़ोन में इंस्टॉल करें";
    bannerInstallBtn.style.display = "inline-block";
    banner.style.display = "flex";
  }
  if (navInstallBtn) navInstallBtn.style.display = "inline-block";
});

async function triggerInstall() {
  if (!deferredPrompt) return;
  deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  if (banner) banner.style.display = "none";
  if (navInstallBtn) navInstallBtn.style.display = "none";
}

bannerInstallBtn?.addEventListener("click", triggerInstall);
navInstallBtn?.addEventListener("click", triggerInstall);
dismissBannerBtn?.addEventListener("click", () => {
  if (banner) banner.style.display = "none";
});

window.addEventListener("appinstalled", () => {
  if (banner) banner.style.display = "none";
  if (navInstallBtn) navInstallBtn.style.display = "none";
});

renderHome(videos);
updateTimerText();