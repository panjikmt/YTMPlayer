import { useState } from 'react';
import { BookmarkPlus, Link2, ListMusic, ListPlus, Lock, Play, Shuffle } from 'lucide-react';
import { EXAMPLE_PLAYLIST_URL } from '../data/curated';
import type { PlaylistResolution, Track } from '../shared/types';
import type { MonetizedFeature } from '../utils/monetization';
import { formatTotalDuration } from '../utils/youtubeUrl';
import { ArtworkImage } from './ArtworkImage';
import { TrackRow } from './TrackRow';

interface PlaylistViewProps {
  isPro: boolean;
  onRequestUpgrade: (feature: MonetizedFeature) => void;
  resolution: PlaylistResolution | null;
  isLoading: boolean;
  error: string | null;
  currentTrackId?: string;
  isPlaying: boolean;
  likedIds: Set<string>;
  onResolveUrl: (url: string, readPlaylist?: boolean) => void;
  onPlayTrackList: (tracks: Track[], startIndex?: number, shuffle?: boolean) => void;
  onPlayTrack: (track: Track) => void;
  onStartMix?: (track: Track) => void;
  onAddAllToQueue: (tracks: Track[]) => void;
  onSaveAsPlaylist: (name: string, tracks: Track[]) => void;
  onTogglePlayPause: () => void;
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onSaveToPlaylist: (track: Track) => void;
}

