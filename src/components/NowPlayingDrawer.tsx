import { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  Download,
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  Mic2,
  Pause,
  Play,
  Radio,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { LyricsPayload, PlaybackEngineMode, RepeatMode, Track } from '../shared/types';
import { findActiveLyricIndex, formatDuration } from '../utils/youtubeUrl';
import { ArtworkImage } from './ArtworkImage';

interface NowPlayingDrawerProps {
  isOpen: boolean;
  track: Track | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  playbackRate: number;
  repeatMode: RepeatMode;
  isShuffled: boolean;
  isLiked: boolean;
  queue: Track[];
  currentIndex: number;
  analyserRef: React.MutableRefObject<AnalyserNode | null>;
  playerError: string | null;
  onClose: () => void;
  onTogglePlayPause: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (seconds: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onCyclePlaybackRate: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleLike: (track: Track) => void;
  onPlayAtIndex: (index: number) => void;
  onMoveItem: (from: number, to: number) => void;
  onRemoveItem: (index: number) => void;
  onGenerate: () => void;
}

export function NowPlayingDrawer({
  isOpen,
  track,
  isPlaying,
  currentTime,
  duration,
  volume,
  isMuted,
  playbackRate,
  repeatMode,
  isShuffled,
  isLiked,
  queue,
  currentIndex,
  analyserRef,
  playerError,
  onClose,
  onTogglePlayPause,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onCyclePlaybackRate,
  onToggleShuffle,
  onCycleRepeat,
  onToggleLike,
  onPlayAtIndex,
  onMoveItem,
  onRemoveItem,
  onGenerate,
}: NowPlayingDrawerProps) {
  const [lyrics, setLyrics] = useState<LyricsPayload>({ synced: [], plain: null });
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!track || !isOpen) return;
    let cancelled = false;
    setLyrics({ synced: [], plain: null });
    setLyricsLoading(true);
    fetch(
      `/api/lyrics?title=${encodeURIComponent(track.title)}&artist=${encodeURIComponent(
        track.artist
      )}`
    )
      .then((r) => r.json())
      .then((data: LyricsPayload) => {
        if (!cancelled) {
          setLyrics(data);
        }
      })
      .catch(() => {
        if (!cancelled) setLyrics({ synced: [], plain: null });
      })
      .finally(() => {
        if (!cancelled) setLyricsLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [track, isOpen]);

  const activeLyricIndex = findActiveLyricIndex(lyrics.synced, currentTime);

  useEffect(() => {
    if (!isOpen) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const freqData = new Uint8Array(64);
    let phase = 0;

    const renderFrame = () => {
      const width = canvas.width;
      const height = canvas.height;
      ctx.clearRect(0, 0, width, height);

      const barCount = 36;
      const gap = 4;
      const barWidth = (width - gap * (barCount - 1)) / barCount;

      if (isPlaying) {
        if (analyserRef.current) {
          analyserRef.current.getByteFrequencyData(freqData);
        }
      }

      phase += isPlaying ? 0.08 : 0.015;

      for (let i = 0; i < barCount; i++) {
        let ratio = 0.06;
        if (isPlaying) {
          if (analyserRef.current) {
            ratio = Math.max(0.08, freqData[i % freqData.length] / 255);
          } else {
            const wave1 = Math.sin(phase + i * 0.42) * 0.32;
            const wave2 = Math.cos(phase * 1.4 - i * 0.25) * 0.24;
            const envelope = 1 - Math.abs(i - barCount / 2) / (barCount * 0.75);
            ratio = Math.max(0.1, Math.min(0.95, (0.42 + wave1 + wave2) * envelope));
          }
        }
        const barHeight = Math.max(4, ratio * (height - 8));
        const x = i * (barWidth + gap);
        const y = height - barHeight;

        ctx.fillStyle = i % 3 === 0 ? '#FF2E4C' : 'rgba(244, 245, 247, 0.42)';
        ctx.beginPath();
        ctx.roundRect(x, y, barWidth, barHeight, 2);
        ctx.fill();
      }

      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);
    return () => window.cancelAnimationFrame(rafId);
  }, [analyserRef, isOpen, isPlaying]);

  if (!isOpen || !track) return null;

  const effectiveDuration = duration > 0 ? duration : track.duration || 0;
  const progressPct =
    effectiveDuration > 0 && !track.isLive
      ? Math.min(100, (currentTime / effectiveDuration) * 100)
      : 0;

  return (
    <section
      aria-label="Now Playing Stage"
      className="fixed inset-0 bottom-20 z-40 bg-[#0A0B0E] flex flex-col overflow-hidden"
    >
      <div className="h-14 px-4 sm:px-8 border-b border-white/[0.07] flex items-center justify-between gap-4 shrink-0">
        <button
          type="button"
          onClick={onClose}
          aria-label="Minimize Now Playing stage"
          className="h-9 px-3 rounded-lg hover:bg-white/[0.06] text-sm font-medium text-zinc-300 hover:text-white inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ChevronDown className="w-4 h-4" />
          <span>Minimize</span>
        </button>

        <div className="text-xs text-zinc-400 hidden sm:flex items-center gap-2">
          <Radio className="w-3.5 h-3.5 text-[#FF2E4C]" />
          <span>Now Playing Stage</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
        <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Playlist on the left */}
          <div className="col-span-1 lg:col-span-4 xl:col-span-4 rounded-xl border border-white/[0.08] bg-[#111318] p-5 min-h-[400px] flex flex-col">
            <div className="flex items-center justify-between pb-3 border-b border-white/[0.06] mb-3">
              <div className="flex items-center gap-2">
                <ListMusic className="w-4 h-4 text-[#FF2E4C]" />
                <h3 className="text-sm font-display font-semibold text-white">Playlist</h3>
              </div>
            </div>

            <div className="text-xs text-zinc-400 mb-2">
              {queue.length} {queue.length === 1 ? 'track' : 'tracks'}
            </div>

            <div className="flex-1 overflow-y-auto p-1 space-y-1">
              {queue.length === 0 ? (
                <div className="p-6 text-center">
                  <p className="text-sm text-zinc-300">Playlist kosong</p>
                  <p className="mt-1 text-xs text-zinc-500">
                    Putar lagu untuk menambahkan ke antrian.
                  </p>
                </div>
              ) : (
                queue.map((t, idx) => {
                  const isCurrent = idx === currentIndex;
                  return (
                    <div
                      key={`${t.id}-${idx}`}
                      className={`flex items-center gap-2 px-2 py-2 rounded-lg border transition-colors ${
                        isCurrent
                          ? 'bg-white/[0.07] border-white/[0.12]'
                          : 'border-transparent hover:bg-white/[0.04]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => onPlayAtIndex(idx)}
                        aria-label={`Play ${t.title}`}
                        className="relative w-10 h-10 rounded overflow-hidden shrink-0 cursor-pointer"
                      >
                        <ArtworkImage src={t.thumbnail} alt={t.title} className="w-full h-full" />
                        <span
                          className={`absolute inset-0 bg-black/50 flex items-center justify-center ${
                            isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                          }`}
                        >
                          <Play className="w-3.5 h-3.5 text-white fill-white ml-0.5" />
                        </span>
                      </button>

                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={() => onPlayAtIndex(idx)}
                          className={`text-left text-xs font-medium truncate block max-w-full cursor-pointer ${
                            isCurrent ? 'text-[#FF2E4C]' : 'text-zinc-100'
                          }`}
                        >
                          {t.title}
                        </button>
                        <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                          {t.artist}
                        </p>
                      </div>

                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onMoveItem(idx, idx - 1)}
                          disabled={idx === 0}
                          className="p-1 text-zinc-500 hover:text-white disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onMoveItem(idx, idx + 1)}
                          disabled={idx === queue.length - 1}
                          className="p-1 text-zinc-500 hover:text-white disabled:opacity-25 cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onRemoveItem(idx)}
                          className="p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {queue.length > 0 ? (
              <button
                type="button"
                onClick={onGenerate}
                aria-label="Generate related songs"
                className="mt-2 w-full py-2 rounded-lg border border-[#FF2E4C]/50 bg-[#FF2E4C]/10 text-[#FF2E4C] text-xs font-medium hover:bg-[#FF2E4C]/20 transition-colors cursor-pointer flex items-center justify-center gap-2"
              >
                <Radio className="w-3.5 h-3.5" />
                <span>Generate related songs</span>
              </button>
            ) : null}
          </div>

          {/* Now playing on the right */}
          <div className="col-span-1 lg:col-span-8 xl:col-span-8 space-y-6">
            <div className="rounded-xl border border-white/[0.08] bg-[#12141A] p-6 flex flex-col items-center">
              <ArtworkImage
                src={track.thumbnail}
                alt={track.title}
                className="w-48 h-48 sm:w-64 sm:h-64 lg:w-80 lg:h-80 rounded-xl shadow-2xl"
              />
              <canvas
                ref={canvasRef}
                width={360}
                height={54}
                aria-label="Audio frequency spectrum visualizer"
                className="mt-6 w-full max-w-sm h-14"
              />
            </div>

            {playerError ? (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
                {playerError}
              </div>
            ) : null}

            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 sm:gap-4">
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl font-display font-bold text-white leading-snug">
                  {track.title}
                </h2>
                <p className="text-sm text-zinc-400 mt-1">{track.artist}</p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onToggleLike(track)}
                  aria-label={isLiked ? `Unlike ${track.title}` : `Like ${track.title}`}
                  className={`h-9 px-3 rounded-lg border border-white/[0.1] inline-flex items-center gap-1.5 text-xs font-medium cursor-pointer ${
                    isLiked
                      ? 'bg-[#FF2E4C]/15 text-[#FF2E4C] border-[#FF2E4C]/40'
                      : 'bg-white/[0.04] text-zinc-200 hover:bg-white/[0.08]'
                  }`}
                >
                  <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#FF2E4C]' : ''}`} />
                  <span>{isLiked ? 'Liked' : 'Like'}</span>
                </button>

                {!track.isLive ? (
                  <a
                    href={`/api/download/${encodeURIComponent(track.id)}?format=m4a&title=${encodeURIComponent(
                      track.title
                    )}`}
                    download
                    className="h-9 px-3 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" />
                    <span>M4A</span>
                  </a>
                ) : null}
              </div>
            </div>

            {/* Transport controls */}
            <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-5">
              <input
                type="range"
                min={0}
                max={effectiveDuration > 0 ? effectiveDuration : 100}
                step={0.5}
                value={track.isLive ? 100 : currentTime}
                disabled={effectiveDuration <= 0}
                onChange={(e) => onSeek(Number(e.target.value))}
                aria-label="Seek track position"
                style={{
                  background: `linear-gradient(to right, #FF2E4C ${progressPct}%, rgba(255,255,255,0.12) ${progressPct}%)`,
                }}
                className="studio-range w-full h-1 block mb-4"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={onToggleShuffle}
                    aria-label={isShuffled ? 'Disable shuffle' : 'Enable shuffle'}
                    className={`p-2 rounded-md transition-colors cursor-pointer ${
                      isShuffled ? 'text-[#FF2E4C]' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    <Shuffle className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={onPrev}
                    className="p-2 rounded-md text-zinc-200 hover:text-white cursor-pointer"
                  >
                    <SkipBack className="w-4 h-4 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={onTogglePlayPause}
                    aria-label={isPlaying ? 'Pause playback' : 'Play'}
                    className="w-10 h-10 rounded-full bg-white text-[#0A0B0E] flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    {isPlaying ? (
                      <Pause className="w-5 h-5 fill-current" />
                    ) : (
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={onNext}
                    className="p-2 rounded-md text-zinc-200 hover:text-white cursor-pointer"
                  >
                    <SkipForward className="w-4 h-4 fill-current" />
                  </button>
                  <button
                    type="button"
                    onClick={onCycleRepeat}
                    aria-label={`Repeat mode: ${repeatMode}`}
                    className={`p-2 rounded-md transition-colors cursor-pointer ${
                      repeatMode !== 'off' ? 'text-[#FF2E4C]' : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {repeatMode === 'one' ? (
                      <Repeat1 className="w-4 h-4" />
                    ) : (
                      <Repeat className="w-4 h-4" />
                    )}
                  </button>
                </div>

                <div className="text-[11px] font-mono-tabular text-zinc-400 flex items-center gap-1">
                  <span>{formatDuration(currentTime, false)}</span>
                  <span aria-hidden="true">/</span>
                  <span>
                    {track.isLive ? 'LIVE' : formatDuration(effectiveDuration, false)}
                  </span>
                </div>
              </div>

              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  onClick={onCyclePlaybackRate}
                  className="px-2 py-1 rounded text-xs font-mono-tabular text-zinc-300 hover:text-white hover:bg-white/[0.06] cursor-pointer"
                >
                  {playbackRate}x
                </button>
                <div className="hidden lg:flex items-center gap-1.5 w-28">
                  <button
                    type="button"
                    onClick={onToggleMute}
                    className="p-1.5 text-zinc-400 hover:text-white cursor-pointer"
                  >
                    {isMuted || volume === 0 ? (
                      <VolumeX className="w-4 h-4" />
                    ) : (
                      <Volume2 className="w-4 h-4" />
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={isMuted ? 0 : volume}
                    onChange={(e) => onVolumeChange(Number(e.target.value))}
                    className="studio-range w-full h-1"
                  />
                </div>
              </div>
            </div>

            {/* Lyrics */}
            <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-5 min-h-[200px] flex flex-col">
              <div className="flex items-center justify-between pb-3 border-b border-white/[0.06]">
                <div className="flex items-center gap-2">
                  <Mic2 className="w-4 h-4 text-[#FF2E4C]" />
                  <h3 className="text-sm font-display font-semibold text-white">Lyrics</h3>
                </div>
                {lyrics.synced.length > 0 ? (
                  <span className="text-xs text-zinc-400">Synced · Click line to seek</span>
                ) : null}
              </div>

              <div className="flex-1 overflow-y-auto pt-3 pr-2 space-y-2">
                {lyricsLoading ? (
                  <div className="space-y-3 py-4">
                    <div className="h-5 w-3/4 rounded bg-white/[0.05] animate-pulse" />
                    <div className="h-5 w-2/3 rounded bg-white/[0.05] animate-pulse" />
                    <div className="h-5 w-4/5 rounded bg-white/[0.05] animate-pulse" />
                  </div>
                ) : lyrics.synced.length > 0 ? (
                  lyrics.synced.map((line: { time: number; text: string }, idx: number) => {
                    const isActive = idx === activeLyricIndex;
                    return (
                      <button
                        key={`${line.time}-${idx}`}
                        ref={isActive ? activeLyricRef : null}
                        type="button"
                        onClick={() => onSeek(line.time)}
                        className={`block w-full text-left py-1.5 px-2 rounded-md transition-colors cursor-pointer ${
                          isActive
                            ? 'text-white text-lg font-display font-semibold bg-white/[0.05]'
                            : 'text-zinc-500 hover:text-zinc-200 text-base'
                        }`}
                      >
                        {line.text}
                      </button>
                    );
                  })
                ) : lyrics.plain ? (
                  <pre className="whitespace-pre-wrap font-sans text-sm text-zinc-300 leading-relaxed">
                    {lyrics.plain}
                  </pre>
                ) : (
                  <div className="py-12 text-center">
                    <p className="text-sm text-zinc-400">No lyrics found for this track.</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
