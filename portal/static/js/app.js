(function () {
  "use strict";

  const qs  = (sel, ctx = document) => ctx.querySelector(sel);
  const qsa = (sel, ctx = document) => [...ctx.querySelectorAll(sel)];

  function toast(msg, kind = "info") {
    const el = document.createElement("div");
    el.className = "toast " + kind;
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 3200);
  }

  function esc(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

  function fmtBytes(b) {
    if (!b || isNaN(b)) return "0 B";
    const k = 1024;
    const u = b < k ? 0 : b < k * k ? 1 : 2;
    return (b / Math.pow(k, u)).toFixed(u === 0 ? 0 : 1) + " " + ["B","KB","MB"][u];
  }

  function secToTime(s) {
    if (!s || isNaN(s)) return "0:00";
    s = Math.floor(s);
    const m = Math.floor(s / 60), ss = s % 60;
    const h = Math.floor(m / 60), mm = m % 60;
    return h ? h + ":" + String(mm).padStart(2, "0") + ":" + String(ss).padStart(2, "0") : mm + ":" + String(ss).padStart(2, "0");
  }

  function timeAgo(iso) {
    const s = Math.max(0, Math.floor((Date.now() - new Date(iso)) / 1000));
    if (s < 60) return s + "s ago";
    const m = Math.floor(s / 60);
    if (m < 60) return m + "m ago";
    const h = Math.floor(m / 60);
    if (h < 24) return h + "h ago";
    return Math.floor(h / 24) + "d ago";
  }

  // ── state ──────────────────────────────────────────
  const state = {
    user: null,
    files: [],
    history: [],
    page: "login",
    subtype: "all",
    viewMode: "grid",
    currentFileId: null,
  };

  // ── api helpers ────────────────────────────────────
  async function api(path, body = null) {
    const opts = body ? { method: "POST", body: JSON.stringify(body) } : {};
    const r = await fetch("/api" + path, {
      credentials: "include",
      ...opts,
      headers: { "Content-Type": "application/json" },
    });
    if (r.status === 401) { doLogout(); throw new Error("Not authenticated"); }
    if (r.status === 204) return null;
    return r.json();
  }

  async function apiUpload(fd) {
    const r = await fetch("/api/files/upload", { method: "POST", credentials: "include", body: fd });
    if (r.status === 401) { doLogout(); throw new Error("Not authenticated"); }
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(j.detail || j.message || "Upload failed");
    }
    return r.json();
  }

  async function apiDelete(url) {
    const r = await fetch(url, { method: "DELETE", credentials: "include" });
    if (r.status === 401) { doLogout(); throw new Error("Not authenticated"); }
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(j.detail || j.message || "Delete failed");
    }
    return r.json();
  }

  // ── auth ───────────────────────────────────────────
  async function reloadUser() {
    try {
      const r = await api("/auth/me");
      if (r && r.user) { state.user = r.user; return true; }
    } catch {}
    state.user = null;
    return false;
  }

  async function doSignup(email, password, name) {
    await api("/auth/signup", { email, password, name });
    return reloadUser();
  }

  async function doLogin(email, password) {
    await api("/auth/login", { email, password });
    return reloadUser();
  }

  function doLogout() {
    fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
    state.user = null;
    state.files = [];
    state.history = [];
    go("login");
  }

  // ── navigation ────────────────────────────────────
  function go(page, opts = {}) {
    state.page = page;
    if (opts.fileId) state.currentFileId = opts.fileId;
    render();
    window.scrollTo(0, 0);
  }

  // ── data loaders ───────────────────────────────────
  async function loadFiles() {
    const r = await api("/files?ftype=" + state.subtype);
    state.files = r && r.files ? r.files : [];
  }

  async function loadHistory() {
    const r = await api("/history?ftype=" + state.subtype);
    state.history = r && r.history ? r.history : [];
  }

  // ── filterers ──────────────────────────────────────
  function thumbHtml(row) {
    const m = row.mime_type || "";
    if (m.startsWith("video") && row.thumbnail_path) {
      return '<img src="' + row.thumbnail_path + '" alt="" loading="lazy">';
    }
    const icon = m.startsWith("video") ? "🎬" : m === "application/pdf" ? "📕" : m.startsWith("text/") ? "📝" : "📎";
    return '<span style="font-size:2em;opacity:.7">' + icon + "</span>";
  }

  function filterList(list) {
    let items = [...list];
    if (state.subtype === "video") items = items.filter(f => (f.mime_type || "").startsWith("video"));
    else if (state.subtype === "document") items = items.filter(f => !(f.mime_type || "").startsWith("video"));
    const q = (qs("#searchBox")?.value || qs("#histSearch")?.value || "").trim().toLowerCase();
    if (q) items = items.filter(f => (f.original_name || "").toLowerCase().includes(q));
    return items;
  }

  function fileCard(f, idKey, actions) {
    const isVid = (f.mime_type || "").startsWith("video");
    const dur = isVid && f.duration_sec ? secToTime(f.duration_sec) : "";
    return '<div class="file-card" data-act="open" data-id="' + f.id + '">' +
      '<div class="thumb">' + thumbHtml(f) +
        '<div class="play-overlay"><button class="play-btn-lg">▶</button></div>' +
        (dur ? '<span class="duration">' + dur + "</span>" : "") + "</div>" +
      '<div class="card-body">' +
        '<div class="card-title" title="' + esc(f.original_name) + '">' + esc(f.original_name) + "</div>" +
        '<div class="card-meta">' + fmtBytes(f.size_bytes) + " · " + timeAgo(f.uploaded_at) + "</div>" +
        actions + "</div></div>";
  }

  // ── renderers ──────────────────────────────────────
  function render() {
    document.getElementById("app").innerHTML = renderPage();
    wireEvents();
  }

  function renderPage() {
    if (!state.user) return renderAuth();
    switch (state.page) {
      case "player": return renderPlayer();
      case "doc": return renderDoc();
      case "history": return renderHistoryShell();
      default: return renderDashboard();
    }
  }

  function nav() {
    const p = state.page;
    const showNav = ["dashboard", "history"].includes(p);
    return showNav ? '<nav>' +
      '<div class="logo"><span>▶</span> FCC Portal</div>' +
      '<ul class="nav-links">' +
        '<li><a data-act="go" data-page="dashboard" class="' + (p === "dashboard" ? "active" : "") + '">Dashboard</a></li>' +
        '<li><a data-act="go" data-page="history" class="' + (p === "history" ? "active" : "") + '">History</a></li>' +
        '<li class="user-chip"><span class="avatar">' + (state.user.name || state.user.email || "?")[0].toUpperCase() + '</span><span>' + esc(state.user.name || state.user.email) + "</span></li>" +
        '<li><button data-act="logout">Log out</button></li>' +
      "</ul></nav>" : "";
  }

  function renderAuth() {
    const p = state.page || "login";
    return '<div class="auth-box"><h1>' + (p === "login" ? "Sign In" : "Create Account") + '</h1>' +
      '<p class="sub">' + (p === "login" ? "Welcome back!" : "Get started — it's free.") + "</p>" +
      (p === "login" ? loginForm() : signupForm()) +
      '<div class="link-text" style="margin-top:14px">' +
        (p === "login" ? 'No account? <a data-act="go" data-page="signup">Sign up</a>' : 'Have an account? <a data-act="go" data-page="login">Sign in</a>') +
      "</div>" +
      (p === "login" ? '<div class="link-text"><a data-act="go" data-page="forgot">Forgot password?</a></div>' : "") +
    "</div>";
  }

  function loginForm() {
    return '<form id="loginForm"><div class="form-group"><label>Email</label><input type="email" id="loginEmail" required></div>' +
      '<div class="form-group"><label>Password</label><input type="password" id="loginPassword" required></div>' +
      '<button class="btn btn-primary" type="submit">Sign In</button></form>';
  }

  function signupForm() {
    return '<form id="signupForm"><div class="form-group"><label>Email</label><input type="email" id="signupEmail" required></div>' +
      '<div class="form-group"><label>Name (optional)</label><input type="text" id="signupName"></div>' +
      '<div class="form-group"><label>Password</label><input type="password" id="signupPassword" required></div>' +
      '<button class="btn btn-primary" type="submit">Create Account</button></form>';
  }

  function renderDashboard() {
    return nav() + '<div class="container"><div class="page-title">📁 My Files</div>' +
      uploadZone() + toolbar(["all","video","document"], false) + fileHost(state.files) + "</div>";
  }

  function renderHistoryShell() {
    return nav() + '<div class="container"><div class="page-title">🕐 Watch History</div>' + toolbar(["all","video","document"], true) + fileHost(state.history) + "</div>";
  }

  function uploadZone() {
    return '<div class="upload-zone" id="uploadZone">' +
      '<div class="icon">⬆️</div>' +
      '<p><strong>Drag &amp; drop files here</strong> or click to browse</p>' +
      '<p class="sub">Videos (MP4, WebM, MOV — 500 MB) · Documents (PDF, DOC, TXT — 10 MB)</p>' +
      '<input type="file" id="fileInput" hidden accept=".mp4,.webm,.mov,.avi,.pdf,.doc,.docx,.txt,.md" multiple>' +
    "</div><div id=\"uploadsQueue\" style=\"margin-top:8px\"></div>";
  }

  function toolbar(vals, isHistory) {
    return '<div class="toolbar">' +
      '<input class="search-input" id="' + (isHistory ? "histSearch" : "searchBox") + '" placeholder="🔍 Search...">' +
      '<div class="tab-pills">' + vals.map(v =>
        '<button data-act="filter" data-val="' + v + '" class="' + (state.subtype === v ? "active" : "") + '">' +
          (v === "all" ? "All" : v === "video" ? "🎬 Videos" : "📄 Docs") +
        "</button>"
      ).join("") + "</div>" +
      '<button class="view-toggle" data-act="toggle-view">' + (state.viewMode === "grid" ? "☰ List" : "⊞ Grid") + "</button>" +
    "</div>";
  }

  function fileHost(list) {
    const items = filterList(list);
    const noDataMsg = state.page === "history" ? "No history yet. Start watching! 🎥" : "No files yet. Upload your first file! 🚀";
    if (!items.length) return '<div class="empty">' + noDataMsg + "</div>";
    return state.viewMode === "grid" ? fileGrid(items) : fileRows(items);
  }

  function fileGrid(items) {
    return '<div class="file-grid">' + items.map(f => {
      const actions = '<div class="card-actions">' +
        '<button class="btn-sm" data-act="open" data-id="' + f.id + '">▶ Open</button>' +
        '<button class="btn-sm danger" data-act="del-file" data-id="' + f.id + '">🗑 Delete</button></div>';
      return fileCard(f, "id", actions);
    }).join("") + "</div>";
  }

  function fileRows(items) {
    return '<div class="file-list">' + items.map(f => {
      const dur = (f.mime_type || "").startsWith("video") && f.duration_sec ? secToTime(f.duration_sec) : "";
      return '<div class="file-row" data-act="open" data-id="' + f.id + '">' +
        '<div class="thumb-sm">' + thumbHtml(f) + "</div>" +
        '<div class="meta"><div class="title">' + esc(f.original_name) + '</div>' +
        '<div class="info">' + fmtBytes(f.size_bytes) + " · " + (f.mime_type || "file") + " · " + timeAgo(f.uploaded_at) + "</div></div>" +
        '<div class="row-actions">' +
          '<button class="btn-sm" data-act="open" data-id="' + f.id + '">▶ Open</button>' +
          '<button class="btn-sm danger" data-act="del-file" data-id="' + f.id + '">🗑</button>' +
        "</div></div>";
    }).join("") + "</div>";
  }

  function renderPlayer() {
    const f = state.files.find(x => x.id === state.currentFileId)
           || state.history.find(x => x.file_id === state.currentFileId);
    if (!f) return nav() + '<div class="container"><p>File not found.</p></div>';
    recordView(f.file_id || f.id);
    const src = (f.storage_path || "").startsWith("http") ? f.storage_path
      : "/uploads/" + (f.filename || f.storage_path.split("/").pop());
    return nav() + '<div class="player-shell">' +
      '<a class="back-link" data-act="go" data-page="dashboard">← Back to files</a>' +
      '<div class="player-container" id="playerContainer">' +
        '<video class="video-el" id="mainVideo" src="' + src + '" preload="metadata" playsinline></video>' +
        '<div id="clickOverlay" data-act="play" style="position:absolute;inset:0;cursor:pointer;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35);z-index:3">' +
          '<div style="width:68px;height:68px;background:rgba(220,20,20,.88);border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:1.8em;color:#fff;box-shadow:0 3px 16px rgba(220,20,60,.5)">▶</div>' +
        "</div>" +
        '<div class="controls" style="position:absolute;bottom:0;left:0;right:0;z-index:4">' +
          '<div class="seek-wrap" id="seekWrap"><div class="seek-fill" id="seekFill" style="width:0%"></div><div class="tag-buffer" id="bufFill" style="width:0%"></div></div>' +
          '<div class="ctrl-buttons">' +
            '<div class="ctrl-grp">' +
              '<button class="ctrl-btn ctrl-lg" data-act="toggle-play" id="playBtn">▶</button>' +
              '<button class="ctrl-btn" data-act="skip" data-d="-10">⏪10</button>' +
              '<span id="timeLabel" style="min-width:90px">0:00 / 0:00</span>' +
            "</div>" +
            '<div class="ctrl-grp">' +
              '<select class="ctrl-select" id="speedSel">' + [0.5, 0.75, 1, 1.25, 1.5, 2].map(v => '<option value="' + v + '" ' + (v === 1 ? "selected" : "") + ">" + v + "x</option>").join("") + "</select>" +
              '<button class="ctrl-btn" data-act="mute" id="muteBtn">🔊</button>' +
              '<input type="range" id="volSlider" min="0" max="1" step="0.05" value="1" style="width:70px">' +
              '<button class="ctrl-btn" data-act="fs" id="fsBtn">⛶</button>' +
            "</div></div></div></div>" +
      '<div style="max-width:900px;margin-top:16px"><h2>' + esc(f.original_name) + '</h2>' +
      '<p style="color:var(--text-muted)">' + fmtBytes(f.size_bytes) + " · " + (f.mime_type || "video") + " · " + timeAgo(f.uploaded_at) + "</p></div>" +
    "</div>";
  }

  function renderDoc() {
    const f = state.files.find(x => x.id === state.currentFileId)
           || state.history.find(x => x.file_id === state.currentFileId);
    if (!f) return nav() + '<div class="container"><p>File not found.</p></div>';
    const url = f.storage_path.startsWith("http") ? f.storage_path : "/uploads/" + (f.filename || f.storage_path.split("/").pop());
    return nav() + '<div class="container"><a class="back-link" data-act="go" data-page="dashboard">← Back to files</a>' +
      '<div class="doc-viewer"><h2>' + esc(f.original_name) + '</h2>' +
      '<p class="sub">' + fmtBytes(f.size_bytes) + " · " + (f.mime_type || "document") + " · " + timeAgo(f.uploaded_at) + "</p>" +
      '<iframe src="' + url + '" style="width:100%;height:70vh;border:1px solid var(--border);border-radius:4px;background:#fff">' +
      "</iframe></div></div>";
  }

  // ── events ─────────────────────────────────────────
  function wireEvents() {
    // click delegate
    document.getElementById("app").addEventListener("click", async (ev) => {
      const el = ev.target.closest("[data-act]");
      if (!el) return;
      const act = el.dataset.act;
      const v = document.getElementById("mainVideo");

      switch (act) {
        case "play": case "toggle-play":
          if (!v) return;
          if (v.paused) {
            v.play().catch(() => {});
            const ov = document.getElementById("clickOverlay");
            if (ov) ov.style.display = "none";
            document.getElementById("playBtn").textContent = "⏸";
          } else {
            v.pause();
            document.getElementById("playBtn").textContent = "▶";
            const ov = document.getElementById("clickOverlay");
            if (ov) ov.style.display = "flex";
          }
          break;
        case "skip":
          if (v) v.currentTime = Math.max(0, Math.min(v.duration || 0, v.currentTime + parseInt(el.dataset.d)));
          break;
        case "mute":
          if (!v) return;
          v.muted = !v.muted;
          document.getElementById("muteBtn").textContent = v.muted ? "🔇" : "🔊";
          break;
        case "volume":
          if (v) v.volume = parseFloat(el.value);
          break;
        case "speed":
          if (v) v.playbackRate = parseFloat(el.value);
          break;
        case "fs":
          document.getElementById("playerContainer")?.requestFullscreen?.()?.catch(() => {});
          break;
        case "go":
          go(el.dataset.page);
          break;
        case "logout":
          doLogout();
          break;
        case "filter":
          state.subtype = el.dataset.val;
          render();
          break;
        case "hist-filter":
          state.subtype = el.dataset.val;
          state.page = "history";
          render();
          break;
        case "toggle-view": // place this BEFORE the ”open"/"del-file" cases
          state.viewMode = state.viewMode === "grid" ? "list" : "grid";
          render();
          break;
        case "open": {
          const id = el.dataset.id;
          const entry = state.files.find(x => x.id === id) || state.history.find(x => x.file_id === id);
          if (!entry) break;
          state.currentFileId = entry.file_id || entry.id;
          const isVid = (entry.mime_type || "").startsWith("video") ||
            ["mp4","webm","mov","avi"].includes((entry.original_name || "").split(".").pop()?.toLowerCase());
          go(isVid ? "player" : "doc", { fileId: state.currentFileId });
          break;
        }
        case "del-file": {
          const fid = el.dataset.id;
          if (!confirm("Delete this file?")) return;
          try {
            await apiDelete("/files/" + fid);
            state.files = state.files.filter(x => x.id !== fid);
            render();
            toast("File deleted", "success");
          } catch (e) { toast(e.message, "error"); }
          break;
        }
        case "remove-hist":
          deleteHistoryEntry(el.dataset.id);
          break;
      }
    });

    // forms
    const lf = document.getElementById("loginForm");
    if (lf) lf.onsubmit = async (ev) => {
      ev.preventDefault();
      try { await doLogin(lf.loginEmail.value, lf.loginPassword.value); }
      catch (e) { toast(e.message, "error"); }
    };

    const sf = document.getElementById("signupForm");
    if (sf) sf.onsubmit = async (ev) => {
      ev.preventDefault();
      try { await doSignup(sf.signupEmail.value, sf.signupPassword.value, sf.signupName.value); }
      catch (e) { toast(e.message, "error"); }
    };

    const zone = document.getElementById("uploadZone");
    const inp = document.getElementById("fileInput");
    if (zone && inp) {
      zone.addEventListener("click", () => inp.click());
      zone.addEventListener("dragover", (ev) => { ev.preventDefault(); zone.classList.add("drag-over"); });
      zone.addEventListener("dragleave", (ev) => { zone.classList.remove("drag-over"); });
      zone.addEventListener("drop", (ev) => { ev.preventDefault(); zone.classList.remove("drag-over"); inp.files = ev.dataTransfer.files; handleUpload(inp.files); });
      inp.addEventListener("change", () => { handleUpload(inp.files); });
    }

    const sb = document.getElementById("searchBox");
    if (sb) sb.addEventListener("input", () => { const h = document.getElementById("fileHost"); if (h) h.innerHTML = fileHost(state.files); });
    const hs = document.getElementById("histSearch");
    if (hs) hs.addEventListener("input", () => render());

    const sp = document.getElementById("speedSel");
    if (sp) sp.addEventListener("change", (ev) => { if (v) v.playbackRate = parseFloat(ev.target.value); });
    const vs = document.getElementById("volSlider");
    if (vs) vs.addEventListener("input", (ev) => { if (v) v.volume = parseFloat(ev.target.value); });
    const seek = document.getElementById("seekWrap");
    if (seek) seek.addEventListener("click", (ev) => {
      if (!v || !v.duration) return;
      const rect = seek.getBoundingClientRect();
      v.currentTime = ((ev.clientX - rect.left) / rect.width) * v.duration;
    });

    const vid = document.getElementById("mainVideo");
    if (vid) {
      vid.addEventListener("timeupdate", () => {
        if (!vid.duration) return;
        document.getElementById("seekFill").style.width = (vid.currentTime / vid.duration * 100) + "%";
        document.getElementById("timeLabel").textContent = secToTime(vid.currentTime) + " / " + secToTime(vid.duration);
      });
      vid.addEventListener("progress", () => {
        try { const end = vid.buffered.end(vid.buffered.length - 1); document.getElementById("bufFill").style.width = ((end / vid.duration) * 100) + "%"; } catch {}
      });
      vid.addEventListener("ended", () => {
        const ov = document.getElementById("clickOverlay");
        if (ov) ov.style.display = "flex";
        document.getElementById("playBtn").textContent = "▶";
      });
    }

    // keyboard shortcuts
    document.addEventListener("keydown", (ev) => {
      const tag = document.activeElement?.tagName;
      if (["INPUT","TEXTAREA","SELECT"].includes(tag)) return;
      const v = document.getElementById("mainVideo");
      if (!v) return;
      switch (ev.key) {
        case " ": case "k":
          ev.preventDefault();
          if (v.paused) v.play().catch(() => {}); else v.pause();
          break;
        case "f":
          document.getElementById("playerContainer")?.requestFullscreen?.()?.catch(() => {});
          break;
        case "m":
          v.muted = !v.muted;
          document.getElementById("muteBtn").textContent = v.muted ? "🔇" : "🔊";
          break;
        case "ArrowRight": v.currentTime = Math.min(v.duration || 0, v.currentTime + 5); break;
        case "ArrowLeft":  v.currentTime = Math.max(0, v.currentTime - 5); break;
      }
    });
  }

  async function handleUpload(fileList) {
    const queue = document.getElementById("uploadsQueue");
    for (const file of [...fileList]) {
      const pid = "p" + Date.now() + Math.random().toString(36).slice(2, 7);
      const row = document.createElement("div");
      row.style.cssText = "background:var(--bg-card);padding:10px 14px;border-radius:6px;border:1px solid var(--border);margin-top:6px";
      row.innerHTML = '<div style="display:flex;justify-content:space-between;gap:8px">' +
        '<span style="font-size:.9em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(file.name) + '">' + esc(file.name) + "</span>" +
        '<span class="pstat" style="color:var(--text-muted);font-size:.8em"></span></div>' +
        '<div class="progress-bar"><div class="fill" style="width:0%"></div></div>';
      queue.appendChild(row);

      try {
        const fd = new FormData();
        fd.append("file", file);
        const xhr = new XMLHttpRequest();
        xhr.open("POST", "/api/files/upload");
        xhr.withCredentials = true;
        xhr.upload.onprogress = (evt) => {
          if (evt.lengthComputable) {
            const pct = ((evt.loaded / evt.total) * 100).toFixed(1) + "%";
            row.querySelector(".fill").style.width = pct;
            row.querySelector(".pstat").textContent = pct;
          }
        };
        await new Promise((resolve, reject) => {
          xhr.onload = () => resolve(JSON.parse(xhr.responseText));
          xhr.onerror = () => reject(new Error("Upload failed"));
          xhr.send(fd);
        });
        row.querySelector(".pstat").textContent = "✓ Done";
        row.querySelector(".fill").style.background = "#4caf50";
      } catch (e) {
        row.querySelector(".pstat").textContent = "✗ Failed";
        row.querySelector(".fill").style.background = "#f44";
        toast("Upload failed: " + file.name, "error");
      }
      await loadFiles();
      const h = document.getElementById("fileHost");
      if (h) h.innerHTML = fileHost(state.files);
    }
  }

  async function recordView(fileId) {
    try { await api("/history/" + fileId + "/view", {}); } catch {}
  }

  function deleteHistoryEntry(fileId) {
    apiDelete("/history/" + fileId).then(() => {
      state.history = state.history.filter(h => h.file_id !== fileId);
      render();
      toast("Removed from history", "success");
    }).catch((e) => toast(e.message, "error"));
  }

  function doLogout() {
    fetch("/api/auth/logout", { method: "POST", credentials: "include" }).catch(() => {});
    state.user = null;
    state.files = [];
    state.history = [];
    go("login");
  }

  // ── boot ───────────────────────────────────────────
  async function boot() {
    const hash = location.hash.replace("#", "");
    if (["signup","forgot"].includes(hash)) state.page = hash;
    await checkAuth();
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible" && !state.user) checkAuth();
    });
  }

  async function checkAuth() {
    try {
      const r = await api("/auth/me");
      if (r && r.user) {
        state.user = r.user;
        await loadFiles();
        await loadHistory();
        go("dashboard");
        toast("Welcome, " + (state.user.name || state.user.email), "success");
        return;
      }
    } catch {}
    state.user = null;
    go("login");
  }

  boot();
})();
