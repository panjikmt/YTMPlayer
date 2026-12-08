import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EQ_FREQUENCIES,
  EQ_PRESETS,
  type PlaybackEngineMode,
  type RepeatMode,
  type StreamInfoResponse,
  type Track,
} from '../shared/types';
import { moveTrackInQueue, shuffleTracks } from '../utils/youtubeUrl';
import {
  getCachedPlayableUrl,
  getCachedTrack,
  isCached,
  cacheTrack,
  fetchAndCacheTrack,
  listCachedTracks,
  clearAllCache,
  updateLastPlayed,
  removeCachedTrack,
  getCacheStats,
  AUTO_DOWNLOAD_LIMIT,
} from '../utils/localCache';

export type SleepTimerMode = 'off' | '15' | '30' | '60' | 'track';

const EQ_STORAGE_KEY = 'ytm_player_eq_v1';
const VOLUME_STORAGE_KEY = 'ytm_player_volume_v1';

export interface UseAudioPlayerOptions {
  activeUserId: string;
  initialQueue: Track[];
  initialIndex: number;
  autoMixEnabled: boolean;
  playHistory?: Track[];
  initialVolume?: number;
  onVolumeChange?: (volume: number) => void;
  onTrackPlayed?: (track: Track, playedAs?: 'song' | 'playlist') => void;
  onQueueSync?: (queue: Track[], currentIndex: number) => void;
}

