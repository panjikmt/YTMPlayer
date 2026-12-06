import { Download, Heart, ListEnd, ListPlus, Pause, Play, Plus, Radio } from 'lucide-react';
import type { Track } from '../shared/types';
import { formatDuration, formatViewCount } from '../utils/youtubeUrl';
import { ArtworkImage } from './ArtworkImage';

interface TrackRowProps {
  track: Track;
  index?: number;
  isCurrent: boolean;
  isPlaying: boolean;
  isLiked: boolean;
  onPlay: (track: Track) => void;
  onTogglePlayPause: () => void;
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onStartMix?: (track: Track) => void;
  onSaveToPlaylist?: (track: Track) => void;
  showDownload?: boolean;
  playedAs?: 'song' | 'playlist';
}

export function TrackRow({
  track,
  index,
  isCurrent,
  isPlaying,
  isLiked,
  onPlay,
  onTogglePlayPause,
  onToggleLike,
  onAddToQueue,
  onPlayNext,
  onStartMix,
  onSaveToPlaylist,
  showDownload = true,
  playedAs,
}: TrackRowProps) {
  const viewsText = formatViewCount(track.viewCount);
  const durationText = formatDuration(track.duration, track.isLive);

  const handlePrimaryPlay = () => {
    if (isCurrent) onTogglePlayPause();
    else onPlay(track);
  };

  return (
    <div
      className={`group flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors border ${
        isCurrent
          ? 'bg-white/[0.06] border-white/[0.1]'
          : 'border-transparent hover:bg-white/[0.04] hover:border-white/[0.06]'
      }`}
    >
      {typeof index === 'number' ? (
        <span
          className={`w-6 text-right text-xs font-mono-tabular shrink-0 ${
            isCurrent ? 'text-[#FF2E4C] font-semibold' : 'text-zinc-500'
          }`}
        >
          {index + 1}
        </span>
      ) : null}

      <button
        type="button"
        onClick={handlePrimaryPlay}
        aria-label={
          isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`
        }
        className="relative w-11 h-11 rounded-md overflow-hidden shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF2E4C] cursor-pointer"
      >
        <ArtworkImage src={track.thumbnail} alt={track.title} className="w-full h-full" />
        <span
          className={`absolute inset-0 flex items-center justify-center bg-black/55 transition-opacity ${
            isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
          }`}
        >
          {isCurrent && isPlaying ? (
            <Pause className="w-4 h-4 text-white fill-white" />
          ) : (
            <Play className="w-4 h-4 text-white fill-white ml-0.5" />
          )}
        </span>
      </button>

      <div className="min-w-0 flex-1">
        <button
          type="button"
          onClick={handlePrimaryPlay}
          className={`text-left text-sm font-medium truncate block max-w-full cursor-pointer hover:underline ${
            isCurrent ? 'text-[#FF2E4C]' : 'text-zinc-100'
          }`}
        >
          {track.title}
        </button>

        <div className="mt-0.5 flex items-center gap-1.5 text-xs text-zinc-400 truncate">
          <span className="truncate">{track.artist}</span>
          {playedAs && (
            <span className="px-1.5 py-0.5 rounded bg-[#14171F] border border-white/[0.08] text-[10px] font-medium text-zinc-300 shrink-0">
              {playedAs === 'playlist' ? 'Playlist' : 'Song'}
            </span>
          )}
          {viewsText ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="shrink-0">{viewsText}</span>
            </>
          ) : null}
          {track.isLive ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-[#FF2E4C] font-medium shrink-0">Live</span>
            </>
          ) : null}
        </div>
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {onStartMix ? (
          <button
            type="button"
            onClick={() => onStartMix(track)}
            aria-label={`Start related mix from ${track.title}`}
            title="Start related mix"
            className="hidden sm:flex p-2 rounded-md text-zinc-400 hover:text-[#FF2E4C] hover:bg-white/[0.06] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
          >
            <Radio className="w-4 h-4" />
          </button>
        ) : null}

        <button
          type="button"
          onClick={() => onPlayNext(track)}
          aria-label={`Play ${track.title} next`}
          title="Play next"
          className="hidden sm:flex p-2 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.06] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
        >
          <ListEnd className="w-4 h-4" />
        </button>

        <button
          type="button"
          onClick={() => onAddToQueue(track)}
          aria-label={`Add ${track.title} to queue`}
          title="Add to queue"
          className="p-2 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.06] sm:opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
        >
          <ListPlus className="w-4 h-4" />
        </button>

        {onSaveToPlaylist ? (
          <button
            type="button"
            onClick={() => onSaveToPlaylist(track)}
            aria-label={`Save ${track.title} to playlist`}
            title="Save to playlist"
            className="hidden md:flex p-2 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.06] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
          >
            <Plus className="w-4 h-4" />
          </button>
        ) : null}

        {showDownload && !track.isLive ? (
          <a
            href={`/api/download/${encodeURIComponent(track.id)}?format=m4a&title=${encodeURIComponent(track.title)}`}
            download
            aria-label={`Download ${track.title} audio`}
            title="Download M4A via yt-dlp"
            className="hidden md:flex p-2 rounded-md text-zinc-400 hover:text-white hover:bg-white/[0.06] opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
          >
            <Download className="w-4 h-4" />
          </a>
        ) : null}

        <button
          type="button"
          onClick={() => onToggleLike(track)}
          aria-label={isLiked ? `Unlike ${track.title}` : `Like ${track.title}`}
          className={`p-2 rounded-md transition-colors cursor-pointer ${
            isLiked
              ? 'text-[#FF2E4C]'
              : 'text-zinc-400 hover:text-white hover:bg-white/[0.06]'
          }`}
        >
          <Heart className={`w-4 h-4 ${isLiked ? 'fill-[#FF2E4C]' : ''}`} />
        </button>

        <span className="w-14 text-right text-xs font-mono-tabular text-zinc-400">
          {durationText}
        </span>
      </div>
    </div>
  );
}
