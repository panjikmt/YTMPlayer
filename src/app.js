import { classifyInput, fetchHealth, fetchRelated, resolveInput } from "./api.js";
import { formatTime, YTMPlayerEngine } from "./player.js";
import { loadSavedPlaylists, loadState, saveSavedPlaylists, saveState } from "./storage.js";

const $ = (id) => document.getElementById(id);

const els = {
  omniForm: $("omni-form"),
  omniInput: $("omni-input"),
  clearInputBtn: $("clear-input-btn"),
  inputModeBadge: $("input-mode-badge"),
  searchSource: $("search-source"),
  statusPill: $("status-pill"),

  heroArt: $("hero-art"),
  heroTitle: $("hero-title"),
  heroArtist: $("hero-artist"),
  heroQualityTag: $("hero-quality-tag"),
  heroStreamTag: $("hero-stream-tag"),
  sleepTag: $("sleep-tag"),
  heroRadioBtn: $("hero-radio-btn"),
  heroCopyStreamBtn: $("hero-copy-stream-btn"),
  heroYtLink: $("hero-yt-link"),

  resultsHeading: $("results-heading"),
  resultsSubtitle: $("results-subtitle"),
  resultsActions: $("results-actions"),
  playAllBtn: $("play-all-btn"),
  appendAllBtn: $("append-all-btn"),
  saveResultsBtn: $("save-results-btn"),
  quickPrompts: $("quick-prompts"),
  resultsLoading: $("results-loading"),
  loadingLabel: $("loading-label"),
  resultsList: $("results-list"),

  queueDrawer: $("queue-drawer"),
  queueSummary: $("queue-summary"),
  queueList: $("queue-list"),
  radioToggleBtn: $("radio-toggle-btn"),
  saveQueueBtn: $("save-queue-btn"),
  clearQueueBtn: $("clear-queue-btn"),
  mobileQueueBtn: $("mobile-queue-btn"),

  audio: $("audio-engine"),
  barArt: $("bar-art"),
  barTitle: $("bar-title"),
  barArtist: $("bar-artist"),
  shuffleBtn: $("shuffle-btn"),
  prevBtn: $("prev-btn"),
  playPauseBtn: $("play-pause-btn"),
  playIcon: $("play-icon"),
  pauseIcon: $("pause-icon"),
  nextBtn: $("next-btn"),
  repeatBtn: $("repeat-btn"),
  timeCurrent: $("time-current"),
  seekSlider: $("seek-slider"),
  timeTotal: $("time-total"),
  qualitySelect: $("quality-select"),
  muteBtn: $("mute-btn"),
  volumeSlider: $("volume-slider"),

  playlistsBtn: $("playlists-btn"),
  playlistsDialog: $("playlists-dialog"),
  savePlaylistForm: $("save-playlist-form"),
  newPlaylistName: $("new-playlist-name"),
  savedPlaylistsList: $("saved-playlists-list"),

  settingsBtn: $("settings-btn"),
  settingsDialog: $("settings-dialog"),
  settingStreamMode: $("setting-stream-mode"),
  settingSleepTimer: $("setting-sleep-timer"),
  settingLowBattery: $("setting-low-battery"),
  serverInfoText: $("server-info-text"),

  themeBtn: $("theme-btn"),
  toast: $("toast"),
};

const initialState = loadState();
const engine = new YTMPlayerEngine(els.audio, initialState);

let currentResults = [];
let currentResultsTitle = "";
let isSeeking = false;
let toastTimer = null;

function showToast(message) {
  if (!message) return;
  els.toast.textContent = message;
  els.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.hidden = true;
  }, 3200);
}

function applyTheme(theme) {
  const mode = ["auto", "dark", "light"].includes(theme) ? theme : "auto";
  document.documentElement.setAttribute("data-theme", mode);
  els.themeBtn.setAttribute("aria-label", `Theme: ${mode}. Click to switch.`);
  els.themeBtn.title = `Theme: ${mode}`;
}

function updateInputBadge() {
  const val = els.omniInput.value;
  els.clearInputBtn.hidden = val.length === 0;
  const kind = classifyInput(val);
  if (kind === "playlist") {
    els.inputModeBadge.textContent = "Playlist Auto-Read";
  } else if (kind === "video") {
    els.inputModeBadge.textContent = "Single Link";
  } else {
    els.inputModeBadge.textContent = "Search";
  }
}

