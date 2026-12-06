import { useState } from 'react';
import {
  Crown,
  FolderPlus,
  Heart,
  History,
  ListMusic,
  Lock,
  Play,
  Shuffle,
  Trash2,
} from 'lucide-react';
import type { Track, UserPlaylist } from '../shared/types';
import type { MonetizedFeature } from '../utils/monetization';
import { formatTotalDuration } from '../utils/youtubeUrl';
import { ArtworkImage } from './ArtworkImage';
import { TrackRow } from './TrackRow';

interface LibraryViewProps {
  mode: 'library' | 'liked';
  isPro: boolean;
  onRequestUpgrade: (feature: MonetizedFeature) => void;
  likedTracks: Track[];
  historyTracks: Track[];
  userPlaylists: UserPlaylist[];
  selectedPlaylistId: string | null;
  currentTrackId?: string;
  isPlaying: boolean;
  likedIds: Set<string>;
  onSelectPlaylist: (id: string | null) => void;
  onCreatePlaylist: (name: string) => void;
  onDeletePlaylist: (id: string) => void;
  onRemoveFromPlaylist: (playlistId: string, trackId: string) => void;
  onClearHistory: () => void;
  onPlayTrack: (track: Track) => void;
  onStartMix?: (track: Track) => void;
  onPlayTrackList: (tracks: Track[], startIndex?: number, shuffle?: boolean) => void;
  onTogglePlayPause: () => void;
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onSaveToPlaylist: (track: Track) => void;
}

