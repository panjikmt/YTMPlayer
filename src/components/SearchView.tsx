import { useMemo, useState } from 'react';
import { ListPlus, Play, Search } from 'lucide-react';
import type { Track } from '../shared/types';
import { TrackRow } from './TrackRow';

interface SearchViewProps {
  query: string;
  tracks: Track[];
  isLoading: boolean;
  error: string | null;
  currentTrackId?: string;
  isPlaying: boolean;
  likedIds: Set<string>;
  onPlayTrack: (track: Track) => void;
  onStartMix?: (track: Track) => void;
  onPlayAll: (tracks: Track[]) => void;
  onAddAllToQueue: (tracks: Track[]) => void;
  onTogglePlayPause: () => void;
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onSaveToPlaylist: (track: Track) => void;
  onQuickSearch: (query: string) => void;
}

type SearchFilter = 'all' | 'tracks';

export function SearchView({
  query,
  tracks,
  isLoading,
  error,
  currentTrackId,
  isPlaying,
  likedIds,
  onPlayTrack,
  onStartMix,
  onPlayAll,
  onAddAllToQueue,
  onTogglePlayPause,
  onToggleLike,
  onAddToQueue,
  onPlayNext,
  onSaveToPlaylist,
  onQuickSearch,
}: SearchViewProps) {
  const [filter, setFilter] = useState<SearchFilter>('all');

  const MAX_SEARCH_DURATION_SEC = 30 * 60;

  const filteredTracks = useMemo(() => {
    return tracks.filter((t) => {
      if (t.isLive) return false;
      if (t.duration !== null && t.duration > MAX_SEARCH_DURATION_SEC) return false;
      if (filter === 'tracks') return !t.isLive;
      return true;
    });
  }, [filter, tracks]);

  if (isLoading) {
    return (
      <div className="space-y-4">
        <div className="h-7 w-64 rounded bg-white/[0.06] animate-pulse" />
        <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-3 space-y-2">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-14 rounded-lg bg-white/[0.04] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-center max-w-lg mx-auto mt-10">
        <h2 className="text-base font-display font-semibold text-white">Search failed</h2>
        <p className="mt-1.5 text-sm text-zinc-300">{error}</p>
        <button
          type="button"
          onClick={() => onQuickSearch(query || 'lofi hip hop')}
          className="mt-4 h-9 px-4 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] text-white text-sm font-medium cursor-pointer"
        >
          Retry Search
        </button>
      </div>
    );
  }

  if (!query && tracks.length === 0) {
    return (
      <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-10 text-center max-w-xl mx-auto mt-8">
        <Search className="w-8 h-8 text-zinc-500 mx-auto" />
        <h2 className="mt-3 text-lg font-display font-semibold text-white">Search YouTube Music</h2>
        <p className="mt-1.5 text-sm text-zinc-400">
          Enter any song title, artist, album, or remix in the search bar above to fetch real-time
          tracks via yt-dlp.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {['Chill Lo-Fi', 'Synthwave Mix', 'Acoustic Covers', 'Ambient Focus'].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => onQuickSearch(sample)}
              className="px-3.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.1] text-xs font-medium text-zinc-200 cursor-pointer"
            >
              {sample}
            </button>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-display font-bold text-white">
            Results for &ldquo;{query}&rdquo;
          </h1>
          <p className="text-xs text-zinc-400 mt-0.5 font-mono-tabular">
            {filteredTracks.length} tracks loaded via yt-dlp
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 rounded-lg bg-[#14171F] border border-white/[0.07]">
            {(
              [
                ['all', 'All'],
                ['tracks', 'Tracks'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  filter === key
                    ? 'bg-white/[0.12] text-white'
                    : 'text-zinc-400 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {filteredTracks.length > 0 ? (
            <>
              <button
                type="button"
                onClick={() => onPlayAll(filteredTracks)}
                className="h-9 px-4 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-white" />
                <span>Play All</span>
              </button>
              <button
                type="button"
                onClick={() => onAddAllToQueue(filteredTracks)}
                className="h-9 px-3.5 rounded-lg border border-white/[0.1] bg-[#14171F] hover:bg-white/[0.08] text-zinc-200 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ListPlus className="w-3.5 h-3.5" />
                <span>Queue All</span>
              </button>
            </>
          ) : null}
        </div>
      </div>

      {filteredTracks.length === 0 ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-10 text-center">
          <p className="text-sm text-zinc-300">No matching tracks found for this filter.</p>
          {filter !== 'all' ? (
            <button
              type="button"
              onClick={() => setFilter('all')}
              className="mt-3 text-xs font-medium text-[#FF2E4C] hover:underline cursor-pointer"
            >
              Show all results
            </button>
          ) : null}
        </div>
      ) : (
        <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-2 divide-y divide-white/[0.04]">
          {filteredTracks.map((track, idx) => (
            <TrackRow
              key={track.id}
              track={track}
              index={idx}
              isCurrent={currentTrackId === track.id}
              isPlaying={isPlaying}
              isLiked={likedIds.has(track.id)}
              onPlay={onPlayTrack}
              onStartMix={onStartMix}
              onTogglePlayPause={onTogglePlayPause}
              onToggleLike={onToggleLike}
              onAddToQueue={onAddToQueue}
              onPlayNext={onPlayNext}
              onSaveToPlaylist={onSaveToPlaylist}
            />
          ))}
        </div>
      )}
    </div>
  );
}