function updateRangeFallback(input) {
  if (!CSS.supports("accent-color", "auto")) {
    const min = Number(input.min || 0);
    const max = Number(input.max || 100);
    const val = Number(input.value || 0);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    input.style.setProperty("--progress", `${pct}%`);
  }
}

function renderTrackList(container, tracks, { mode = "results", activeIndex = -1 } = {}) {
  container.replaceChildren();
  const frag = document.createDocumentFragment();

  tracks.forEach((track, idx) => {
    const li = document.createElement("li");
    li.className = "track-item";
    if (mode === "queue" && idx === activeIndex) {
      li.classList.add("is-active");
    }

    const thumbBtn = document.createElement("button");
    thumbBtn.type = "button";
    thumbBtn.className = "track-thumb-btn";
    thumbBtn.setAttribute("aria-label", `Play ${track.title}`);
    thumbBtn.addEventListener("click", () => {
      if (mode === "queue") {
        engine.playTrackAt(idx, { autoplay: true });
      } else {
        engine.enqueue(track, { playNow: true });
      }
    });

    const img = document.createElement("img");
    img.src = track.thumbnail || "/icon.svg";
    img.alt = "";
    img.width = mode === "queue" ? 40 : 48;
    img.height = mode === "queue" ? 40 : 48;
    img.loading = idx > 6 ? "lazy" : "eager";
    thumbBtn.appendChild(img);

    const info = document.createElement("div");
    info.className = "track-info";
    info.addEventListener("click", () => {
      if (mode === "queue") {
        engine.playTrackAt(idx, { autoplay: true });
      } else {
        engine.enqueue(track, { playNow: true });
      }
    });

    const titleEl = document.createElement("div");
    titleEl.className = "track-title";
    titleEl.textContent = track.title || "Untitled";

    const metaEl = document.createElement("div");
    metaEl.className = "track-meta";
    const dur = track.duration_text || formatTime(track.duration);
    metaEl.textContent = dur && dur !== "0:00" ? `${track.artist || "YouTube"} · ${dur}` : track.artist || "YouTube";

    info.append(titleEl, metaEl);

    const actions = document.createElement("div");
    actions.className = "track-actions";

    if (mode === "results") {
      const playNextBtn = document.createElement("button");
      playNextBtn.type = "button";
      playNextBtn.className = "btn small ghost";
      playNextBtn.textContent = "Next";
      playNextBtn.setAttribute("aria-label", `Play ${track.title} next`);
      playNextBtn.addEventListener("click", () => {
        engine.enqueue(track, { playNext: true });
        showToast(`Queued next: ${track.title}`);
      });

      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.className = "btn small secondary";
      addBtn.textContent = "+ Queue";
      addBtn.setAttribute("aria-label", `Add ${track.title} to queue`);
      addBtn.addEventListener("click", () => {
        engine.enqueue(track);
        showToast(`Added to queue: ${track.title}`);
      });

      actions.append(playNextBtn, addBtn);
    } else {
      const upBtn = document.createElement("button");
      upBtn.type = "button";
      upBtn.className = "icon-btn subtle";
      upBtn.textContent = "↑";
      upBtn.disabled = idx === 0;
      upBtn.setAttribute("aria-label", `Move ${track.title} up`);
      upBtn.addEventListener("click", () => engine.moveQueueItem(idx, idx - 1));

      const downBtn = document.createElement("button");
      downBtn.type = "button";
      downBtn.className = "icon-btn subtle";
      downBtn.textContent = "↓";
      downBtn.disabled = idx === tracks.length - 1;
      downBtn.setAttribute("aria-label", `Move ${track.title} down`);
      downBtn.addEventListener("click", () => engine.moveQueueItem(idx, idx + 1));

      const rmBtn = document.createElement("button");
      rmBtn.type = "button";
      rmBtn.className = "icon-btn subtle";
      rmBtn.textContent = "×";
      rmBtn.setAttribute("aria-label", `Remove ${track.title} from queue`);
      rmBtn.addEventListener("click", () => engine.removeQueueItem(idx));

      actions.append(upBtn, downBtn, rmBtn);
    }

    li.append(thumbBtn, info, actions);
    frag.appendChild(li);
  });

  container.appendChild(frag);
}