export function LibraryView({
  mode,
  isPro,
  onRequestUpgrade,
  likedTracks,
  historyTracks,
  userPlaylists,
  selectedPlaylistId,
  currentTrackId,
  isPlaying,
  likedIds,
  onSelectPlaylist,
  onCreatePlaylist,
  onDeletePlaylist,
  onRemoveFromPlaylist,
  onClearHistory,
  onPlayTrack,
  onStartMix,
  onPlayTrackList,
  onTogglePlayPause,
  onToggleLike,
  onAddToQueue,
  onPlayNext,
  onSaveToPlaylist,
}: LibraryViewProps) {
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [tab, setTab] = useState<'playlists' | 'history'>('playlists');

  const selectedPlaylist = userPlaylists.find((p) => p.id === selectedPlaylistId) || null;

  if (mode === 'liked') {
    return (
      <div className="space-y-6 pb-10">
        <div className="rounded-xl border border-white/[0.08] bg-[#12141A] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-xl bg-[#FF2E4C]/15 border border-[#FF2E4C]/30 flex items-center justify-center shrink-0">
              <Heart className="w-7 h-7 text-[#FF2E4C] fill-[#FF2E4C]" />
            </div>
            <div>
              <h1 className="text-2xl font-display font-bold text-white">Liked Songs</h1>
              <p className="text-xs text-zinc-400 mt-1 font-mono-tabular">
                {likedTracks.length} {likedTracks.length === 1 ? 'track' : 'tracks'} ·{' '}
                {formatTotalDuration(likedTracks)}
              </p>
            </div>
          </div>

          {likedTracks.length > 0 ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => onPlayTrackList(likedTracks, 0, false)}
                className="h-9 px-4 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-white" />
                <span>Play All</span>
              </button>
              <button
                type="button"
                onClick={() => onPlayTrackList(likedTracks, 0, true)}
                className="h-9 px-3.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100 text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5" />
                <span>Shuffle</span>
              </button>
            </div>
          ) : null}
        </div>

        {likedTracks.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-10 text-center">
            <Heart className="w-8 h-8 text-zinc-600 mx-auto" />
            <h2 className="mt-3 text-base font-display font-semibold text-white">
              No liked songs yet
            </h2>
            <p className="mt-1 text-sm text-zinc-400">
              Click the heart icon on any track to save it to your Liked Songs collection.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-2 divide-y divide-white/[0.04]">
            {likedTracks.map((track, idx) => (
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

  // Specific User Playlist detail view
  if (selectedPlaylist) {
    return (
      <div className="space-y-6 pb-10">
        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => onSelectPlaylist(null)}
            className="text-xs font-medium text-zinc-400 hover:text-white cursor-pointer"
          >
            &larr; Back to Library
          </button>

          <button
            type="button"
            onClick={() => {
              onDeletePlaylist(selectedPlaylist.id);
              onSelectPlaylist(null);
            }}
            aria-label={`Delete playlist ${selectedPlaylist.name}`}
            className="h-8 px-3 rounded-lg border border-red-500/30 text-red-400 hover:bg-red-500/10 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Delete Playlist</span>
          </button>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#12141A] p-5 flex flex-col sm:flex-row sm:items-center gap-5">
          <ArtworkImage
            src={selectedPlaylist.tracks[0]?.thumbnail}
            alt={selectedPlaylist.name}
            className="w-24 h-24 rounded-xl shrink-0"
          />
          <div className="min-w-0 flex-1">
            <p className="text-xs text-zinc-400">Saved Playlist</p>
            <h1 className="text-2xl font-display font-bold text-white mt-0.5 truncate">
              {selectedPlaylist.name}
            </h1>
            <p className="text-xs text-zinc-400 mt-1 font-mono-tabular">
              {selectedPlaylist.tracks.length}{' '}
              {selectedPlaylist.tracks.length === 1 ? 'track' : 'tracks'} ·{' '}
              {formatTotalDuration(selectedPlaylist.tracks)}
            </p>

            {selectedPlaylist.tracks.length > 0 ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onPlayTrackList(selectedPlaylist.tracks, 0, false)}
                  className="h-9 px-4 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>Play All</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPlayTrackList(selectedPlaylist.tracks, 0, true)}
                  className="h-9 px-3.5 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>Shuffle</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>

        {selectedPlaylist.tracks.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-10 text-center">
            <p className="text-sm text-zinc-400">
              This playlist is empty. Use the &ldquo;+&rdquo; icon on any track to add songs here.
            </p>
          </div>
        ) : (
          <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-2 divide-y divide-white/[0.04]">
            {selectedPlaylist.tracks.map((track, idx) => (
              <div key={`${track.id}-${idx}`} className="flex items-center gap-1">
                <div className="flex-1 min-w-0">
                  <TrackRow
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
                  />
                </div>
                <button
                  type="button"
                  onClick={() => onRemoveFromPlaylist(selectedPlaylist.id, track.id)}
                  aria-label={`Remove ${track.title} from ${selectedPlaylist.name}`}
                  className="p-2 mr-1 text-zinc-500 hover:text-red-400 rounded-md cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-display font-bold text-white">Your Library</h1>
          <p className="text-xs text-zinc-400 mt-0.5">
            Local playlists and play history saved directly in your browser
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 rounded-lg bg-[#14171F] border border-white/[0.07] self-start">
          <button
            type="button"
            onClick={() => setTab('playlists')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'playlists' ? 'bg-white/[0.12] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <ListMusic className="w-3.5 h-3.5" />
            <span>Playlists ({userPlaylists.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('history')}
            className={`px-3.5 py-1.5 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'history' ? 'bg-white/[0.12] text-white' : 'text-zinc-400 hover:text-white'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>History ({historyTracks.length})</span>
          </button>
        </div>
      </div>

      {tab === 'playlists' ? (
        <div className="space-y-6">
          {!isPro ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#12141A] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Lock className="w-4 h-4 text-[#FF2E4C] shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-display font-semibold text-white">
                    Save Custom &amp; YouTube Playlists with YTM Pro
                  </p>
                  <p className="text-xs text-zinc-400 mt-1">
                    Reading and playing YouTube playlists via Link &amp; Playlist is always free.
                    Upgrade via Google Play to save playlists to your library.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onRequestUpgrade('save_playlist')}
                className="h-9 px-4 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Crown className="w-3.5 h-3.5" />
                <span>Unlock YTM Pro</span>
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newPlaylistName.trim()) return;
                onCreatePlaylist(newPlaylistName.trim());
                setNewPlaylistName('');
              }}
              className="flex gap-2.5 max-w-md"
            >
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                placeholder="Create a new playlist..."
                aria-label="New playlist name"
                className="flex-1 h-10 px-3.5 rounded-lg bg-[#14171F] border border-white/[0.09] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#FF2E4C]/70"
              />
              <button
                type="submit"
                disabled={!newPlaylistName.trim()}
                className="h-10 px-4 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] disabled:opacity-45 text-white text-sm font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FolderPlus className="w-4 h-4" />
                <span>Create</span>
              </button>
            </form>
          )}

          {userPlaylists.length === 0 ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-10 text-center">
              <ListMusic className="w-8 h-8 text-zinc-600 mx-auto" />
              <p className="mt-3 text-sm text-zinc-300">No saved playlists yet.</p>
              <p className="mt-1 text-xs text-zinc-500">
                {isPro
                  ? 'Create one above or save an auto-read YouTube playlist.'
                  : 'Upgrade to YTM Pro to create and save playlists.'}
              </p>
            </div>
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {userPlaylists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => onSelectPlaylist(pl.id)}
                  className="text-left rounded-xl border border-white/[0.08] bg-[#12141A] hover:bg-[#171A22] p-4 flex items-center gap-4 transition-colors cursor-pointer"
                >
                  <ArtworkImage
                    src={pl.tracks[0]?.thumbnail}
                    alt={pl.name}
                    className="w-16 h-16 rounded-lg shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-sm font-display font-semibold text-white truncate">
                      {pl.name}
                    </h3>
                    <p className="text-xs text-zinc-400 mt-1 font-mono-tabular">
                      {pl.tracks.length} {pl.tracks.length === 1 ? 'track' : 'tracks'}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {!isPro ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#12141A] p-8 text-center space-y-3">
              <Lock className="w-7 h-7 text-[#FF2E4C] mx-auto" />
              <h2 className="text-base font-display font-semibold text-white">
                Play History is a YTM Pro Feature
              </h2>
              <p className="text-xs text-zinc-400 max-w-md mx-auto leading-relaxed">
                Subscribe via Google Play Billing to automatically record listening history per
                user session and power personalized Discover recommendations.
              </p>
              <button
                type="button"
                onClick={() => onRequestUpgrade('history')}
                className="h-9 px-4 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Crown className="w-3.5 h-3.5" />
                <span>Unlock History Sync</span>
              </button>
            </div>
          ) : (
            <>
              {historyTracks.length > 0 ? (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onClearHistory}
                    className="text-xs text-zinc-400 hover:text-white cursor-pointer"
                  >
                    Clear play history
                  </button>
                </div>
              ) : null}

              {historyTracks.length === 0 ? (
                <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-10 text-center">
                  <History className="w-8 h-8 text-zinc-600 mx-auto" />
                  <p className="mt-3 text-sm text-zinc-400">Your play history is empty.</p>
                </div>
              ) : (
                <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-2 divide-y divide-white/[0.04]">
                  {historyTracks.map((track, idx) => (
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
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}
