import { useCallback, useEffect, useRef, useState } from 'react';
import {
  EQ_FREQUENCIES,
  EQ_PRESETS,
  type PlaybackEngineMode,
  type RepeatMode,
  type StageMode,
  type StreamInfoResponse,
  type Track,
} from '../shared/types';
import { moveTrackInQueue, shuffleTracks } from '../utils/youtubeUrl';

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          videoId?: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: (event: { target: YTPlayerInstance }) => void;
            onStateChange?: (event: { data: number; target: YTPlayerInstance }) => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState: {
        UNSTARTED: number;
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
        CUED: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface YTPlayerInstance {
  loadVideoById: (videoId: string, startSeconds?: number) => void;
  cueVideoById: (videoId: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

export type SleepTimerMode = 'off' | '15' | '30' | '60' | 'track';

const EQ_STORAGE_KEY = 'ytm_player_eq_v1';
const VOLUME_STORAGE_KEY = 'ytm_player_volume_v1';

let ytApiPromise: Promise<void> | null = null;
function loadYouTubeIframeApi(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.YT?.Player) return Promise.resolve();
  if (ytApiPromise) return ytApiPromise;

  ytApiPromise = new Promise<void>((resolve) => {
    const prevCallback = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.();
      resolve();
    };
    const existing = document.querySelector('script[src="https://www.youtube.com/iframe_api"]');
    if (!existing) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      document.head.appendChild(script);
    }
  });

  return ytApiPromise;
}

export interface UseAudioPlayerOptions {
  activeUserId: string;
  initialQueue: Track[];
  initialIndex: number;
  autoMixEnabled: boolean;
  onTrackPlayed?: (track: Track) => void;
  onQueueSync?: (queue: Track[], currentIndex: number) => void;
}