function renderSavedPlaylists() {
  const lists = loadSavedPlaylists();
  els.savedPlaylistsList.replaceChildren();
  if (!lists.length) {
    const empty = document.createElement("li");
    empty.className = "section-subtitle";
    empty.textContent = "No saved playlists yet. Load a playlist or queue tracks and save it above.";
    els.savedPlaylistsList.appendChild(empty);
    return;
  }

  lists.forEach((pl, idx) => {
    const li = document.createElement("li");
    li.className = "saved-item";

    const meta = document.createElement("div");
    const nameEl = document.createElement("strong");
    nameEl.textContent = pl.name;
    const countEl = document.createElement("div");
    countEl.className = "section-subtitle";
    countEl.textContent = `${pl.tracks.length} tracks`;
    meta.append(nameEl, countEl);

    const btns = document.createElement("div");
    btns.className = "section-actions";

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "btn small primary";
    playBtn.textContent = "Play";
    playBtn.addEventListener("click", () => {
      engine.setQueue(pl.tracks, { startIndex: 0, autoplay: true });
      els.playlistsDialog.close();
      showToast(`Playing "${pl.name}"`);
    });

    const appendBtn = document.createElement("button");
    appendBtn.type = "button";
    appendBtn.className = "btn small secondary";
    appendBtn.textContent = "Append";
    appendBtn.addEventListener("click", () => {
      engine.enqueue(pl.tracks);
      els.playlistsDialog.close();
      showToast(`Appended ${pl.tracks.length} tracks`);
    });

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "btn small ghost";
    delBtn.textContent = "Delete";
    delBtn.addEventListener("click", () => {
      const updated = loadSavedPlaylists().filter((_, i) => i !== idx);
      saveSavedPlaylists(updated);
      renderSavedPlaylists();
    });

    btns.append(playBtn, appendBtn, delBtn);
    li.append(meta, btns);
    els.savedPlaylistsList.appendChild(li);
  });
}

function savePlaylistByName(name, tracks) {
  const clean = (name || "").trim();
  if (!clean || !tracks.length) return;
  const existing = loadSavedPlaylists();
  existing.unshift({ name: clean, tracks: tracks.map((t) => ({ ...t })), savedAt: Date.now() });
  saveSavedPlaylists(existing.slice(0, 50));
  showToast(`Saved playlist "${clean}" (${tracks.length} tracks)`);
}

async function handleResolve(rawInput) {
  const query = (rawInput || "").trim();
  if (!query) return;

  const kind = classifyInput(query);
  els.resultsLoading.hidden = false;
  els.loadingLabel.textContent =
    kind === "playlist"
      ? "Auto-reading YouTube playlist via yt-dlp…"
      : kind === "video"
        ? "Extracting audio stream via yt-dlp…"
        : "Searching music via yt-dlp…";

  try {
    const data = await resolveInput(query, {
      quality: engine.quality,
      mode: els.searchSource.value,
    });

    currentResults = data.tracks || [];
    if (data.type === "playlist") {
      currentResultsTitle = data.playlist_title || "YouTube Playlist";
      els.resultsHeading.textContent = currentResultsTitle;
      els.resultsSubtitle.textContent = `${data.count} tracks${data.playlist_author ? ` · ${data.playlist_author}` : ""}`;
      els.resultsActions.hidden = currentResults.length === 0;
      renderTrackList(els.resultsList, currentResults, { mode: "results" });
      if (currentResults.length && !engine.currentTrack) {
        engine.setQueue(currentResults, { startIndex: 0, autoplay: true });
      }
      showToast(`Loaded playlist: ${currentResultsTitle} (${data.count} tracks)`);
    } else if (data.type === "video") {
      const track = currentResults[0];
      currentResultsTitle = track?.title || "Single Track";
      els.resultsHeading.textContent = "Single Link";
      els.resultsSubtitle.textContent = track ? `${track.title} · ${track.abr} kbps ${track.ext}` : "";
      els.resultsActions.hidden = true;
      renderTrackList(els.resultsList, currentResults, { mode: "results" });
      if (track) {
        engine.enqueue(track, { playNow: true });
      }
    } else {
      currentResultsTitle = `Search: ${query}`;
      els.resultsHeading.textContent = `Results for "${query}"`;
      els.resultsSubtitle.textContent = `${data.count} tracks found`;
      els.resultsActions.hidden = currentResults.length === 0;
      renderTrackList(els.resultsList, currentResults, { mode: "results" });
    }
  } catch (err) {
    if (err.name === "AbortError") return;
    showToast(err.message || "Request failed.");
  } finally {
    els.resultsLoading.hidden = true;
  }
}

