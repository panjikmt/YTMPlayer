import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, Heart, Mic2, Music2, Radio, Video } from 'lucide-react';
import type { LyricsPayload, PlaybackEngineMode, StageMode, Track } from '../shared/types';
import { findActiveLyricIndex } from '../utils/youtubeUrl';
import { ArtworkImage } from './ArtworkImage';

interface NowPlayingDrawerProps {
  isOpen: boolean;
  track: Track | null;
  isPlaying: boolean;
  currentTime: number;
  engineMode: PlaybackEngineMode;
  stageMode: StageMode;
  isLiked: boolean;
  analyserRef: React.MutableRefObject<AnalyserNode | null>;
  videoSlotRef: React.RefObject<HTMLDivElement | null>;
  playerError: string | null;
  onClose: () => void;
  onSwitchStageMode: (mode: StageMode) => void;
  onToggleLike: (track: Track) => void;
  onSeek: (seconds: number) => void;
}

export function NowPlayingDrawer({
  isOpen,
  track,
  isPlaying,
  currentTime,
  engineMode,
  stageMode,
  isLiked,
  analyserRef,
  videoSlotRef,
  playerError,
  onClose,
  onSwitchStageMode,
  onToggleLike,
  onSeek,
}: NowPlayingDrawerProps) {
  const [lyrics, setLyrics] = useState<LyricsPayload>({ synced: [], plain: null });
  const [lyricsLoading, setLyricsLoading] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);

  // Fetch lyrics when track changes
  useEffect(() => {
    if (!track || !isOpen) return;
    let cancelled = false;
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
    if (activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLyricIndex]);

  // Real-time Spectrum Canvas Visualizer (FFT in audio mode, harmonic reactive bars in iframe mode)
  useEffect(() => {
    if (!isOpen || stageMode !== 'audio') return;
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

      if (engineMode === 'audio' && analyserRef.current && isPlaying) {
        analyserRef.current.getByteFrequencyData(freqData);
      }

      phase += isPlaying ? 0.08 : 0.015;

      for (let i = 0; i < barCount; i++) {
        let ratio = 0.06;
        if (isPlaying) {
          if (engineMode === 'audio' && analyserRef.current) {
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
  }, [analyserRef, engineMode, isOpen, isPlaying, stageMode]);

  if (!isOpen || !track) return null;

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

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#14171F] border border-white/[0.08]">
          <button
            type="button"
            onClick={() => onSwitchStageMode('audio')}
            className={`px-3.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              stageMode === 'audio' ? 'bg-white/[0.12] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Music2 className="w-3.5 h-3.5" />
            <span>Audio Stage</span>
          </button>
          <button
            type="button"
            onClick={() => onSwitchStageMode('video')}
            className={`px-3.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
              stageMode === 'video' ? 'bg-white/[0.12] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>Video Stage</span>
          </button>
        </div>

        <div className="text-xs text-zinc-400 hidden sm:flex items-center gap-2">
          <Radio className="w-3.5 h-3.5 text-[#FF2E4C]" />
          <span>{engineMode === 'audio' ? 'yt-dlp Direct Audio' : 'YouTube Background Engine'}</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
        <div className="max-w-6xl mx-auto grid lg:grid-cols-12 gap-8 items-start">
          {/* Left: Artwork / Video Viewport + Track Info */}
          <div className="lg:col-span-6 space-y-5">
            {stageMode === 'video' ? (
              <div
                ref={videoSlotRef}
                className="w-full aspect-video rounded-xl overflow-hidden border border-white/[0.1] bg-black"
              />
            ) : (
              <div className="rounded-xl border border-white/[0.08] bg-[#12141A] p-6 flex flex-col items-center">
                <ArtworkImage
                  src={track.thumbnail}
                  alt={track.title}
                  className="w-64 h-64 sm:w-80 sm:h-80 rounded-xl shadow-2xl"
                />
                <canvas
                  ref={canvasRef}
                  width={360}
                  height={54}
                  aria-label="Audio frequency spectrum visualizer"
                  className="mt-6 w-full max-w-sm h-14"
                />
              </div>
            )}

            {playerError ? (
              <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-200">
                {playerError}
              </div>
            ) : null}

            <div className="flex items-start justify-between gap-4">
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
                    href={`/api/download/${encodeURIComponent(track.id)}?format=m4a&title=${encodeURIComponent(track.title)}`}
                    download
                    className="h-9 px-3 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5"
                  >
                    <Download className="w-4 h-4" />
                    <span>M4A</span>
                  </a>
                ) : null}
              </div>
            </div>
          </div>

          {/* Right: Live Synced Lyrics */}
          <div className="lg:col-span-6 rounded-xl border border-white/[0.08] bg-[#111318] p-6 min-h-[360px] max-h-[520px] flex flex-col">
            <div className="flex items-center justify-between pb-4 border-b border-white/[0.06]">
              <div className="flex items-center gap-2">
                <Mic2 className="w-4 h-4 text-[#FF2E4C]" />
                <h3 className="text-sm font-display font-semibold text-white">Lyrics</h3>
              </div>
              {lyrics.synced.length > 0 ? (
                <span className="text-xs text-zinc-400">Synced · Click line to seek</span>
              ) : null}
            </div>

            <div className="flex-1 overflow-y-auto pt-4 pr-2 space-y-2">
              {lyricsLoading ? (
                <div className="space-y-3 py-4">
                  <div className="h-5 w-3/4 rounded bg-white/[0.05] animate-pulse" />
                  <div className="h-5 w-2/3 rounded bg-white/[0.05] animate-pulse" />
                  <div className="h-5 w-4/5 rounded bg-white/[0.05] animate-pulse" />
                </div>
              ) : lyrics.synced.length > 0 ? (
                lyrics.synced.map((line, idx) => {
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
    </section>
  );
}