export function useAudioPlayer({
  activeUserId,
  initialQueue,
  initialIndex,
  autoMixEnabled,
  playHistory,
  initialVolume,
  onVolumeChange,
  onTrackPlayed,
  onQueueSync,
}: UseAudioPlayerOptions) {
  const [queue, setQueue] = useState<Track[]>(initialQueue);
  const [currentIndex, setCurrentIndex] = useState<number>(initialIndex);
  const [isAutoMixLoading, setIsAutoMixLoading] = useState(false);
  const [autoMixSeedTitle, setAutoMixSeedTitle] = useState<string | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [isBuffering, setIsBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState<number>(() => {
    if (typeof initialVolume === 'number' && Number.isFinite(initialVolume)) {
      return Math.min(100, Math.max(0, initialVolume));
    }
    try {
      const saved = Number(localStorage.getItem(VOLUME_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= 0 && saved <= 100) return saved;
    } catch {
      // ignore
    }
    return 100;
  });
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [isShuffled, setIsShuffled] = useState(false);
  const [engineMode, setEngineMode] = useState<PlaybackEngineMode>('audio');
  const [streamReason, setStreamReason] = useState<string | null>(null);
  const [hasCookies, setHasCookies] = useState(false);
  const [playerError, setPlayerError] = useState<string | null>(null);

  // EQ & Audio Graph
  const [eqGains, setEqGains] = useState<number[]>(() => {
    try {
      const raw = localStorage.getItem(EQ_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as number[];
        if (Array.isArray(parsed) && parsed.length === 10) return parsed;
      }
    } catch {
      // ignore
    }
    return [...EQ_PRESETS[0].gains];
  });

  // Background Play & Sleep Timer
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [sleepMode, setSleepMode] = useState<SleepTimerMode>('off');
  const [sleepSecondsLeft, setSleepSecondsLeft] = useState<number | null>(null);

  // Refs for stable playback handlers
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  const keepAliveOscRef = useRef<OscillatorNode | null>(null);
  const wakeLockSentinelRef = useRef<{ release: () => Promise<void> } | null>(null);
  const cachedBlobUrlsRef = useRef<{ [videoId: string]: string }>({});
  const autoDownloadAbortRef = useRef<AbortController | null>(null);

  const engineModeRef = useRef(engineMode);
  engineModeRef.current = engineMode;
  const repeatModeRef = useRef(repeatMode);
  repeatModeRef.current = repeatMode;
  const queueRef = useRef(queue);
  queueRef.current = queue;
  const currentIndexRef = useRef(currentIndex);
  currentIndexRef.current = currentIndex;
  const sleepModeRef = useRef(sleepMode);
  sleepModeRef.current = sleepMode;
  const onTrackPlayedRef = useRef(onTrackPlayed);
  onTrackPlayedRef.current = onTrackPlayed;
  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const isMutedRef = useRef(isMuted);
  isMutedRef.current = isMuted;
  const playbackRateRef = useRef(playbackRate);
  playbackRateRef.current = playbackRate;

  const autoMixEnabledRef = useRef(autoMixEnabled);
  autoMixEnabledRef.current = autoMixEnabled;
  const playHistoryRef = useRef<Track[]>(playHistory);
  playHistoryRef.current = playHistory;
  const onQueueSyncRef = useRef(onQueueSync);
  onQueueSyncRef.current = onQueueSync;
  const prevUserIdRef = useRef(activeUserId);
  const autoMixRequestIdRef = useRef(0);

  const currentTrack =
    currentIndex >= 0 && currentIndex < queue.length ? queue[currentIndex] : null;
  const currentTrackRef = useRef(currentTrack);
  currentTrackRef.current = currentTrack;

  // User switch sync is handled below after stopAllEngines is defined

  // Persist active user's queue & currentIndex via session store
  useEffect(() => {
    onQueueSyncRef.current?.(queue, currentIndex);
  }, [queue, currentIndex]);

  useEffect(() => {
    try {
      localStorage.setItem(VOLUME_STORAGE_KEY, String(volume));
    } catch {
      // ignore
    }
  }, [volume]);

  useEffect(() => {
    try {
      localStorage.setItem(EQ_STORAGE_KEY, JSON.stringify(eqGains));
    } catch {
      // ignore
    }
    filtersRef.current.forEach((filter, idx) => {
      if (filter && typeof eqGains[idx] === 'number') {
        filter.gain.value = eqGains[idx];
      }
    });
  }, [eqGains]);

  const ensureKeepAliveAudio = useCallback((shouldRun: boolean) => {
    try {
      if (shouldRun) {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        if (!audioCtxRef.current) {
          audioCtxRef.current = new AudioCtx();
        }
        if (audioCtxRef.current.state === 'suspended') {
          audioCtxRef.current.resume().catch(() => {});
        }
        if (!keepAliveOscRef.current) {
          const osc = audioCtxRef.current.createOscillator();
          const gain = audioCtxRef.current.createGain();
          osc.frequency.value = 1;
          gain.gain.value = 0.00001; // Sub-audible keep-alive for background tab continuity
          osc.connect(gain);
          gain.connect(audioCtxRef.current.destination);
          osc.start();
          keepAliveOscRef.current = osc;
        }
      } else if (keepAliveOscRef.current) {
        try {
          keepAliveOscRef.current.stop();
          keepAliveOscRef.current.disconnect();
        } catch {
          // ignore
        }
        keepAliveOscRef.current = null;
      }
    } catch {
      // ignore AudioContext restriction in headless/sandbox
    }
  }, []);

  const setupWebAudioGraph = useCallback((audioEl: HTMLAudioElement) => {
    try {
      if (filtersRef.current.length > 0) return;
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = audioCtxRef.current || new AudioCtx();
      audioCtxRef.current = ctx;

      const source = ctx.createMediaElementSource(audioEl);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 128;
      analyser.smoothingTimeConstant = 0.82;
      analyserRef.current = analyser;

      const filters = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = ctx.createBiquadFilter();
        filter.type =
          idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.1;
        filter.gain.value = eqGains[idx] ?? 0;
        return filter;
      });
      filtersRef.current = filters;

      let prevNode: AudioNode = source;
      for (const filter of filters) {
        prevNode.connect(filter);
        prevNode = filter;
      }
      prevNode.connect(analyser);
      analyser.connect(ctx.destination);
    } catch {
      // Fall back to direct HTMLAudioElement output without graph
    }
  }, [eqGains]);

  const stopAllEngines = useCallback(() => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.removeAttribute('src');
      audioRef.current.load();
    }
  }, []);

  // Sync queue and stop active playback when switching user profiles
  useEffect(() => {
    if (prevUserIdRef.current !== activeUserId) {
      prevUserIdRef.current = activeUserId;
      autoMixRequestIdRef.current += 1;
      stopAllEngines();
      ensureKeepAliveAudio(false);
      setQueue(initialQueue);
      setCurrentIndex(initialIndex);
      setIsPlaying(false);
      setIsBuffering(false);
      setCurrentTime(0);
      setDuration(0);
      setAutoMixSeedTitle(null);
      setIsAutoMixLoading(false);
    }
  }, [activeUserId, ensureKeepAliveAudio, initialIndex, initialQueue, stopAllEngines]);

  const handleTrackEndedRef = useRef<() => void>(() => {});

  const loadAndPlayTrack = useCallback(
    async (track: Track, startAt = 0, playedAs?: 'song' | 'playlist') => {
      setPlayerError(null);
      setCurrentTime(startAt);
      setDuration(track.duration ?? 0);
      onTrackPlayedRef.current?.(track, playedAs);

      // Keep background audio alive during load/playback (mobile-safe)
      ensureKeepAliveAudio(true);

      const audio = audioRef.current;
      if (!audio) return;

      // Revoke previous cached blob URL for this track if it exists
      const prevUrl = cachedBlobUrlsRef.current[track.id];
      if (prevUrl) {
        try {
          URL.revokeObjectURL(prevUrl);
        } catch {
          // ignore
        }
        delete cachedBlobUrlsRef.current[track.id];
      }

      // Set playing state immediately so notification bar shows track right away.
      setEngineMode('audio');
      setIsPlaying(true);
      setIsBuffering(true);
      setupWebAudioGraph(audio);

      audio.loop = false;
      audio.volume = isMutedRef.current ? 0 : volumeRef.current / 100;
      audio.playbackRate = playbackRateRef.current;

      // Phase 1: Check local cache — if cached, play immediately from IndexedDB blob.
      // Jika gagal memuat cache (blob rusak/ERR_REQUEST_RANGE_NOT_SATISFIABLE),
      // hapus entri cache yang bermuatan dan lanjutkan ke Phase 2 untuk memuat ulang dari server.
      let cacheLoadFailed = false;
      const cached = await getCachedTrack(track.id);
      if (cached) {
        if (!cached.blob || cached.blob.size === 0) {
          cacheLoadFailed = true;
          try {
            await removeCachedTrack(track.id);
          } catch {
            // ignore
          }
        } else {
          const blobUrl = URL.createObjectURL(cached.blob);
          cachedBlobUrlsRef.current[track.id] = blobUrl;
          audio.src = blobUrl;
          if (startAt > 0) {
            audio.currentTime = startAt;
          }

          await updateLastPlayed(track.id);

          try {
            await audio.play();
            setIsPlaying(true);
            setIsBuffering(false);
            setDuration(track.duration ?? 0);
            return;
          } catch {
            cacheLoadFailed = true;
            audio.pause();
            audio.removeAttribute('src');
            audio.load();
            try {
              URL.revokeObjectURL(blobUrl);
            } catch {
              // ignore
            }
            delete cachedBlobUrlsRef.current[track.id];
            try {
              await removeCachedTrack(track.id);
            } catch {
              // ignore
            }
          }
        }
      }

      // Phase 2: Not cached (or cache load failed) — fetch stream info, download to local cache, then play.
      try {
        const res = await fetch(`/api/stream-info/${encodeURIComponent(track.id)}`);
        const info = (await res.json()) as StreamInfoResponse;
        setHasCookies(Boolean(info.hasCookies));
        setStreamReason(info.reason || null);

        if (!info.audioUrl || info.engine !== 'audio') {
          audio.pause();
          audio.removeAttribute('src');
          audio.load();
          setIsBuffering(false);
          setIsPlaying(false);
          setPlayerError('Direct audio stream unavailable. Coba putar ulang atau periksa cookies di Settings.');
          return;
        }

        // Download to local cache first, then play from blob (no server stream on play).
        await fetchAndCacheTrack(track.id, info.audioUrl, track.title);

        const entry = await getCachedTrack(track.id);
        if (entry) {
          const blobUrl = URL.createObjectURL(entry.blob);
          cachedBlobUrlsRef.current[track.id] = blobUrl;
          audio.src = blobUrl;
          if (startAt > 0) {
            audio.currentTime = startAt;
          }

          await updateLastPlayed(track.id);

          try {
            await audio.play();
            setIsPlaying(true);
            setIsBuffering(false);
            setDuration(track.duration ?? 0);
          } catch {
            setIsBuffering(false);
            setIsPlaying(false);
            setPlayerError('Gagal memutar track yang diunduh. Coba lagi.');
          }
        } else {
          setIsBuffering(false);
          setIsPlaying(false);
          setPlayerError('Gagal menyimpan track ke cache lokal.');
        }
      } catch (err) {
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        setIsBuffering(false);
        setIsPlaying(false);
        setPlayerError(err instanceof Error ? err.message : 'Unable to start playback');
      }
    },
    [ensureKeepAliveAudio, setupWebAudioGraph]
  );

  const playAtIndex = useCallback(
    (index: number) => {
      const q = queueRef.current;
      if (index < 0 || index >= q.length) return;
      setCurrentIndex(index);
      void loadAndPlayTrack(q[index], 0);
    },
    [loadAndPlayTrack]
  );

  const fetchAndAppendAutoMix = useCallback(
    async (
      seedTrack: Track,
      replaceUpcoming: boolean,
      historyTracks: Track[] = [],
      limit = 19
    ) => {
      const reqId = ++autoMixRequestIdRef.current;
      setIsAutoMixLoading(true);

      let effectiveSeed = seedTrack;
      for (let i = historyTracks.length - 1; i >= 0; i--) {
        if (historyTracks[i].id !== seedTrack.id) {
          effectiveSeed = historyTracks[i];
          break;
        }
      }
      setAutoMixSeedTitle(effectiveSeed.title);

      const excludeIds = new Set(historyTracks.map((t) => t.id));
      excludeIds.add(seedTrack.id);

      try {
        const res = await fetch(
          `/api/related?videoId=${encodeURIComponent(effectiveSeed.id)}&title=${encodeURIComponent(
            effectiveSeed.title
          )}&artist=${encodeURIComponent(effectiveSeed.artist)}&limit=${limit}`
        );
        if (!res.ok) return;
        const data = (await res.json()) as { tracks?: Track[] };
        if (reqId !== autoMixRequestIdRef.current) return;
        const related = Array.isArray(data.tracks) ? data.tracks : [];
        if (related.length === 0) return;

        setQueue((prev) => {
          if (replaceUpcoming) {
            const idx = currentIndexRef.current;
            const head = idx >= 0 && idx < prev.length ? prev.slice(0, idx + 1) : [effectiveSeed];
            const seen = new Set(head.map((t) => t.id));
            const fresh = related.filter((t) => !seen.has(t.id));
            return [...head, ...fresh];
          }
          const seen = new Set([...prev.map((t) => t.id), ...excludeIds]);
          const fresh = related.filter((t) => !seen.has(t.id));
          return [...prev, ...fresh];
        });
      } catch {
      } finally {
        if (reqId === autoMixRequestIdRef.current) {
          setIsAutoMixLoading(false);
        }
      }
    },
    []
  );

  const nextTrack = useCallback(() => {
    const q = queueRef.current;
    if (q.length === 0) return;
    const idx = currentIndexRef.current;
    if (idx + 1 < q.length) {
      playAtIndex(idx + 1);
    } else if (repeatModeRef.current === 'all') {
      playAtIndex(0);
    } else if (autoMixEnabledRef.current && currentTrackRef.current) {
      const seed = currentTrackRef.current;
      void (async () => {
        await fetchAndAppendAutoMix(seed, false, playHistoryRef.current);
        const updatedQ = queueRef.current;
        if (idx + 1 < updatedQ.length) {
          playAtIndex(idx + 1);
        } else {
          setIsPlaying(false);
          ensureKeepAliveAudio(false);
        }
      })();
    } else {
      setIsPlaying(false);
      ensureKeepAliveAudio(false);
    }
  }, [ensureKeepAliveAudio, fetchAndAppendAutoMix, playAtIndex]);

  const prevTrack = useCallback(() => {
    const q = queueRef.current;
    if (q.length === 0) return;

    if (currentTime > 4) {
      if (engineModeRef.current === 'audio' && audioRef.current) {
        audioRef.current.currentTime = 0;
      }
      setCurrentTime(0);
      return;
    }

    const idx = currentIndexRef.current;
    if (idx - 1 >= 0) {
      playAtIndex(idx - 1);
    } else if (repeatModeRef.current === 'all') {
      playAtIndex(q.length - 1);
    }
    }, [currentTime, playAtIndex]);

  // Warm the stream cache for the next & previous tracks so playback starts
  // instantly when the user clicks next or previous (no yt-dlp wait on click).
  const prefetchAdjacentTracks = useCallback(() => {
    const q = queueRef.current;
    const idx = currentIndexRef.current;
    if (q.length === 0 || idx < 0) return;

    const videoIds: string[] = [];
    const nextIdx = idx + 1;
    const prevIdx = idx - 1;
    if (nextIdx < q.length) videoIds.push(q[nextIdx].id);
    if (prevIdx >= 0) videoIds.push(q[prevIdx].id);
    if (videoIds.length === 0) return;

    void (async () => {
      try {
        await fetch('/api/stream-info/prefetch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ videoIds }),
        });
      } catch {
        // Prefetch is best-effort; ignore failures.
      }
    })();
  }, []);

  // Re-warm adjacent tracks whenever the queue or current position changes
  // (track loaded, next/prev clicked, auto-mix appended, queue reordered).
  useEffect(() => {
    void prefetchAdjacentTracks();
  }, [queue, currentIndex, prefetchAdjacentTracks]);

  // Auto-download up to 50 tracks from the active queue into local cache.
  // Skips tracks already cached. Stops previous download when queue changes.
  useEffect(() => {
    // Cancel any in-flight auto-download
    if (autoDownloadAbortRef.current) {
      autoDownloadAbortRef.current.abort();
    }
    autoDownloadAbortRef.current = new AbortController();
    const signal = autoDownloadAbortRef.current.signal;

    void (async () => {
      const q = queueRef.current;
      if (q.length === 0) return;

      // Collect up to AUTO_DOWNLOAD_LIMIT tracks not yet cached
      const toCache: Track[] = [];
      for (const track of q) {
        if (toCache.length >= AUTO_DOWNLOAD_LIMIT) break;
        try {
          if (await isCached(track.id)) continue;
        } catch {
          // If cache check fails, skip caching for this track
          continue;
        }
        toCache.push(track);
      }

      if (toCache.length === 0) return;

      for (const track of toCache) {
        if (signal.aborted) break;
        try {
          const res = await fetch(`/api/stream-info/${encodeURIComponent(track.id)}`);
          const info = (await res.json()) as StreamInfoResponse;
          if (!info.audioUrl || info.engine !== 'audio') continue;

          await fetchAndCacheTrack(track.id, info.audioUrl, track.title, signal);
        } catch {
          // Best-effort; ignore individual track cache failures
        }
      }
    })();

    return () => {
      if (autoDownloadAbortRef.current) {
        autoDownloadAbortRef.current.abort();
      }
    };
  }, [queue]);

  // Revoke all cached blob URLs on unmount to free memory
  useEffect(() => {
    return () => {
      for (const url of Object.values(cachedBlobUrlsRef.current)) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // ignore
        }
      }
      cachedBlobUrlsRef.current = {};
    };
  }, []);

  handleTrackEndedRef.current = () => {
    if (sleepModeRef.current === 'track') {
      setSleepMode('off');
      setSleepSecondsLeft(null);
      setIsPlaying(false);
      ensureKeepAliveAudio(false);
      return;
    }

    if (repeatModeRef.current === 'one' && currentTrackRef.current) {
      if (engineModeRef.current === 'audio' && audioRef.current) {
        audioRef.current.currentTime = 0;
        audioRef.current.play().catch(() => {});
      }
      return;
    }

    nextTrack();
  };

  // Initialize hidden HTMLAudioElement once
  useEffect(() => {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audioRef.current = audio;

    const onTimeUpdate = () => {
      if (engineModeRef.current !== 'audio') return;
      setCurrentTime(audio.currentTime || 0);
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const onPlay = () => {
      if (engineModeRef.current !== 'audio') return;
      setIsPlaying(true);
      setIsBuffering(false);
    };
    const onPause = () => {
      if (engineModeRef.current !== 'audio') return;
      setIsPlaying(false);
    };
    const onWaiting = () => {
      if (engineModeRef.current !== 'audio') return;
      setIsBuffering(true);
    };
    const onCanPlay = () => {
      if (engineModeRef.current !== 'audio') return;
      setIsBuffering(false);
    };
    const onEnded = () => {
      if (engineModeRef.current !== 'audio') return;
      handleTrackEndedRef.current();
    };
    const onError = () => {
      if (engineModeRef.current !== 'audio') return;
      setIsBuffering(false);
      setIsPlaying(false);
      if (currentTrackRef.current) {
        void loadAndPlayTrack(currentTrackRef.current, 0);
      }
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);

    return () => {
      audio.pause();
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
    };
  }, []);

  // Warm up AudioContext on app open so placeholder is immediately ready on play/next/prev.
  useEffect(() => {
    ensureKeepAliveAudio(true);
    return () => {
      ensureKeepAliveAudio(false);
    };
  }, [ensureKeepAliveAudio]);

  // Resume playback when page returns to foreground (mobile background play continuity)
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        if (engineModeRef.current === 'audio' && audioRef.current && audioRef.current.paused && isPlaying) {
          audioRef.current.play().catch(() => {});
        }
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isPlaying]);

  const togglePlayPause = useCallback(() => {
    if (!currentTrackRef.current) {
      if (queueRef.current.length > 0) {
        playAtIndex(0);
      }
      return;
    }

    if (engineModeRef.current === 'audio' && audioRef.current) {
      if (audioRef.current.paused) {
        if (!audioRef.current.src) {
          void loadAndPlayTrack(currentTrackRef.current, currentTime);
          return;
        }
        audioRef.current.play().catch(() => {});
        ensureKeepAliveAudio(true);
      } else {
        audioRef.current.pause();
        ensureKeepAliveAudio(false);
      }
      return;
    }

    void loadAndPlayTrack(currentTrackRef.current, currentTime);
  }, [currentTime, ensureKeepAliveAudio, loadAndPlayTrack, playAtIndex]);

  const seekTo = useCallback((seconds: number) => {
    const clamped = Math.max(0, seconds);
    setCurrentTime(clamped);
    if (engineModeRef.current === 'audio' && audioRef.current) {
      audioRef.current.currentTime = clamped;
    }
  }, []);

  const setVolume = useCallback((val: number) => {
    const clamped = Math.min(100, Math.max(0, val));
    setVolumeState(clamped);
    if (clamped > 0) setIsMuted(false);

    if (audioRef.current) {
      audioRef.current.volume = clamped / 100;
    }
    onVolumeChange?.(clamped);
  }, [onVolumeChange]);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (audioRef.current) {
        audioRef.current.volume = next ? 0 : volumeRef.current / 100;
      }
      return next;
    });
  }, []);

  const setPlaybackRate = useCallback((rate: number) => {
    setPlaybackRateState(rate);
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
  }, []);

  // Queue Actions
  const playTrackNow = useCallback(
    (track: Track, replacePlaylist = false) => {
      if (replacePlaylist) {
        setIsShuffled(false);
        setQueue([track]);
        setCurrentIndex(0);
        void loadAndPlayTrack(track, 0, 'song');
        void fetchAndAppendAutoMix(track, true);
        return;
      }
      const existingIdx = queueRef.current.findIndex((t) => t.id === track.id);
      if (existingIdx !== -1) {
        setCurrentIndex(existingIdx);
        void loadAndPlayTrack(queueRef.current[existingIdx], 0);
        return;
      }
      // Insert right after the current track so the existing queue is preserved.
      // Never wipe/replace the entire playlist here (that is startRelatedMix's job).
      const insertAt = Math.max(0, currentIndexRef.current + 1);
      const nextQueue = [
        ...queueRef.current.slice(0, insertAt),
        track,
        ...queueRef.current.slice(insertAt),
      ];
      setQueue(nextQueue);
      setCurrentIndex(insertAt);
      void loadAndPlayTrack(track, 0, 'song');
    },
    [loadAndPlayTrack, fetchAndAppendAutoMix]
  );

  const startRelatedMix = useCallback(
    (track: Track) => {
      setIsShuffled(false);
      setQueue([track]);
      setCurrentIndex(0);
      void loadAndPlayTrack(track, 0, 'song');
      void fetchAndAppendAutoMix(track, true);
    },
    [fetchAndAppendAutoMix, loadAndPlayTrack]
  );

  const playTrackList = useCallback(
    (tracks: Track[], startIndex = 0, shuffleStart = false) => {
      if (tracks.length === 0) return;
      autoMixRequestIdRef.current += 1;
      setAutoMixSeedTitle(null);
      setIsAutoMixLoading(false);

      let ordered: Track[] = tracks.map((t) => ({ ...t, playedAs: 'playlist' as const }));
      let targetIdx = Math.min(Math.max(0, startIndex), ordered.length - 1);

      if (shuffleStart) {
        ordered = shuffleTracks(ordered);
        targetIdx = 0;
        setIsShuffled(true);
      } else {
        setIsShuffled(false);
      }

      setQueue(ordered);
      setCurrentIndex(targetIdx);
      void loadAndPlayTrack(ordered[targetIdx], 0, 'playlist');

      // If it's a single-track list and Auto-Mix is enabled, expand into a related mix
      if (ordered.length === 1 && autoMixEnabledRef.current) {
        void fetchAndAppendAutoMix(ordered[0], true);
      }
    },
    [fetchAndAppendAutoMix, loadAndPlayTrack]
  );

  const addToQueue = useCallback((tracks: Track | Track[]) => {
    const incoming = Array.isArray(tracks) ? tracks : [tracks];
    if (incoming.length === 0) return;
    setQueue((prev) => {
      const existingIds = new Set(prev.map((t) => t.id));
      const fresh = incoming.filter((t) => !existingIds.has(t.id));
      return [...prev, ...fresh];
    });
  }, []);

  const playNextInQueue = useCallback((track: Track) => {
    setQueue((prev) => {
      const filtered = prev.filter((t) => t.id !== track.id);
      const insertAt = Math.max(0, currentIndexRef.current + 1);
      const next = [...filtered];
      next.splice(insertAt, 0, track);
      return next;
    });
  }, []);

  const removeFromQueue = useCallback(
    (index: number) => {
      setQueue((prev) => {
        if (index < 0 || index >= prev.length) return prev;
        const next = [...prev];
        next.splice(index, 1);

        if (next.length === 0) {
          stopAllEngines();
          setCurrentIndex(-1);
          setIsPlaying(false);
          return next;
        }

        if (index < currentIndexRef.current) {
          setCurrentIndex((ci) => Math.max(0, ci - 1));
        } else if (index === currentIndexRef.current) {
          const nextIdx = Math.min(index, next.length - 1);
          setCurrentIndex(nextIdx);
          void loadAndPlayTrack(next[nextIdx], 0);
        }
        return next;
      });
    },
    [loadAndPlayTrack, stopAllEngines]
  );

  const moveQueueItem = useCallback((from: number, to: number) => {
    setQueue((prev) => {
      const next = moveTrackInQueue(prev, from, to);
      const curId = currentTrackRef.current?.id;
      if (curId) {
        const newIdx = next.findIndex((t) => t.id === curId);
        if (newIdx !== -1) setCurrentIndex(newIdx);
      }
      return next;
    });
  }, []);

  const clearQueue = useCallback(() => {
    stopAllEngines();
    // Revoke all cached blob URLs to free memory
    for (const url of Object.values(cachedBlobUrlsRef.current)) {
      try {
        URL.revokeObjectURL(url);
      } catch {
        // ignore
      }
    }
    cachedBlobUrlsRef.current = {};
    setQueue([]);
    setCurrentIndex(-1);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    ensureKeepAliveAudio(false);
  }, [ensureKeepAliveAudio, stopAllEngines]);

  const generateRelated = useCallback(() => {
    if (!currentTrackRef.current) return;
    void fetchAndAppendAutoMix(currentTrackRef.current, false, playHistoryRef.current);
  }, [fetchAndAppendAutoMix]);

  const toggleShuffle = useCallback(() => {
    setIsShuffled((prev) => {
      const next = !prev;
      if (next && queueRef.current.length > 1) {
        const curId = currentTrackRef.current?.id;
        const shuffled = shuffleTracks(queueRef.current, curId);
        setQueue(shuffled);
        if (curId) setCurrentIndex(0);
      }
      return next;
    });
  }, []);

  const cycleRepeat = useCallback(() => {
    setRepeatMode((prev) => (prev === 'off' ? 'all' : prev === 'all' ? 'one' : 'off'));
  }, []);

  // Media Session API for OS Lock Screen, Background Play & Hardware Media Keys
  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack) return;

    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: 'YTM Player',
        artwork: [
          { src: currentTrack.thumbnail, sizes: '480x360', type: 'image/jpeg' },
        ],
      });
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
    } catch {
      // ignore unsupported MediaMetadata fields
    }
  }, [currentTrack, isPlaying]);

  useEffect(() => {
    if (!('mediaSession' in navigator)) return;

    const handlers: Array<[MediaSessionAction, MediaSessionActionHandler]> = [
      ['play', () => togglePlayPause()],
      ['pause', () => togglePlayPause()],
      ['previoustrack', () => prevTrack()],
      ['nexttrack', () => nextTrack()],
      ['seekbackward', (details) => seekTo(currentTime - (details.seekOffset ?? 10))],
      ['seekforward', (details) => seekTo(currentTime + (details.seekOffset ?? 10))],
      ['seekto', (details) => { if (typeof details.seekTime === 'number') seekTo(details.seekTime); }],
    ];

    for (const [action, handler] of handlers) {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch {
        // unsupported action in browser
      }
    }

    return () => {
      for (const [action] of handlers) {
        try {
          navigator.mediaSession.setActionHandler(action, null);
        } catch {
          // ignore
        }
      }
    };
  }, [currentTime, nextTrack, prevTrack, seekTo, togglePlayPause]);

  useEffect(() => {
    if (!('mediaSession' in navigator) || !currentTrack || duration <= 0 || currentTrack.isLive) {
      return;
    }
    try {
      navigator.mediaSession.setPositionState({
        duration,
        playbackRate,
        position: Math.min(currentTime, duration),
      });
    } catch {
      // ignore
    }
  }, [currentTime, currentTrack, duration, playbackRate]);

  // Screen Wake Lock Toggle for uninterrupted Background Play
  const toggleWakeLock = useCallback(async () => {
    try {
      if (wakeLockSentinelRef.current) {
        await wakeLockSentinelRef.current.release();
        wakeLockSentinelRef.current = null;
        setWakeLockActive(false);
        return;
      }
      const nav = navigator as unknown as {
        wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void>; addEventListener: (e: string, fn: () => void) => void }> };
      };
      if (nav.wakeLock) {
        const sentinel = await nav.wakeLock.request('screen');
        sentinel.addEventListener('release', () => {
          wakeLockSentinelRef.current = null;
          setWakeLockActive(false);
        });
        wakeLockSentinelRef.current = sentinel;
        setWakeLockActive(true);
      }
    } catch {
      setWakeLockActive(false);
    }
  }, []);

  // Sleep Timer Countdown
  const selectSleepTimer = useCallback((mode: SleepTimerMode) => {
    setSleepMode(mode);
    if (mode === 'off' || mode === 'track') {
      setSleepSecondsLeft(null);
    } else {
      setSleepSecondsLeft(Number(mode) * 60);
    }
  }, []);

  useEffect(() => {
    if (sleepMode === 'off' || sleepMode === 'track') return;
    const interval = window.setInterval(() => {
      setSleepSecondsLeft((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          // Sleep timer expired -> pause playback
          if (engineModeRef.current === 'audio' && audioRef.current) {
            audioRef.current.pause();
          }
          setIsPlaying(false);
          setSleepMode('off');
          ensureKeepAliveAudio(false);
          return null;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [ensureKeepAliveAudio, sleepMode]);

  return {
    queue,
    currentIndex,
    currentTrack,
    isPlaying,
    isBuffering,
    currentTime,
    duration,
    volume,
    isMuted,
    playbackRate,
    repeatMode,
    isShuffled,
    engineMode,
    streamReason,
    hasCookies,
    playerError,
    eqGains,
    setEqGains,
    wakeLockActive,
    sleepMode,
    sleepSecondsLeft,
    analyserRef,
    isAutoMixLoading,
    autoMixSeedTitle,
    playTrackNow,
    startRelatedMix,
    playTrackList,
    playAtIndex,
    addToQueue,
    playNextInQueue,
    removeFromQueue,
    moveQueueItem,
    clearQueue,
    generateRelated,
    togglePlayPause,
    nextTrack,
    prevTrack,
    seekTo,
    setVolume,
    toggleMute,
    setPlaybackRate,
    toggleShuffle,
    cycleRepeat,
    toggleWakeLock,
    selectSleepTimer,
    setHasCookies,
  };
}
