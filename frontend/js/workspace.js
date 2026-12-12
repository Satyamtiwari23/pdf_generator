(function () {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const state = { files: [], view: "dashboard", filter: "all", search: "", history: [], favorites: [] };
  const input = $("#workspaceFileInput"), drop = $("#workspaceDropzone"), selected = $("#selectedFilesPanel");
  const status = $("#workspaceStatus");
  const user = (() => { try { return JSON.parse(localStorage.getItem("user") || "{}") } catch { return {} } })();
  const userKey = String(user._id || user.id || user.email || "guest").toLowerCase().replace(/[^a-z0-9_-]/g, "_");
  const HISTORY_KEY = `pdfnest:activity:${userKey}`, FAV_KEY = `pdfnest:favorites:${userKey}`;
  const MAX_HISTORY = 50, RETENTION_DAYS = 30;

  function safe(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function setStatus(msg, error = false) { status.textContent = msg || ""; status.classList.toggle("is-error", error); }
  function readList(key) { try { return JSON.parse(localStorage.getItem(key) || "[]") } catch { return [] } }
  function persistHistory() { localStorage.setItem(HISTORY_KEY, JSON.stringify(state.history.slice(0, MAX_HISTORY))); }
  function loadHistory() { const cutoff = Date.now() - RETENTION_DAYS * 86400000; state.history = readList(HISTORY_KEY).filter(x => x.at >= cutoff).slice(0, MAX_HISTORY); persistHistory(); }
  function fmtDate(ts) { return new Date(ts).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); }
  function addActivity(tool, files) {
    const record = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, tool: tool.name, toolId: tool.id, files: files.map(f => ({ name: f.file.name, kind: f.info.label, size: f.file.size })), at: Date.now(), status: "Opened" };
    state.history.unshift(record); state.history = state.history.slice(0, MAX_HISTORY); persistHistory(); renderHistory();
  }
  function setView(view) {
    state.view = view;
    $$(".app-view").forEach(el => el.classList.toggle("active", el.dataset.viewPanel === view));
    $$(".sidebar-link[data-view]").forEach(el => el.classList.toggle("active", el.dataset.view === view));
    $$(".sidebar-rate").forEach(el => el.classList.toggle("active", view === "rate"));
    if (view === "rate") loadMyRating();
    $("#viewBreadcrumb").textContent = ({ dashboard: "Dashboard", "all-tools": "All Tools", recent: "Recent Files", favorites: "Favorites", settings: "Settings", help: "Help & Support", rate: "Rate PDFnest" })[view] || "Dashboard";
    if (view === "recent") renderHistory(); if (view === "favorites") renderFavorites(); if (view === "all-tools") renderAllTools();
    $("#appSidebar").classList.remove("mobile-open");
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function addToolCard(tool, container, showFavorite = true) {
    const card = document.createElement("div"); card.className = "tool-library-card";
    const isFav = state.favorites.includes(tool.id);
    card.innerHTML = `<a class="tool-card-main" href="${tool.id}"><span class="tool-card-icon">${tool.icon}</span><span class="tool-card-copy"><strong>${safe(tool.name)}</strong><small>${safe(tool.desc)}</small></span><span class="tool-card-arrow">↗</span></a>${showFavorite ? `<button class="favorite-toggle ${isFav ? "is-favorite" : ""}" type="button" aria-label="${isFav ? "Remove from" : "Add to"} favorites">${isFav ? "★" : "☆"}</button>` : ""}`;
    const fav = card.querySelector(".favorite-toggle");
    if (fav) fav.addEventListener("click", () => { state.favorites = state.favorites.includes(tool.id) ? state.favorites.filter(x => x !== tool.id) : [...state.favorites, tool.id]; localStorage.setItem(FAV_KEY, JSON.stringify(state.favorites)); renderAllTools(); renderFavorites(); renderPopular(); });
    const link = card.querySelector("a");
    link.addEventListener("click", () => addActivity(tool, []));
    container.appendChild(card);
  }
  function renderPopular() { const c = $("#popularTools"); c.innerHTML = ""; window.PDFnestToolRegistry.getPopular().forEach(t => addToolCard(t, c, false)); }
  function renderAllTools() {
    const c = $("#allToolsGrid"); c.innerHTML = "";
    window.PDFnestToolRegistry.getAll().filter(t => (state.filter === "all" || t.category === state.filter) && (!state.search || `${t.name} ${t.desc}`.toLowerCase().includes(state.search))).forEach(t => addToolCard(t, c));
    $("#catalogEmpty").hidden = !!c.children.length;
  }
  function renderFavorites() {
    const c = $("#favoritesGrid"); c.innerHTML = "";
    window.PDFnestToolRegistry.getAll().filter(t => state.favorites.includes(t.id)).forEach(t => addToolCard(t, c, false));
    $("#favoritesEmpty").hidden = !!c.children.length;
  }
  function renderHistory() {
    const html = state.history.map(item => `<div class="history-row"><div class="history-file-icon">◷</div><div class="history-row-main"><strong>${safe(item.tool)}</strong><small>${item.files.length ? item.files.map(f => safe(f.name)).join(", ") : "Tool opened directly"} · ${fmtDate(item.at)}</small></div><span class="history-status">${safe(item.status)}</span><a href="${item.toolId}" aria-label="Open tool">↗</a></div>`).join("");
    $("#fullHistoryList").innerHTML = html; $("#dashboardRecent").innerHTML = state.history.slice(0, 4).map(item => `<div class="mini-history-row"><span>◷</span><div><strong>${safe(item.tool)}</strong><small>${fmtDate(item.at)}</small></div></div>`).join("") || '<p class="muted-copy">Your activity will appear here.</p>';
    $("#historyCount").textContent = `${state.history.length} activities`; $("#historyEmpty").hidden = state.history.length > 0;
  }
  function addFiles(list) {
    const incoming = Array.from(list || []);
    if (!incoming.length) return;
    const keyOf = f => `${f.name}:${f.size}:${f.lastModified}`;
    const existing = new Set(state.files.map(x => keyOf(x.file)));
    let added = 0, dupes = 0;
    incoming.forEach(file => {
      const key = keyOf(file);
      if (existing.has(key)) { dupes++; return; }
      state.files.push({ file, info: { kind: "checking", label: "Checking…" } });
      existing.add(key);
      added++;
    });
    // Show every selected file straight away — never wait for the type check to finish.
    renderSelection();
    setStatus(added
      ? `${added} file${added > 1 ? "s" : ""} added${dupes ? ` · ${dupes} already in the list` : ""}.`
      : "Those files are already in the list.");
    // One unreadable file must never stop the others from showing up.
    Promise.all(state.files.map(async item => {
      if (item.info.kind !== "checking") return;
      try { item.info = await window.PDFnestFileDetector.detect(item.file); }
      catch (err) { console.warn("[PDFnest] Could not inspect", item.file.name, err); item.info = { kind: "unsupported", label: "Could not read file" }; }
    })).then(renderSelection, renderSelection);
  }
  function removeFile(index) { state.files.splice(index, 1); renderSelection(); }
  function renderSelection() {
    const uploadCard = document.querySelector(".multi-upload-card");

    if (!state.files.length) {
      selected.hidden = true;
      drop.hidden = false;
      uploadCard?.classList.remove("has-files");
      setStatus("");
      return;
    }

    selected.hidden = false;

    // Keep the dropzone visible after files are selected. It becomes a
    // compact "drop more files" area above the queue instead of disappearing.
    drop.hidden = false;
    uploadCard?.classList.add("has-files");
    $("#selectedFileCount").textContent = state.files.length;
    const total = state.files.reduce((n, x) => n + x.file.size, 0);
    const pdfs = state.files.filter(x => x.info.kind === "pdf").length, images = state.files.filter(x => x.info.kind === "image").length, docs = state.files.filter(x => x.info.kind === "document").length, unsupported = state.files.filter(x => window.PDFnestToolRegistry.itemKind(x) === "other").length;
    $("#fileSummaryLine").textContent = `${pdfs} PDF · ${images} images · ${docs} documents · ${unsupported} unsupported · ${window.PDFnestFileDetector.formatBytes(total)} total`;
    $("#selectedFilesList").innerHTML = "";
    state.files.forEach((item, i) => { const row = document.createElement("div"); row.className = "selected-file-row"; const icon = item.info.kind === "pdf" ? "📕" : item.info.kind === "image" ? "🖼️" : item.info.kind === "document" ? "📄" : "📦"; row.innerHTML = `<span class="selected-file-icon">${icon}</span><span class="selected-file-info"><strong>${safe(item.file.name)}</strong><small>${safe(item.info.label)} · ${window.PDFnestFileDetector.formatBytes(item.file.size)}</small></span><button type="button" class="remove-selected-file" aria-label="Remove ${safe(item.file.name)}">×</button>`; row.querySelector("button").addEventListener("click", () => removeFile(i)); $("#selectedFilesList").appendChild(row); });
    renderSuggestions();
    $("#unsupportedNote").hidden = !unsupported; $("#unsupportedNote").textContent = unsupported ? `${unsupported} file(s) are selected, but no PDFnest tool currently supports these formats. They won't be sent to a tool.` : "";
  }
  function renderSuggestions() {
    const tools = window.PDFnestToolRegistry.getRelevant(state.files), c = $("#suggestedTools"); c.innerHTML = "";
    $("#suggestedToolCount").textContent = `${tools.length} relevant ${tools.length === 1 ? "tool" : "tools"}`;
    if (!tools.length) { c.innerHTML = '<div class="no-suggestions">No matching multi-file action for this selection. Select one supported PDF/image or a supported combination.</div>'; return; }
    tools.forEach(tool => { const btn = document.createElement("button"); btn.className = "suggested-tool-card"; btn.type = "button"; btn.innerHTML = `<span class="suggested-tool-icon">${tool.icon}</span><span><strong>${safe(tool.name)}</strong><small>${safe(tool.desc)}</small></span><b>→</b>`; btn.addEventListener("click", () => launchTool(tool)); c.appendChild(btn); });
  }
  async function launchTool(tool) {
    // Exactly the files this tool accepts (kinds + counts are validated by the registry).
    const chosen = window.PDFnestToolRegistry.pick(tool, state.files);
    if (!chosen.length) return;
    addActivity(tool, chosen);
    try {
      setStatus(`Preparing ${tool.name}…`);
      // Every tool reads its hand-off through ToolBridge.consumeIncomingFiles(),
      // so single and multiple files travel the same way.
      await window.ToolBridge.sendFilesToTool(tool.id, chosen.map(x => ({
        blob: x.file,
        fileName: x.file.name,
        mimeType: x.file.type || x.info.mime || ""
      })));
    } catch (err) { setStatus(err.message || "Could not open tool.", true); }
  }

  // Sidebar navigation and account/profile affordances.
  $$("[data-view]").forEach(btn => btn.addEventListener("click", () => setView(btn.dataset.view)));
  $("#mobileMenuBtn").addEventListener("click", () => $("#appSidebar").classList.toggle("mobile-open"));
  $("#settingsClearHistory").addEventListener("click", clearHistory);
  $("#clearHistoryBtn").addEventListener("click", clearHistory);
  function clearHistory() { if (!confirm("Clear your recent activity history from this browser?")) return; state.history = []; persistHistory(); renderHistory(); }
  // Shared file picker for every "choose files" button.
  // kind: "all" (default) | "images" (opens the photo gallery with multi-select on phones) | "docs"
  const PICK_ACCEPT = {
    all: "application/pdf,image/*,text/plain,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.pdf,.png,.jpg,.jpeg,.webp,.gif,.bmp,.avif,.heic,.heif,.doc,.docx,.txt,.rtf,.odt",
    images: "image/*",
    docs: "application/pdf,text/plain,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,.pdf,.doc,.docx,.txt,.rtf,.odt"
  };
  function openWorkspacePicker(event, kind) {
    if (event) {
      event.preventDefault();
      event.stopPropagation();
    }

    const fileInput = document.getElementById("workspaceFileInput");

    if (!fileInput) {
      console.error("[PDFnest] #workspaceFileInput not found.");
      setStatus("File picker is unavailable. Please refresh the page.", true);
      return;
    }

    // Always allow several files in one go, and pick the right file filter.
    fileInput.multiple = true;
    fileInput.accept = PICK_ACCEPT[kind] || PICK_ACCEPT.all;

    // Reset so the same file can be selected again.
    fileInput.value = "";

    // Must happen directly inside the user's click event.
    fileInput.click();
  }

  // Reliable manual file picker handling using event delegation.
  document.addEventListener("click", function (event) {
    const pickerButton = event.target.closest?.(
      "#browseFilesBtn, #addMoreFilesBtn, #pickPhotosBtn, #pickDocsBtn"
    );

    if (!pickerButton) return;

    const kind = pickerButton.id === "pickPhotosBtn" ? "images"
      : pickerButton.id === "pickDocsBtn" ? "docs" : "all";
    openWorkspacePicker(event, kind);
  }, true);


  // Allow clicking the dropzone to open the picker.
  // Ignore clicks generated by the hidden file input itself.
  drop?.addEventListener("click", function (event) {
    if (event.target === input || event.target.closest("button")) {
      return;
    }

    openWorkspacePicker(event);
  });
  // Clear selected files.
  $("#clearFilesBtn")?.addEventListener("click", () => {
    state.files = [];
    renderSelection();
  });

  // Keyboard support.
  drop?.addEventListener("keydown", event => {
    if (event.key === "Enter" || event.key === " ") {
      openWorkspacePicker(event);
    }
  });

  // File selection.
  input?.addEventListener("change", () => {
    if (input.files && input.files.length > 0) {
      addFiles(input.files);
    }

    input.value = "";
  });

  // Listen on the persistent upload card, not the dropzone that disappears
  // after the first selection. This supports adding files by drag-and-drop
  // while the queue is visible.
  const uploadCard = document.querySelector(".multi-upload-card");
  if (uploadCard) {
    ["dragenter", "dragover"].forEach(type => {
      uploadCard.addEventListener(type, event => {
        event.preventDefault();
        event.stopPropagation();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "copy";
        uploadCard.classList.add("dragging");
      });
    });

    ["dragleave", "drop"].forEach(type => {
      uploadCard.addEventListener(type, event => {
        event.preventDefault();
        event.stopPropagation();
        if (type === "drop" && event.dataTransfer?.files?.length) {
          addFiles(event.dataTransfer.files);
        }
        if (type === "drop" || !uploadCard.contains(event.relatedTarget)) {
          uploadCard.classList.remove("dragging");
        }
      });
    });
  }

  // Prevent the browser from navigating to a dropped file outside the upload card.
  document.addEventListener("dragover", event => event.preventDefault());
  document.addEventListener("drop", event => {
    if (!uploadCard?.contains(event.target)) event.preventDefault();
  });

  $$(".tool-filter").forEach(b => b.addEventListener("click", () => { $$(".tool-filter").forEach(x => x.classList.remove("active")); b.classList.add("active"); state.filter = b.dataset.filter; renderAllTools(); }));
  $("#toolSearch").addEventListener("input", e => { state.search = e.target.value.trim().toLowerCase(); renderAllTools(); });
  $("#sidebarUserName").textContent = user.name || user.fullName || "Your account";
  $("#sidebarUserEmail").textContent = user.email || "Signed in";
  const initial = (user.name || user.email || "S").trim().charAt(0).toUpperCase();
  $("#sidebarUserInitial").textContent = initial;
  $("#dropdownProfileInitial").textContent = initial;
  state.history = readList(HISTORY_KEY).filter(x => x.at > Date.now() - RETENTION_DAYS * 86400000).slice(0, MAX_HISTORY);
  state.favorites = readList(FAV_KEY);
  persistHistory(); renderPopular(); renderAllTools(); renderFavorites(); renderHistory();


  // ---------- Rate PDFnest: stars + suggestion box ----------
  const API_BASE = (location.hostname === "localhost" || location.hostname === "127.0.0.1")
    ? "http://localhost:5050" : "https://pdf-generator-ochre-two.vercel.app";
  const RATE_LABELS = ["", "Poor", "Could be better", "Good", "Very good", "Excellent!"];
  const rate = { value: 0, sending: false, loaded: false };

  function paintStars(v) {
    $$(".rate-star").forEach(b => b.classList.toggle("on", Number(b.dataset.value) <= v));
    $("#rateLabel").textContent = v ? RATE_LABELS[v] : "Tap a star";
  }
  function selectStar(v, focus) {
    rate.value = v;
    $$(".rate-star").forEach(b => {
      const n = Number(b.dataset.value), on = n === v;
      b.setAttribute("aria-checked", on ? "true" : "false");
      b.tabIndex = (v ? on : n === 1) ? 0 : -1;
      if (on && focus) b.focus();
    });
    paintStars(v);
  }
  function rateStatus(msg, kind) {
    const el = $("#rateStatus"); el.textContent = msg || ""; el.className = "rate-status" + (kind ? " is-" + kind : "");
  }
  function updateRateCount() { $("#rateCount").textContent = $("#rateSuggestion").value.length + " / 1000"; }

  $$(".rate-star").forEach(b => {
    const v = Number(b.dataset.value);
    b.addEventListener("click", () => { selectStar(v); rateStatus(""); });
    b.addEventListener("mouseenter", () => paintStars(v));
    b.addEventListener("mouseleave", () => paintStars(rate.value));
    b.addEventListener("keydown", e => {
      if (e.key === "ArrowRight" || e.key === "ArrowUp") { e.preventDefault(); selectStar(Math.min(5, (rate.value || 0) + 1), true); }
      else if (e.key === "ArrowLeft" || e.key === "ArrowDown") { e.preventDefault(); selectStar(Math.max(1, (rate.value || 2) - 1), true); }
      else if (e.key === " " || e.key === "Enter") { e.preventDefault(); selectStar(v); }
    });
  });
  $("#rateSuggestion").addEventListener("input", () => { updateRateCount(); rateStatus(""); });

  async function loadMyRating() {
    if (rate.loaded) return;
    const token = localStorage.getItem("token"); if (!token) return;
    rate.loaded = true;
    try {
      const res = await fetch(API_BASE + "/api/feedback/mine", { headers: { Authorization: "Bearer " + token } });
      if (!res.ok) { rate.loaded = false; return; }
      const mine = await res.json();
      if (mine && mine.rating) {
        selectStar(mine.rating);
        if (!$("#rateSuggestion").value) $("#rateSuggestion").value = mine.suggestion || "";
        updateRateCount();
        const when = mine.createdAt ? new Date(mine.createdAt).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" }) : "";
        const note = $("#ratePrevious"); note.hidden = false;
        note.textContent = "You rated PDFnest " + mine.rating + " / 5" + (when ? " on " + when : "") + ". You can update it below.";
        $("#rateSubmit").textContent = "Update feedback";
      }
    } catch (_) { rate.loaded = false; }
  }

  $("#rateForm").addEventListener("submit", async e => {
    e.preventDefault();
    if (rate.sending) return;
    if (!rate.value) { rateStatus("Please choose a star rating first.", "error"); $$(".rate-star")[0].focus(); return; }
    const token = localStorage.getItem("token");
    if (!token) { rateStatus("Please log in again to send feedback.", "error"); return; }
    const btn = $("#rateSubmit"), label = btn.textContent;
    rate.sending = true; btn.disabled = true; btn.textContent = "Sending…"; rateStatus("");
    try {
      const res = await fetch(API_BASE + "/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + token },
        body: JSON.stringify({ rating: rate.value, suggestion: $("#rateSuggestion").value.trim(), page: "dashboard" })
      });
      let data = {}; try { data = await res.json(); } catch (_) { }
      if (!res.ok) throw new Error(res.status === 401 ? "Your session has expired. Please log in again." : (data.message || "Could not send your feedback. Please try again."));
      rateStatus("✓ " + (data.message || "Thank you for your feedback!"), "ok");
      btn.textContent = "Update feedback";
      const note = $("#ratePrevious"); note.hidden = false; note.textContent = "You rated PDFnest " + rate.value + " / 5 just now. You can update it below.";
    } catch (err) {
      rateStatus(err.message || "Could not send your feedback.", "error"); btn.textContent = label;
    } finally { rate.sending = false; btn.disabled = false; }
  });

  // Settings → Text size
  function syncFontButtons() {
    const current = window.PDFnestFont ? window.PDFnestFont.get() : 100;
    $$(".font-scale-btn").forEach(b => {
      const on = Number(b.dataset.fontScale) === current;
      b.classList.toggle("active", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
    });
  }
  $$(".font-scale-btn").forEach(b => b.addEventListener("click", () => {
    if (window.PDFnestFont) window.PDFnestFont.set(Number(b.dataset.fontScale));
    syncFontButtons();
  }));
  window.addEventListener("pdfnest:fontchange", syncFontButtons);
  syncFontButtons();

  const startView = location.hash.replace("#", "");
  if (["all-tools", "recent", "favorites", "settings", "help", "rate"].includes(startView)) setView(startView);
  window.addEventListener("hashchange", () => {
    const v = location.hash.replace("#", "");
    if (["dashboard", "all-tools", "recent", "favorites", "settings", "help", "rate"].includes(v)) setView(v);
  });
})();