export function PlaylistView({
  isPro,
  onRequestUpgrade,
  resolution,
  isLoading,
  error,
  currentTrackId,
  isPlaying,
  likedIds,
  onResolveUrl,
  onPlayTrackList,
  onPlayTrack,
  onStartMix,
  onAddAllToQueue,
  onSaveAsPlaylist,
  onTogglePlayPause,
  onToggleLike,
  onAddToQueue,
  onPlayNext,
  onSaveToPlaylist,
}: PlaylistViewProps) {
  const [linkInput, setLinkInput] = useState('');
  const [autoReadPlaylist, setAutoReadPlaylist] = useState(true);
  const [savedNotice, setSavedNotice] = useState(false);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkInput.trim()) return;
    onResolveUrl(linkInput.trim(), autoReadPlaylist);
  };

  const handleSaveCollection = () => {
    if (!resolution || resolution.tracks.length === 0) return;
    if (!isPro) {
      onRequestUpgrade('save_playlist');
      return;
    }
    onSaveAsPlaylist(resolution.title, resolution.tracks);
    setSavedNotice(true);
    setTimeout(() => setSavedNotice(false), 2500);
  };

  return (
    <div className="space-y-6 pb-10">
      {/* Dedicated Link & Auto-Read Playlist Intake */}
      <section className="rounded-xl border border-white/[0.08] bg-[#12141A] p-5 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h1 className="text-lg font-display font-bold text-white">
              Single Link &amp; Auto-Read Playlist
            </h1>
            <p className="text-xs text-zinc-400 mt-0.5">
              Supports youtube.com, youtu.be, shorts, and music.youtube.com links or playlists
            </p>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-zinc-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={autoReadPlaylist}
              onChange={(e) => setAutoReadPlaylist(e.target.checked)}
              className="accent-[#FF2E4C] w-4 h-4 rounded cursor-pointer"
            />
            <span>Auto-read full playlist when link includes &amp;list=</span>
          </label>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Link2 className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="url"
              value={linkInput}
              onChange={(e) => setLinkInput(e.target.value)}
              onPaste={(e) => {
                const text = e.clipboardData.getData('text');
                if (text && text.includes('youtu')) {
                  setTimeout(() => onResolveUrl(text.trim(), autoReadPlaylist), 20);
                }
              }}
              placeholder="https://www.youtube.com/playlist?list=... or https://youtu.be/..."
              aria-label="YouTube link or playlist URL"
              className="w-full h-10 pl-10 pr-4 rounded-lg bg-[#0A0B0E] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#FF2E4C]/70"
            />
          </div>

          <button
            type="submit"
            disabled={isLoading || !linkInput.trim()}
            className="h-10 px-5 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] disabled:opacity-45 text-white text-sm font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isLoading ? 'Reading...' : 'Load URL'}
          </button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-zinc-400">
          <span>Quick test:</span>
          <button
            type="button"
            onClick={() => {
              setLinkInput(EXAMPLE_PLAYLIST_URL);
              onResolveUrl(EXAMPLE_PLAYLIST_URL, true);
            }}
            className="text-zinc-200 hover:text-[#FF2E4C] underline underline-offset-2 cursor-pointer"
          >
            Load Sample Pop Playlist
          </button>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => {
              const singleUrl = 'https://www.youtube.com/watch?v=rFZHOHl-L8A';
              setLinkInput(singleUrl);
              onResolveUrl(singleUrl, false);
            }}
            className="text-zinc-200 hover:text-[#FF2E4C] underline underline-offset-2 cursor-pointer"
          >
            Load Single Radio Link
          </button>
        </div>
      </section>

      {isLoading ? (
        <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-6 space-y-3">
          <div className="h-6 w-72 rounded bg-white/[0.06] animate-pulse" />
          <div className="h-14 rounded-lg bg-white/[0.04] animate-pulse" />
          <div className="h-14 rounded-lg bg-white/[0.04] animate-pulse" />
          <div className="h-14 rounded-lg bg-white/[0.04] animate-pulse" />
        </div>
      ) : error ? (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-6 text-center">
          <p className="text-sm text-white font-medium">{error}</p>
        </div>
      ) : resolution ? (
        <section className="space-y-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#12141A] p-5 flex flex-col sm:flex-row items-start sm:items-center gap-5">
            <ArtworkImage
              src={resolution.tracks[0]?.thumbnail}
              alt={resolution.title}
              className="w-28 h-28 rounded-xl shrink-0"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-xs font-medium text-[#FF2E4C]">
                {resolution.kind === 'playlist' ? 'YouTube Playlist' : 'Single Track Link'}
              </p>
              <h2 className="text-xl sm:text-2xl font-display font-bold text-white leading-tight">
                {resolution.title}
              </h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                <span>{resolution.author || 'YouTube'}</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">
                  {resolution.tracks.length} {resolution.tracks.length === 1 ? 'track' : 'tracks'}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono-tabular">
                  {formatTotalDuration(resolution.tracks)}
                </span>
              </div>

              <div className="pt-2 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const startIdx = resolution.startVideoId
                      ? Math.max(
                          0,
                          resolution.tracks.findIndex((t) => t.id === resolution.startVideoId)
                        )
                      : 0;
                    onPlayTrackList(resolution.tracks, startIdx, false);
                  }}
                  className="h-9 px-4 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>Play All</span>
                </button>

                {resolution.tracks.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => onPlayTrackList(resolution.tracks, 0, true)}
                    className="h-9 px-3.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    <span>Shuffle</span>
                  </button>
                ) : null}

                <button
                  type="button"
                  onClick={() => onAddAllToQueue(resolution.tracks)}
                  className="h-9 px-3.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ListPlus className="w-3.5 h-3.5" />
                  <span>Add to Queue</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveCollection}
                  className="h-9 px-3.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isPro ? <BookmarkPlus className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5 text-[#FF2E4C]" />}
                  <span>{savedNotice ? 'Saved to Library' : 'Save Playlist'}</span>
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-2 divide-y divide-white/[0.04]">
            {resolution.tracks.map((track, idx) => (
              <TrackRow
                key={`${track.id}-${idx}`}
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
        </section>
      ) : (
        <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-10 text-center">
          <ListMusic className="w-8 h-8 text-zinc-500 mx-auto" />
          <h2 className="mt-3 text-base font-display font-semibold text-white">
            No link loaded yet
          </h2>
          <p className="mt-1 text-sm text-zinc-400">
            Paste any YouTube or YouTube Music playlist URL above to inspect and play all its tracks.
          </p>
        </div>
      )}
    </div>
  );
}
