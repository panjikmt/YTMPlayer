import { buildStreamUrl, extractTrack, fetchRelated, prefetchTracks } from "./api.js";

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export class YTMPlayerEngine extends EventTarget {
  constructor(audioElement, initialState) {
    super();
    this.audio = audioElement;
    this.queue = initialState.queue || [];
    this.currentIndex = Number.isInteger(initialState.currentIndex) ? initialState.currentIndex : -1;
    this.quality = initialState.quality || "normal";
    this.shuffle = Boolean(initialState.shuffle);
    this.repeat = initialState.repeat || "off";
    this.radioAutoplay = initialState.radioAutoplay !== false;
    this.streamMode = initialState.streamMode || "redirect";
    this.lowBattery = Boolean(initialState.lowBattery);

    this.audio.volume = typeof initialState.volume === "number" ? initialState.volume : 0.85;
    this.audio.muted = Boolean(initialState.muted);

    this._prefetchedId = null;
    this._triedProxyFallback = false;
    this._playToken = 0;
    this._sleepTimeoutId = null;
    this._sleepMode = "0";
    this._sleepEndsAt = null;
    this._isLoadingRadio = false;
    this._currentExtracted = null;

    this._bindAudioEvents();
    this._bindMediaSession();
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        this._emitTime();
      }
    });
  }

  get currentTrack() {
    if (this.currentIndex < 0 || this.currentIndex >= this.queue.length) return null;
    return this.queue[this.currentIndex];
  }

  get currentExtracted() {
    return this._currentExtracted;
  }

  _emit(name, detail = {}) {
    this.dispatchEvent(new CustomEvent(name, { detail }));
  }

  _emitQueue() {
    this._emit("queuechange", {
      queue: this.queue,
      currentIndex: this.currentIndex,
      currentTrack: this.currentTrack,
    });
  }

  _emitTime() {
    const duration = Number.isFinite(this.audio.duration)
      ? this.audio.duration
      : this.currentTrack?.duration || 0;
    this._emit("timeupdate", {
      currentTime: this.audio.currentTime || 0,
      duration,
    });
    this._updateMediaPosition(duration);
  }

  _bindAudioEvents() {
    this.audio.addEventListener("play", () => {
      this._updateMediaPlaybackState("playing");
      this._emit("statechange", { playing: true, buffering: false });
    });

    this.audio.addEventListener("pause", () => {
      this._updateMediaPlaybackState("paused");
      this._emit("statechange", { playing: false, buffering: false });
    });

    this.audio.addEventListener("waiting", () => {
      this._emit("statechange", { playing: !this.audio.paused, buffering: true });
    });

    this.audio.addEventListener("canplay", () => {
      this._emit("statechange", { playing: !this.audio.paused, buffering: false });
    });

    this.audio.addEventListener("loadedmetadata", () => {
      this._emitTime();
    });

    this.audio.addEventListener("timeupdate", () => {
      if (!(this.lowBattery && document.hidden)) {
        this._emitTime();
      }
      this._maybePrefetchNext();
    });

    this.audio.addEventListener("ended", () => {
      if (this._sleepMode === "track") {
        this.setSleepTimer("0");
        this._emit("toast", { message: "Sleep timer paused playback at end of track." });
        return;
      }
      this.handleTrackEnded();
    });

    this.audio.addEventListener("error", () => {
      const track = this.currentTrack;
      if (!track) return;
      if (!this._triedProxyFallback && this.streamMode !== "proxy") {
        this._triedProxyFallback = true;
        const resumeAt = this.audio.currentTime || 0;
        const proxySrc = buildStreamUrl(track.id, this.quality, "proxy");
        this.audio.src = proxySrc;
        this.audio.addEventListener(
          "loadedmetadata",
          () => {
            if (resumeAt > 1) this.audio.currentTime = resumeAt;
          },
          { once: true }
        );
        this.audio.play().catch(() => {});
        this._emit("toast", { message: "Switched to local range proxy for smooth playback." });
        return;
      }
      this._emit("error", { message: `Playback failed for "${track.title}".` });
      if (this.queue.length > 1) {
        this.next(true);
      }
    });
  }

  _bindMediaSession() {
    if (!("mediaSession" in navigator)) return;
    const handlers = {
      play: () => this.play(),
      pause: () => this.pause(),
      previoustrack: () => this.previous(),
      nexttrack: () => this.next(),
      stop: () => {
        this.pause();
        this.seek(0);
      },
      seekbackward: (details) => {
        const offset = details.seekOffset || 10;
        this.seek(Math.max(0, (this.audio.currentTime || 0) - offset));
      },
      seekforward: (details) => {
        const offset = details.seekOffset || 10;
        const max = this.audio.duration || this.currentTrack?.duration || 0;
        this.seek(Math.min(max, (this.audio.currentTime || 0) + offset));
      },
      seekto: (details) => {
        if (typeof details.seekTime === "number") {
          this.seek(details.seekTime);
        }
      },
    };
    for (const [action, fn] of Object.entries(handlers)) {
      try {
        navigator.mediaSession.setActionHandler(action, fn);
      } catch {
        // unsupported action on this platform
      }
    }
  }

  _updateMediaMetadata(track) {
    if (!("mediaSession" in navigator) || !track) return;
    const artwork = track.thumbnail
      ? [{ src: track.thumbnail, sizes: "480x360", type: "image/jpeg" }]
      : [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }];
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title || "YTM Player",
        artist: track.artist || "YouTube",
        album: "YTM Player",
        artwork,
      });
    } catch {
      // ignore
    }
  }

  _updateMediaPlaybackState(state) {
    if (!("mediaSession" in navigator)) return;
    try {
      navigator.mediaSession.playbackState = state;
    } catch {
      // ignore
    }
  }

  _updateMediaPosition(duration) {
    if (!("mediaSession" in navigator) || typeof navigator.mediaSession.setPositionState !== "function") {
      return;
    }
    if (!Number.isFinite(duration) || duration <= 0) return;
    const pos = Math.min(duration, Math.max(0, this.audio.currentTime || 0));
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate: this.audio.playbackRate || 1,
        position: pos,
      });
    } catch {
      // ignore
    }
  }

  async _maybePrefetchNext() {
    if (this.lowBattery) return;
    const duration = this.audio.duration || this.currentTrack?.duration || 0;
    if (!duration || this.audio.currentTime / duration < 0.72) return;
    const nextIdx = this._peekNextIndex();
    if (nextIdx === -1) return;
    const nextTrack = this.queue[nextIdx];
    if (!nextTrack || this._prefetchedId === `${nextTrack.id}:${this.quality}`) return;
    this._prefetchedId = `${nextTrack.id}:${this.quality}`;
    await prefetchTracks([{ id: nextTrack.id, quality: this.quality }]);
  }

  _peekNextIndex() {
    if (!this.queue.length) return -1;
    if (this.currentIndex + 1 < this.queue.length) return this.currentIndex + 1;
    if (this.repeat === "all") return 0;
    return -1;
  }

  async playTrackAt(index, { resumeAt = 0, autoplay = true } = {}) {
    if (index < 0 || index >= this.queue.length) return;
    this.currentIndex = index;
    const track = this.queue[index];
    const token = ++this._playToken;
    this._triedProxyFallback = false;
    this._currentExtracted = null;

    this._emitQueue();
    this._emit("trackchange", { track, extracted: null });
    this._updateMediaMetadata(track);
    this._emit("statechange", { playing: autoplay, buffering: true });

    try {
      const info = await extractTrack(track.id, this.quality);
      if (token !== this._playToken) return;
      this._currentExtracted = info;
      track.duration = track.duration || info.duration;
      track.duration_text = track.duration_text || info.duration_text;
      track.thumbnail = track.thumbnail || info.thumbnail;
      track.artist = track.artist || info.artist;

      const src =
        this.streamMode === "proxy"
          ? buildStreamUrl(track.id, this.quality, "proxy")
          : info.stream_url || buildStreamUrl(track.id, this.quality, "redirect");

      this.audio.src = src;
      if (resumeAt > 0) {
        this.audio.addEventListener(
          "loadedmetadata",
          () => {
            if (token === this._playToken && resumeAt < (this.audio.duration || Infinity)) {
              this.audio.currentTime = resumeAt;
            }
          },
          { once: true }
        );
      }

      this._emit("trackchange", { track, extracted: info });
      this._updateMediaMetadata(track);

      if (autoplay) {
        await this.audio.play();
      }
    } catch (err) {
      if (token !== this._playToken) return;
      this._emit("statechange", { playing: false, buffering: false });
      this._emit("error", { message: err.message || "Failed to load audio stream." });
    }
  }

  setQueue(tracks, { startIndex = 0, autoplay = true } = {}) {
    this.queue = tracks.map((t) => ({ ...t }));
    this.currentIndex = this.queue.length ? Math.max(0, Math.min(startIndex, this.queue.length - 1)) : -1;
    this._prefetchedId = null;
    this._emitQueue();
    if (this.currentIndex >= 0 && autoplay) {
      this.playTrackAt(this.currentIndex, { autoplay: true });
    } else if (this.currentIndex >= 0) {
      this._emit("trackchange", { track: this.currentTrack, extracted: null });
    }
  }

  enqueue(tracks, { playNow = false, playNext = false } = {}) {
    const items = (Array.isArray(tracks) ? tracks : [tracks]).map((t) => ({ ...t }));
    if (!items.length) return;

    if (playNow) {
      const insertAt = this.currentIndex >= 0 ? this.currentIndex + 1 : 0;
      this.queue.splice(insertAt, 0, ...items);
      this.playTrackAt(insertAt, { autoplay: true });
      return;
    }

    if (playNext && this.currentIndex >= 0) {
      this.queue.splice(this.currentIndex + 1, 0, ...items);
      this._emitQueue();
      return;
    }

    const wasEmpty = this.queue.length === 0;
    this.queue.push(...items);
    this._emitQueue();
    if (wasEmpty) {
      this.playTrackAt(0, { autoplay: true });
    }
  }

  moveQueueItem(fromIdx, toIdx) {
    if (
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= this.queue.length ||
      toIdx >= this.queue.length ||
      fromIdx === toIdx
    ) {
      return;
    }
    const [item] = this.queue.splice(fromIdx, 1);
    this.queue.splice(toIdx, 0, item);
    if (this.currentIndex === fromIdx) {
      this.currentIndex = toIdx;
    } else if (fromIdx < this.currentIndex && toIdx >= this.currentIndex) {
      this.currentIndex -= 1;
    } else if (fromIdx > this.currentIndex && toIdx <= this.currentIndex) {
      this.currentIndex += 1;
    }
    this._emitQueue();
  }

  removeQueueItem(idx) {
    if (idx < 0 || idx >= this.queue.length) return;
    const removingCurrent = idx === this.currentIndex;
    this.queue.splice(idx, 1);
    if (!this.queue.length) {
      this.currentIndex = -1;
      this.audio.removeAttribute("src");
      this.audio.load();
      this._emitQueue();
      this._emit("trackchange", { track: null, extracted: null });
      this._emit("statechange", { playing: false, buffering: false });
      return;
    }
    if (idx < this.currentIndex) {
      this.currentIndex -= 1;
    } else if (removingCurrent) {
      const nextIdx = Math.min(idx, this.queue.length - 1);
      this.playTrackAt(nextIdx, { autoplay: !this.audio.paused });
      return;
    }
    this._emitQueue();
  }

  clearQueue() {
    this.queue = [];
    this.currentIndex = -1;
    this.audio.pause();
    this.audio.removeAttribute("src");
    this.audio.load();
    this._currentExtracted = null;
    this._emitQueue();
    this._emit("trackchange", { track: null, extracted: null });
    this._emit("statechange", { playing: false, buffering: false });
  }

  async play() {
    if (!this.currentTrack) {
      if (this.queue.length) await this.playTrackAt(0, { autoplay: true });
      return;
    }
    if (!this.audio.src) {
      await this.playTrackAt(this.currentIndex, { autoplay: true });
      return;
    }
    try {
      await this.audio.play();
    } catch (err) {
      this._emit("error", { message: err.message || "Unable to start playback." });
    }
  }

  pause() {
    this.audio.pause();
  }

  togglePlayPause() {
    if (this.audio.paused) {
      this.play();
    } else {
      this.pause();
    }
  }

  async handleTrackEnded() {
    if (this.repeat === "one" && this.currentTrack) {
      this.seek(0);
      await this.play();
      return;
    }
    await this.next(false);
  }

  async next(manual = true) {
    if (!this.queue.length) return;
    if (this.shuffle && this.queue.length > 1) {
      let randIdx = this.currentIndex;
      while (randIdx === this.currentIndex) {
        randIdx = Math.floor(Math.random() * this.queue.length);
      }
      await this.playTrackAt(randIdx, { autoplay: true });
      return;
    }

    if (this.currentIndex + 1 < this.queue.length) {
      await this.playTrackAt(this.currentIndex + 1, { autoplay: true });
      return;
    }

    if (this.repeat === "all") {
      await this.playTrackAt(0, { autoplay: true });
      return;
    }

    if (this.radioAutoplay && this.currentTrack && !this._isLoadingRadio) {
      this._isLoadingRadio = true;
      this._emit("toast", { message: "Radio Autoplay: loading related tracks…" });
      try {
        const res = await fetchRelated(this.currentTrack, this.quality);
        const existingIds = new Set(this.queue.map((t) => t.id));
        const fresh = (res.tracks || []).filter((t) => !existingIds.has(t.id));
        if (fresh.length) {
          const nextIndex = this.queue.length;
          this.queue.push(...fresh);
          this._emitQueue();
          await this.playTrackAt(nextIndex, { autoplay: true });
          return;
        }
      } catch {
        // ignore radio errors
      } finally {
        this._isLoadingRadio = false;
      }
    }

    if (!manual) {
      this._emit("statechange", { playing: false, buffering: false });
    }
  }

  async previous() {
    if (!this.queue.length) return;
    if ((this.audio.currentTime || 0) > 4) {
      this.seek(0);
      return;
    }
    if (this.currentIndex > 0) {
      await this.playTrackAt(this.currentIndex - 1, { autoplay: true });
    } else if (this.repeat === "all") {
      await this.playTrackAt(this.queue.length - 1, { autoplay: true });
    } else {
      this.seek(0);
    }
  }

  seek(seconds) {
    if (!Number.isFinite(seconds)) return;
    try {
      this.audio.currentTime = Math.max(0, seconds);
      this._emitTime();
    } catch {
      // ignore if metadata not loaded
    }
  }

  setVolume(value) {
    const v = Math.max(0, Math.min(1, value));
    this.audio.volume = v;
    if (v > 0 && this.audio.muted) {
      this.audio.muted = false;
    }
    this._emit("volumechange", { volume: this.audio.volume, muted: this.audio.muted });
  }

  toggleMute() {
    this.audio.muted = !this.audio.muted;
    this._emit("volumechange", { volume: this.audio.volume, muted: this.audio.muted });
  }

  async setQuality(quality) {
    if (this.quality === quality) return;
    this.quality = quality;
    this._prefetchedId = null;
    if (this.currentTrack && this.audio.src) {
      const wasPlaying = !this.audio.paused;
      const resumeAt = this.audio.currentTime || 0;
      await this.playTrackAt(this.currentIndex, { resumeAt, autoplay: wasPlaying });
    }
  }

  setStreamMode(mode) {
    this.streamMode = mode === "proxy" ? "proxy" : "redirect";
    if (this.currentTrack && this.audio.src) {
      const wasPlaying = !this.audio.paused;
      const resumeAt = this.audio.currentTime || 0;
      this.playTrackAt(this.currentIndex, { resumeAt, autoplay: wasPlaying });
    }
  }

  setSleepTimer(mode) {
    if (this._sleepTimeoutId) {
      clearTimeout(this._sleepTimeoutId);
      this._sleepTimeoutId = null;
    }
    this._sleepMode = String(mode || "0");
    this._sleepEndsAt = null;

    if (this._sleepMode === "0") {
      this._emit("sleepchange", { label: "" });
      return;
    }
    if (this._sleepMode === "track") {
      this._emit("sleepchange", { label: "Sleep: End of track" });
      return;
    }
    const mins = parseInt(this._sleepMode, 10);
    if (mins > 0) {
      this._sleepEndsAt = Date.now() + mins * 60 * 1000;
      this._sleepTimeoutId = setTimeout(() => {
        this.pause();
        this._sleepMode = "0";
        this._sleepEndsAt = null;
        this._emit("sleepchange", { label: "" });
        this._emit("toast", { message: "Sleep timer paused playback." });
      }, mins * 60 * 1000);
      this._emit("sleepchange", { label: `Sleep: ${mins}m` });
    }
  }
}