function syncControlsFromEngine() {
  els.qualitySelect.value = engine.quality;
  els.volumeSlider.value = Math.round(engine.audio.volume * 100);
  updateRangeFallback(els.volumeSlider);
  els.muteBtn.setAttribute("aria-pressed", String(engine.audio.muted));
  els.shuffleBtn.setAttribute("aria-pressed", String(engine.shuffle));
  els.repeatBtn.dataset.mode = engine.repeat;
  els.repeatBtn.setAttribute("aria-label", `Repeat mode: ${engine.repeat}`);
  els.radioToggleBtn.setAttribute("aria-pressed", String(engine.radioAutoplay));
  els.radioToggleBtn.textContent = `Radio: ${engine.radioAutoplay ? "On" : "Off"}`;
  els.settingStreamMode.value = engine.streamMode;
  els.settingLowBattery.checked = engine.lowBattery;
}

function bindEvents() {
  els.omniInput.addEventListener("input", updateInputBadge);

  els.clearInputBtn.addEventListener("click", () => {
    els.omniInput.value = "";
    updateInputBadge();
    els.omniInput.focus();
  });

  // IME-safe Enter handling + explicit submit
  els.omniInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.isComposing || event.keyCode === 229) return;
      els.omniForm.requestSubmit();
    }
  });

  // Auto-read pasted YouTube links or playlists immediately
  els.omniInput.addEventListener("paste", () => {
    setTimeout(() => {
      updateInputBadge();
      const kind = classifyInput(els.omniInput.value);
      if (kind === "playlist" || kind === "video") {
        handleResolve(els.omniInput.value);
      }
    }, 10);
  });

  els.omniForm.addEventListener("submit", (event) => {
    event.preventDefault();
    handleResolve(els.omniInput.value);
  });

  els.searchSource.addEventListener("change", () => {
    saveState({ searchSource: els.searchSource.value });
  });

  els.quickPrompts.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-query]");
    if (!chip) return;
    els.omniInput.value = chip.dataset.query;
    updateInputBadge();
    handleResolve(chip.dataset.query);
  });

  els.playAllBtn.addEventListener("click", () => {
    if (!currentResults.length) return;
    engine.setQueue(currentResults, { startIndex: 0, autoplay: true });
    showToast(`Playing ${currentResults.length} tracks`);
  });

  els.appendAllBtn.addEventListener("click", () => {
    if (!currentResults.length) return;
    engine.enqueue(currentResults);
    showToast(`Added ${currentResults.length} tracks to queue`);
  });

  els.saveResultsBtn.addEventListener("click", () => {
    if (!currentResults.length) return;
    savePlaylistByName(currentResultsTitle || "Saved Playlist", currentResults);
  });

  els.heroRadioBtn.addEventListener("click", async () => {
    const track = engine.currentTrack;
    if (!track) return;
    showToast("Generating Radio Mix…");
    try {
      const res = await fetchRelated(track, engine.quality);
      if (res.tracks && res.tracks.length) {
        engine.enqueue(res.tracks, { playNext: true });
        showToast(`Queued ${res.tracks.length} related tracks`);
      }
    } catch (err) {
      showToast(err.message || "Could not load radio tracks.");
    }
  });

  els.heroCopyStreamBtn.addEventListener("click", async () => {
    const extracted = engine.currentExtracted;
    const url = extracted?.stream_url;
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      showToast("Direct streamable audio URL copied.");
    } catch {
      showToast("Could not copy URL to clipboard.");
    }
  });

  // Queue controls
  els.radioToggleBtn.addEventListener("click", () => {
    engine.radioAutoplay = !engine.radioAutoplay;
    saveState({ radioAutoplay: engine.radioAutoplay });
    syncControlsFromEngine();
  });

  els.saveQueueBtn.addEventListener("click", () => {
    if (!engine.queue.length) {
      showToast("Queue is empty.");
      return;
    }
    renderSavedPlaylists();
    els.newPlaylistName.value = engine.currentTrack?.title ? `${engine.currentTrack.title} Mix` : "My Queue";
    els.playlistsDialog.showModal();
  });

  els.clearQueueBtn.addEventListener("click", () => {
    engine.clearQueue();
    saveState({ queue: [], currentIndex: -1 });
  });

  els.mobileQueueBtn.addEventListener("click", () => {
    const isOpen = els.queueDrawer.classList.toggle("is-open");
    els.mobileQueueBtn.setAttribute("aria-expanded", String(isOpen));
  });

  // Transport controls
  els.playPauseBtn.addEventListener("click", () => engine.togglePlayPause());
  els.prevBtn.addEventListener("click", () => engine.previous());
  els.nextBtn.addEventListener("click", () => engine.next(true));

  els.shuffleBtn.addEventListener("click", () => {
    engine.shuffle = !engine.shuffle;
    saveState({ shuffle: engine.shuffle });
    syncControlsFromEngine();
  });

  els.repeatBtn.addEventListener("click", () => {
    const order = ["off", "all", "one"];
    const nextMode = order[(order.indexOf(engine.repeat) + 1) % order.length];
    engine.repeat = nextMode;
    saveState({ repeat: nextMode });
    syncControlsFromEngine();
  });

  els.seekSlider.addEventListener("pointerdown", () => {
    isSeeking = true;
  });
  els.seekSlider.addEventListener("input", () => {
    isSeeking = true;
    updateRangeFallback(els.seekSlider);
    const dur = els.audio.duration || engine.currentTrack?.duration || 0;
    els.timeCurrent.textContent = formatTime((Number(els.seekSlider.value) / 1000) * dur);
  });
  els.seekSlider.addEventListener("change", () => {
    const dur = els.audio.duration || engine.currentTrack?.duration || 0;
    engine.seek((Number(els.seekSlider.value) / 1000) * dur);
    isSeeking = false;
  });

  els.qualitySelect.addEventListener("change", async () => {
    const q = els.qualitySelect.value;
    saveState({ quality: q });
    await engine.setQuality(q);
    showToast(`Audio quality: ${q}`);
  });

  els.muteBtn.addEventListener("click", () => engine.toggleMute());
  els.volumeSlider.addEventListener("input", () => {
    engine.setVolume(Number(els.volumeSlider.value) / 100);
    updateRangeFallback(els.volumeSlider);
  });

  // Dialogs
  els.playlistsBtn.addEventListener("click", () => {
    renderSavedPlaylists();
    els.playlistsDialog.showModal();
  });

  els.savePlaylistForm.addEventListener("submit", (event) => {
    event.preventDefault();
    if (!engine.queue.length) {
      showToast("Queue is empty.");
      return;
    }
    savePlaylistByName(els.newPlaylistName.value, engine.queue);
    els.newPlaylistName.value = "";
    renderSavedPlaylists();
  });

  els.settingsBtn.addEventListener("click", () => {
    els.settingsDialog.showModal();
  });

  document.querySelectorAll("[data-close-dialog]").forEach((btn) => {
    btn.addEventListener("click", () => btn.closest("dialog")?.close());
  });

  els.settingStreamMode.addEventListener("change", () => {
    const mode = els.settingStreamMode.value;
    saveState({ streamMode: mode });
    engine.setStreamMode(mode);
  });

  els.settingSleepTimer.addEventListener("change", () => {
    engine.setSleepTimer(els.settingSleepTimer.value);
  });

  els.settingLowBattery.addEventListener("change", () => {
    engine.lowBattery = els.settingLowBattery.checked;
    saveState({ lowBattery: engine.lowBattery });
    showToast(engine.lowBattery ? "Ultra Battery Saver enabled." : "Ultra Battery Saver disabled.");
  });

  els.themeBtn.addEventListener("click", () => {
    const order = ["auto", "dark", "light"];
    const cur = document.documentElement.getAttribute("data-theme") || "auto";
    const next = order[(order.indexOf(cur) + 1) % order.length];
    saveState({ theme: next });
    applyTheme(next);
  });

  // Keyboard shortcuts
  document.addEventListener("keydown", (event) => {
    const tag = document.activeElement?.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    if (event.key === " ") {
      event.preventDefault();
      engine.togglePlayPause();
    } else if (event.key === "ArrowRight") {
      engine.seek((els.audio.currentTime || 0) + 5);
    } else if (event.key === "ArrowLeft") {
      engine.seek(Math.max(0, (els.audio.currentTime || 0) - 5));
    } else if (event.key.toLowerCase() === "n") {
      engine.next(true);
    } else if (event.key.toLowerCase() === "p") {
      engine.previous();
    } else if (event.key.toLowerCase() === "m") {
      engine.toggleMute();
    } else if (event.key === "/") {
      event.preventDefault();
      els.omniInput.focus();
    }
  });

  // Engine events
  engine.addEventListener("queuechange", (event) => {
    const { queue, currentIndex } = event.detail;
    saveState({ queue, currentIndex });
    els.queueSummary.textContent = `${queue.length} track${queue.length === 1 ? "" : "s"}`;
    renderTrackList(els.queueList, queue, { mode: "queue", activeIndex: currentIndex });
  });

  engine.addEventListener("trackchange", (event) => {
    const { track, extracted } = event.detail;
    if (!track) {
      document.title = "YTM Player";
      els.heroArt.src = "/icon.svg";
      els.barArt.src = "/icon.svg";
      els.heroTitle.textContent = "Ready to play";
      els.heroArtist.textContent = "Search a song, paste a YouTube link, or drop a playlist URL above.";
      els.barTitle.textContent = "No track selected";
      els.barArtist.textContent = "YTM Player";
      els.heroQualityTag.textContent = engine.quality;
      els.heroStreamTag.textContent = "Audio-Only Low Battery";
      els.heroRadioBtn.disabled = true;
      els.heroCopyStreamBtn.disabled = true;
      els.heroYtLink.hidden = true;
      return;
    }

    document.title = `${track.title} · YTM Player`;
    els.heroArt.src = track.thumbnail || "/icon.svg";
    els.barArt.src = track.thumbnail || "/icon.svg";
    els.heroTitle.textContent = track.title;
    els.heroArtist.textContent = track.artist || "YouTube";
    els.barTitle.textContent = track.title;
    els.barArtist.textContent = track.artist || "YouTube";
    els.heroRadioBtn.disabled = false;
    els.heroCopyStreamBtn.disabled = !extracted?.stream_url;
    els.heroYtLink.href = track.webpage_url || `https://www.youtube.com/watch?v=${track.id}`;
    els.heroYtLink.hidden = false;

    if (extracted) {
      els.heroQualityTag.textContent = `${extracted.quality.toUpperCase()} · ${extracted.abr} kbps ${extracted.ext}`;
      els.heroStreamTag.textContent = engine.streamMode === "proxy" ? "Local Range Proxy" : "Direct Stream";
    } else {
      els.heroQualityTag.textContent = `${engine.quality.toUpperCase()} · Resolving…`;
    }
  });

  engine.addEventListener("statechange", (event) => {
    const { playing, buffering } = event.detail;
    els.playIcon.hidden = playing;
    els.pauseIcon.hidden = !playing;
    els.playPauseBtn.setAttribute("aria-label", playing ? "Pause" : "Play");
    if (buffering) {
      els.statusPill.textContent = "Buffering…";
    } else {
      els.statusPill.textContent = playing ? "Playing" : "Ready";
    }
  });

  engine.addEventListener("timeupdate", (event) => {
    if (isSeeking) return;
    const { currentTime, duration } = event.detail;
    els.timeCurrent.textContent = formatTime(currentTime);
    els.timeTotal.textContent = formatTime(duration);
    const val = duration > 0 ? Math.round((currentTime / duration) * 1000) : 0;
    els.seekSlider.value = String(val);
    updateRangeFallback(els.seekSlider);
  });

  engine.addEventListener("volumechange", (event) => {
    const { volume, muted } = event.detail;
    saveState({ volume, muted });
    els.muteBtn.setAttribute("aria-pressed", String(muted));
    els.volumeSlider.value = String(Math.round(volume * 100));
    updateRangeFallback(els.volumeSlider);
  });

  engine.addEventListener("sleepchange", (event) => {
    const { label } = event.detail;
    els.sleepTag.hidden = !label;
    els.sleepTag.textContent = label || "";
  });

  engine.addEventListener("toast", (event) => showToast(event.detail.message));
  engine.addEventListener("error", (event) => showToast(event.detail.message));
}

async function init() {
  applyTheme(initialState.theme);
  els.searchSource.value = initialState.searchSource || "yt";
  syncControlsFromEngine();
  updateInputBadge();
  bindEvents();

  if (engine.queue.length) {
    renderTrackList(els.queueList, engine.queue, {
      mode: "queue",
      activeIndex: engine.currentIndex,
    });
    els.queueSummary.textContent = `${engine.queue.length} track${engine.queue.length === 1 ? "" : "s"}`;
    if (engine.currentTrack) {
      engine.dispatchEvent(
        new CustomEvent("trackchange", { detail: { track: engine.currentTrack, extracted: null } })
      );
    }
  }

  try {
    const health = await fetchHealth();
    els.statusPill.textContent = "Ready";
    els.statusPill.classList.add("online");
    const rt = health.runtime ? ` (${health.runtime})` : "";
    els.serverInfoText.textContent = `Backend v${health.version}${rt} · yt-dlp ${health.yt_dlp_version}`;
  } catch {
    els.statusPill.textContent = "Offline";
    els.statusPill.classList.add("error");
    els.serverInfoText.textContent = "Backend unreachable.";
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  }
}

init();