export function useAudioPlayer({
  activeUserId,
  initialQueue,
  initialIndex,
  autoMixEnabled,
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
    try {
      const saved = Number(localStorage.getItem(VOLUME_STORAGE_KEY));
      if (Number.isFinite(saved) && saved >= 0 && saved <= 100) return saved;
    } catch {
      // ignore
    }
    return 82;
  });
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState(1);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [isShuffled, setIsShuffled] = useState(false);
  const [engineMode, setEngineMode] = useState<PlaybackEngineMode>('iframe');
  const [stageMode, setStageMode] = useState<StageMode>('audio');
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
  const ytContainerRef = useRef<HTMLDivElement | null>(null);
  const ytPlayerRef = useRef<YTPlayerInstance | null>(null);
  const ytReadyRef = useRef(false);
  const pendingYtLoadRef = useRef<{ videoId: string; startAt?: number; autoPlay: boolean } | null>(
    null
  );

  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const filtersRef = useRef<BiquadFilterNode[]>([]);
  const keepAliveOscRef = useRef<OscillatorNode | null>(null);
  const wakeLockSentinelRef = useRef<{ release: () => Promise<void> } | null>(null);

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
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.pauseVideo();
      } catch {
        // ignore
      }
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
    async (track: Track, startAt = 0, forceVideoStage = false) => {
      setPlayerError(null);
      setIsBuffering(true);
      setCurrentTime(startAt);
      setDuration(track.duration ?? 0);
      onTrackPlayedRef.current?.(track);

      try {
        const res = await fetch(`/api/stream-info/${encodeURIComponent(track.id)}`);
        const info = (await res.json()) as StreamInfoResponse;
        setHasCookies(Boolean(info.hasCookies));
        setStreamReason(info.reason || null);

        const useDirectAudio =
          info.engine === 'audio' && info.audioUrl && !forceVideoStage && stageMode !== 'video';

        if (useDirectAudio && info.audioUrl && audioRef.current) {
          if (ytPlayerRef.current && ytReadyRef.current) {
            try {
              ytPlayerRef.current.pauseVideo();
            } catch {
              // ignore
            }
          }
          setEngineMode('audio');
          setupWebAudioGraph(audioRef.current);
          audioRef.current.src = info.audioUrl;
          audioRef.current.volume = isMutedRef.current ? 0 : volumeRef.current / 100;
          audioRef.current.playbackRate = playbackRateRef.current;
          if (startAt > 0) {
            audioRef.current.currentTime = startAt;
          }
          await audioRef.current.play();
          setIsPlaying(true);
          setIsBuffering(false);
          ensureKeepAliveAudio(true);
          return;
        }

        // Seamless YouTube IFrame Player Engine
        if (audioRef.current) {
          audioRef.current.pause();
        }
        setEngineMode('iframe');
        await loadYouTubeIframeApi();

        if (ytPlayerRef.current && ytReadyRef.current) {
          ytPlayerRef.current.loadVideoById(track.id, startAt);
          ytPlayerRef.current.setVolume(volumeRef.current);
          if (isMutedRef.current) ytPlayerRef.current.mute();
          else ytPlayerRef.current.unMute();
          ytPlayerRef.current.setPlaybackRate(playbackRateRef.current);
          ytPlayerRef.current.playVideo();
          ensureKeepAliveAudio(true);
        } else {
          pendingYtLoadRef.current = { videoId: track.id, startAt, autoPlay: true };
        }
      } catch (err) {
        setIsBuffering(false);
        setIsPlaying(false);
        setPlayerError(err instanceof Error ? err.message : 'Unable to start playback');
      }
    },
    [ensureKeepAliveAudio, setupWebAudioGraph, stageMode]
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

  const fetchAndAppendAutoMix = useCallback(async (seedTrack: Track, replaceUpcoming: boolean) => {
    const reqId = ++autoMixRequestIdRef.current;
    setIsAutoMixLoading(true);
    setAutoMixSeedTitle(seedTrack.title);
    try {
      const res = await fetch(
        `/api/related?videoId=${encodeURIComponent(seedTrack.id)}&title=${encodeURIComponent(
          seedTrack.title
        )}&artist=${encodeURIComponent(seedTrack.artist)}&limit=12`
      );
      if (!res.ok) return;
      const data = (await res.json()) as { tracks?: Track[] };
      if (reqId !== autoMixRequestIdRef.current) return;
      const related = Array.isArray(data.tracks) ? data.tracks : [];
      if (related.length === 0) return;

      setQueue((prev) => {
        if (replaceUpcoming) {
          const idx = currentIndexRef.current;
          const head = idx >= 0 && idx < prev.length ? prev.slice(0, idx + 1) : [seedTrack];
          const seen = new Set(head.map((t) => t.id));
          const fresh = related.filter((t) => !seen.has(t.id));
          return [...head, ...fresh];
        }
        const seen = new Set(prev.map((t) => t.id));
        const fresh = related.filter((t) => !seen.has(t.id));
        return [...prev, ...fresh];
      });
    } catch {
      // Keep current queue on network error
    } finally {
      if (reqId === autoMixRequestIdRef.current) {
        setIsAutoMixLoading(false);
      }
    }
  }, []);

  const nextTrack = useCallback(() => {
    const q = queueRef.current;
    if (q.length === 0) return;
    const idx = currentIndexRef.current;
    if (idx + 1 < q.length) {
      playAtIndex(idx + 1);
    } else if (repeatModeRef.current === 'all') {
      playAtIndex(0);
    } else if (autoMixEnabledRef.current && currentTrackRef.current) {
      // Seamless endless Auto-Mix when reaching end of queue
      const seed = currentTrackRef.current;
      void (async () => {
        await fetchAndAppendAutoMix(seed, false);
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
      } else if (ytPlayerRef.current && ytReadyRef.current) {
        ytPlayerRef.current.seekTo(0, true);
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
      } else if (ytPlayerRef.current && ytReadyRef.current) {
        ytPlayerRef.current.seekTo(0, true);
        ytPlayerRef.current.playVideo();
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
        void loadAndPlayTrack(currentTrackRef.current, 0, true);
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

  // Initialize YouTube IFrame Player inside ytContainerRef when mounted
  useEffect(() => {
    let cancelled = false;
    loadYouTubeIframeApi().then(() => {
      if (cancelled || !ytContainerRef.current || ytPlayerRef.current || !window.YT?.Player) return;

      ytPlayerRef.current = new window.YT.Player(ytContainerRef.current, {
        playerVars: {
          autoplay: 0,
          controls: 1,
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          enablejsapi: 1,
          origin: window.location.origin,
        },
        events: {
          onReady: (event) => {
            ytReadyRef.current = true;
            event.target.setVolume(volumeRef.current);
            if (isMutedRef.current) event.target.mute();
            if (pendingYtLoadRef.current) {
              const { videoId, startAt, autoPlay } = pendingYtLoadRef.current;
              pendingYtLoadRef.current = null;
              if (autoPlay) {
                event.target.loadVideoById(videoId, startAt || 0);
                event.target.playVideo();
              } else {
                event.target.cueVideoById(videoId);
              }
            }
          },
          onStateChange: (event) => {
            if (engineModeRef.current !== 'iframe') return;
            const PS = window.YT?.PlayerState;
            if (!PS) return;
            if (event.data === PS.PLAYING) {
              setIsPlaying(true);
              setIsBuffering(false);
              const dur = event.target.getDuration();
              if (dur > 0) setDuration(dur);
            } else if (event.data === PS.PAUSED) {
              setIsPlaying(false);
              setIsBuffering(false);
            } else if (event.data === PS.BUFFERING) {
              setIsBuffering(true);
            } else if (event.data === PS.ENDED) {
              setIsBuffering(false);
              handleTrackEndedRef.current();
            }
          },
          onError: () => {
            if (engineModeRef.current !== 'iframe') return;
            setIsBuffering(false);
            setIsPlaying(false);
            setPlayerError('This track is restricted from embedded playback on YouTube.');
          },
        },
      });
    });

    return () => {
      cancelled = true;
    };
  }, []);

  // Poll YouTube IFrame progress when active
  useEffect(() => {
    if (engineMode !== 'iframe' || !isPlaying) return;
    const timer = window.setInterval(() => {
      if (ytPlayerRef.current && ytReadyRef.current) {
        try {
          const t = ytPlayerRef.current.getCurrentTime();
          const d = ytPlayerRef.current.getDuration();
          if (Number.isFinite(t)) setCurrentTime(t);
          if (Number.isFinite(d) && d > 0) setDuration(d);
        } catch {
          // ignore
        }
      }
    }, 350);
    return () => window.clearInterval(timer);
  }, [engineMode, isPlaying]);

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

    if (ytPlayerRef.current && ytReadyRef.current) {
      const state = ytPlayerRef.current.getPlayerState();
      const PS = window.YT?.PlayerState;
      if (PS && (state === PS.PLAYING || state === PS.BUFFERING)) {
        ytPlayerRef.current.pauseVideo();
        setIsPlaying(false);
        ensureKeepAliveAudio(false);
      } else {
        ytPlayerRef.current.playVideo();
        setIsPlaying(true);
        ensureKeepAliveAudio(true);
      }
    } else {
      void loadAndPlayTrack(currentTrackRef.current, currentTime);
    }
  }, [currentTime, ensureKeepAliveAudio, loadAndPlayTrack, playAtIndex]);

  const seekTo = useCallback((seconds: number) => {
    const clamped = Math.max(0, seconds);
    setCurrentTime(clamped);
    if (engineModeRef.current === 'audio' && audioRef.current) {
      audioRef.current.currentTime = clamped;
    } else if (ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.seekTo(clamped, true);
    }
  }, []);

  const setVolume = useCallback((val: number) => {
    const clamped = Math.min(100, Math.max(0, val));
    setVolumeState(clamped);
    if (clamped > 0) setIsMuted(false);

    if (audioRef.current) {
      audioRef.current.volume = clamped / 100;
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      ytPlayerRef.current.setVolume(clamped);
      if (clamped > 0) ytPlayerRef.current.unMute();
    }
  }, []);

  const toggleMute = useCallback(() => {
    setIsMuted((prev) => {
      const next = !prev;
      if (audioRef.current) {
        audioRef.current.volume = next ? 0 : volumeRef.current / 100;
      }
      if (ytPlayerRef.current && ytReadyRef.current) {
        if (next) ytPlayerRef.current.mute();
        else ytPlayerRef.current.unMute();
      }
      return next;
    });
  }, []);

  const setPlaybackRate = useCallback((rate: number) => {
    setPlaybackRateState(rate);
    if (audioRef.current) {
      audioRef.current.playbackRate = rate;
    }
    if (ytPlayerRef.current && ytReadyRef.current) {
      try {
        ytPlayerRef.current.setPlaybackRate(rate);
      } catch {
        // ignore unsupported rate
      }
    }
  }, []);

  // Queue Actions
  const playTrackNow = useCallback(
    (track: Track) => {
      if (autoMixEnabledRef.current) {
        // Playing 1 song with Auto-Mix builds a fresh related radio queue automatically
        setIsShuffled(false);
        setQueue([track]);
        setCurrentIndex(0);
        void loadAndPlayTrack(track, 0);
        void fetchAndAppendAutoMix(track, true);
        return;
      }

      const existingIdx = queueRef.current.findIndex((t) => t.id === track.id);
      if (existingIdx !== -1) {
        setCurrentIndex(existingIdx);
        void loadAndPlayTrack(queueRef.current[existingIdx], 0);
        return;
      }
      const nextQueue =
        currentIndexRef.current >= 0
          ? [
              ...queueRef.current.slice(0, currentIndexRef.current + 1),
              track,
              ...queueRef.current.slice(currentIndexRef.current + 1),
            ]
          : [track];
      const nextIdx = currentIndexRef.current >= 0 ? currentIndexRef.current + 1 : 0;
      setQueue(nextQueue);
      setCurrentIndex(nextIdx);
      void loadAndPlayTrack(track, 0);
    },
    [fetchAndAppendAutoMix, loadAndPlayTrack]
  );

  const startRelatedMix = useCallback(
    (track: Track) => {
      setIsShuffled(false);
      setQueue([track]);
      setCurrentIndex(0);
      void loadAndPlayTrack(track, 0);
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

      let ordered = [...tracks];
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
      void loadAndPlayTrack(ordered[targetIdx], 0);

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
    setQueue([]);
    setCurrentIndex(-1);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    ensureKeepAliveAudio(false);
  }, [ensureKeepAliveAudio, stopAllEngines]);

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
          } else if (ytPlayerRef.current && ytReadyRef.current) {
            ytPlayerRef.current.pauseVideo();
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

  const switchStageMode = useCallback(
    (nextStage: StageMode) => {
      setStageMode(nextStage);
      if (nextStage === 'video' && engineModeRef.current === 'audio' && currentTrackRef.current) {
        void loadAndPlayTrack(currentTrackRef.current, currentTime, true);
      }
    },
    [currentTime, loadAndPlayTrack]
  );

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
    stageMode,
    streamReason,
    hasCookies,
    playerError,
    eqGains,
    setEqGains,
    wakeLockActive,
    sleepMode,
    sleepSecondsLeft,
    ytContainerRef,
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
    togglePlayPause,
    nextTrack,
    prevTrack,
    seekTo,
    setVolume,
    toggleMute,
    setPlaybackRate,
    toggleShuffle,
    cycleRepeat,
    switchStageMode,
    toggleWakeLock,
    selectSleepTimer,
    setHasCookies,
  };
}
