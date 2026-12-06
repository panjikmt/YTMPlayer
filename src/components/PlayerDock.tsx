import {
  Heart,
  ListMusic,
  Loader2,
  Maximize2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { PlaybackEngineMode, RepeatMode, StageMode, Track } from '../shared/types';
import { formatDuration } from '../utils/youtubeUrl';
import { ArtworkImage } from './ArtworkImage';

interface PlayerDockProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  isBuffering: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  playbackRate: number;
  repeatMode: RepeatMode;
  isShuffled: boolean;
  isLiked: boolean;
  queueCount: number;
  engineMode: PlaybackEngineMode;
  stageMode: StageMode;
  isNowPlayingOpen: boolean;
  isQueueOpen: boolean;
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
  onToggleNowPlaying: () => void;
  onToggleQueue: () => void;
  onToggleStageMode: () => void;
}

export function PlayerDock({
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
  isLiked,
  queueCount,
  stageMode,
  isNowPlayingOpen,
  isQueueOpen,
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
  onToggleNowPlaying,
  onToggleQueue,
  onToggleStageMode,
}: PlayerDockProps) {
  const effectiveDuration = duration > 0 ? duration : currentTrack?.duration || 0;
  const progressPct =
    effectiveDuration > 0 && !currentTrack?.isLive
      ? Math.min(100, (currentTime / effectiveDuration) * 100)
      : 0;

  return (
    <footer
      aria-label="Music playback controls"
      className="fixed bottom-0 inset-x-0 z-[45] h-20 bg-[#111318]/96 backdrop-blur-lg border-t border-white/[0.09] px-3 sm:px-6 flex flex-col justify-center"
    >
      {/* Top hairline progress scrubber */}
      <div className="absolute top-0 inset-x-0 -translate-y-1/2 px-0">
        <input
          type="range"
          min={0}
          max={effectiveDuration > 0 ? effectiveDuration : 100}
          step={0.5}
          value={currentTrack?.isLive ? 100 : currentTime}
          disabled={!currentTrack || Boolean(currentTrack.isLive) || effectiveDuration <= 0}
          onChange={(e) => onSeek(Number(e.target.value))}
          aria-label="Seek track position"
          style={{
            background: `linear-gradient(to right, #FF2E4C ${progressPct}%, rgba(255,255,255,0.12) ${progressPct}%)`,
          }}
          className="studio-range w-full h-1 block"
        />
      </div>

      <div className="flex items-center justify-between gap-3">
        {/* Left: Current track info */}
        <div className="flex items-center gap-3 min-w-0 w-1/3">
          {currentTrack ? (
            <>
              <button
                type="button"
                onClick={onToggleNowPlaying}
                aria-label="Expand Now Playing stage"
                className="relative w-12 h-12 rounded-lg overflow-hidden shrink-0 border border-white/[0.08] cursor-pointer"
              >
                <ArtworkImage
                  src={currentTrack.thumbnail}
                  alt={currentTrack.title}
                  className="w-full h-full"
                />
              </button>
              <div className="min-w-0 flex-1">
                <button
                  type="button"
                  onClick={onToggleNowPlaying}
                  className="text-left text-sm font-medium text-white truncate block max-w-full hover:underline cursor-pointer"
                >
                  {currentTrack.title}
                </button>
                <p className="text-xs text-zinc-400 truncate mt-0.5">{currentTrack.artist}</p>
              </div>
              <button
                type="button"
                onClick={() => onToggleLike(currentTrack)}
                aria-label={isLiked ? `Unlike ${currentTrack.title}` : `Like ${currentTrack.title}`}
                className={`hidden sm:flex p-2 rounded-md transition-colors cursor-pointer ${
                  isLiked ? 'text-[#FF2E4C]' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#FF2E4C]' : ''}`} />
              </button>
            </>
          ) : (
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-11 h-11 rounded-lg bg-white/[0.04] border border-white/[0.07] shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium text-zinc-300 truncate">Ready to play</p>
                <p className="text-xs text-zinc-500 truncate">
                  Search or paste a YouTube link
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Center: Transport controls */}
        <div className="flex flex-col items-center justify-center gap-1">
          <div className="flex items-center gap-1.5 sm:gap-3">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label={isShuffled ? 'Disable shuffle' : 'Enable shuffle'}
              className={`hidden sm:flex p-2 rounded-md transition-colors cursor-pointer ${
                isShuffled ? 'text-[#FF2E4C]' : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Shuffle className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              disabled={!currentTrack}
              aria-label="Previous track"
              className="p-2 rounded-md text-zinc-200 hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <SkipBack className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={onTogglePlayPause}
              aria-label={isPlaying ? 'Pause playback' : 'Play'}
              className="w-10 h-10 rounded-full bg-white text-[#0A0B0E] hover:scale-105 transition-transform flex items-center justify-center shrink-0 cursor-pointer"
            >
              {isBuffering ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : isPlaying ? (
                <Pause className="w-5 h-5 fill-current" />
              ) : (
                <Play className="w-5 h-5 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!currentTrack && queueCount === 0}
              aria-label="Next track"
              className="p-2 rounded-md text-zinc-200 hover:text-white disabled:opacity-35 cursor-pointer"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={`Repeat mode: ${repeatMode}`}
              className={`hidden sm:flex p-2 rounded-md transition-colors cursor-pointer ${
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

          <div className="hidden sm:flex items-center gap-1.5 text-[11px] font-mono-tabular text-zinc-400">
            <span>{formatDuration(currentTime, false)}</span>
            <span aria-hidden="true">/</span>
            <span>
              {currentTrack?.isLive ? 'LIVE' : formatDuration(effectiveDuration, false)}
            </span>
          </div>
        </div>

        {/* Right: Speed, Volume, Video Mode, Queue, Stage */}
        <div className="flex items-center justify-end gap-1.5 sm:gap-2 w-1/3">
          <button
            type="button"
            onClick={onCyclePlaybackRate}
            aria-label={`Playback speed ${playbackRate}x`}
            className="hidden md:inline-flex px-2 py-1 rounded text-xs font-mono-tabular text-zinc-300 hover:text-white hover:bg-white/[0.06] whitespace-nowrap shrink-0 cursor-pointer"
          >
            {playbackRate}x
          </button>

          <div className="hidden lg:flex items-center gap-1.5 w-28">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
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
              aria-label="Master volume"
              style={{
                background: `linear-gradient(to right, #F4F5F7 ${
                  isMuted ? 0 : volume
                }%, rgba(255,255,255,0.16) ${isMuted ? 0 : volume}%)`,
              }}
              className="studio-range w-full h-1"
            />
          </div>

          <button
            type="button"
            onClick={onToggleStageMode}
            aria-label={stageMode === 'video' ? 'Switch to Audio mode' : 'Switch to Video mode'}
            title={stageMode === 'video' ? 'Audio-only stage' : 'Video stage'}
            className={`hidden sm:flex p-2 rounded-md transition-colors cursor-pointer ${
              stageMode === 'video' ? 'text-[#FF2E4C] bg-white/[0.06]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Video className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={onToggleQueue}
            aria-label="Toggle playback queue"
            className={`p-2 rounded-md transition-colors flex items-center gap-1 cursor-pointer ${
              isQueueOpen ? 'text-[#FF2E4C] bg-white/[0.06]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <ListMusic className="w-4 h-4" />
            {queueCount > 0 ? (
              <span className="text-[11px] font-mono-tabular">{queueCount}</span>
            ) : null}
          </button>

          <button
            type="button"
            onClick={onToggleNowPlaying}
            aria-label={isNowPlayingOpen ? 'Collapse Now Playing stage' : 'Open Now Playing stage'}
            className={`p-2 rounded-md transition-colors cursor-pointer ${
              isNowPlayingOpen
                ? 'text-[#FF2E4C] bg-white/[0.06]'
                : 'text-zinc-400 hover:text-white'
            }`}
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </div>
    </footer>
  );
}
