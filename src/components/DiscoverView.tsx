import { Clock, Crown, ListMusic, Lock, Play, Radio, RefreshCw, X } from 'lucide-react';
import {
  CURATED_MIXES,
  EXAMPLE_PLAYLIST_URL,
  HERO_CONSOLE_IMAGE,
  QUICK_SEARCH_TAGS,
  STARTER_TRACKS,
} from '../data/curated';
import type { CuratedMix, SearchHistoryEntry, Track } from '../shared/types';
import type { MonetizedFeature } from '../utils/monetization';
import { ArtworkImage } from './ArtworkImage';
import { TrackRow } from './TrackRow';

interface DiscoverViewProps {
  isPro: boolean;
  onRequestUpgrade: (feature: MonetizedFeature) => void;
  activeUserName: string;
  recentHistory: Track[];
  searchHistory: SearchHistoryEntry[];
  recommendedTracks: Track[];
  recommendationReason: string;
  recommendationsLoading: boolean;
  onRefreshRecommendations: () => void;
  onDeleteSearchHistory: (query: string) => void;
  currentTrackId?: string;
  isPlaying: boolean;
  likedIds: Set<string>;
  onSelectMix: (mix: CuratedMix) => void;
  onQuickSearch: (query: string) => void;
  onLoadExamplePlaylist: (url: string) => void;
  onPlayTrack: (track: Track) => void;
  onStartMix: (track: Track) => void;
  onPlayTrackList: (tracks: Track[], index: number) => void;
  onTogglePlayPause: () => void;
  onToggleLike: (track: Track) => void;
  onAddToQueue: (track: Track) => void;
  onPlayNext: (track: Track) => void;
  onSaveToPlaylist: (track: Track) => void;
}

export function DiscoverView({
  isPro,
  onRequestUpgrade,
  activeUserName,
  recentHistory,
  searchHistory,
  recommendedTracks,
  recommendationReason,
  recommendationsLoading,
  onRefreshRecommendations,
  onDeleteSearchHistory,
  currentTrackId,
  isPlaying,
  likedIds,
  onSelectMix,
  onQuickSearch,
  onLoadExamplePlaylist,
  onPlayTrack,
  onStartMix,
  onPlayTrackList,
  onTogglePlayPause,
  onToggleLike,
  onAddToQueue,
  onPlayNext,
  onSaveToPlaylist,
}: DiscoverViewProps) {
  const featuredTracks =
    isPro && recentHistory.length > 0 ? recentHistory.slice(0, 6) : STARTER_TRACKS;
  const hasSessionActivity = recentHistory.length > 0 || searchHistory.length > 0;

  return (
    <div className="space-y-10 pb-10">
      {/* Studio Hero Focal Anchor */}
      <section className="relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#12141A]">
        <div className="grid lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-6 sm:p-8 lg:p-10 flex flex-col justify-between gap-6 relative z-10">
            <div>
              <p className="text-xs font-medium text-[#FF2E4C] tracking-wide">
                Powered by yt-dlp Audio Engine
              </p>
              <h1 className="mt-2.5 text-2xl sm:text-4xl font-display font-bold tracking-tight text-white text-balance leading-[1.15]">
                Stream any YouTube song, playlist, or radio in real time.
              </h1>
              <p className="mt-3 text-sm sm:text-base text-zinc-300 max-w-xl leading-relaxed">
                Paste a single track link or playlist URL above, or play any song to automatically
                mix into related tracks tailored to your session.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => onPlayTrackList(STARTER_TRACKS, 0)}
                className="h-10 px-5 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] text-white text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-white" />
                <span>Start Listening</span>
              </button>

              <button
                type="button"
                onClick={() => onLoadExamplePlaylist(EXAMPLE_PLAYLIST_URL)}
                className="h-10 px-4 rounded-lg border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.08] text-zinc-100 text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ListMusic className="w-4 h-4 text-zinc-300" />
                <span>Auto-Read Sample Playlist</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {QUICK_SEARCH_TAGS.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onQuickSearch(tag)}
                  className="px-3 py-1.5 rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.07] text-xs font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {tag}
                </button>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[200px] lg:min-h-[300px] overflow-hidden">
            <img
              src={HERO_CONSOLE_IMAGE}
              alt="YTM Player dark audio mastering studio console"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover lg:h-full"
            />
            <div
              className="absolute inset-0 bg-gradient-to-r from-[#12141A] via-[#12141A]/40 to-transparent"
              aria-hidden="true"
            />
          </div>
        </div>
      </section>

      {/* Personalized Recommendations based on active User Session (YTM Pro) */}
      <section aria-label="Recommended For You">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="text-lg font-display font-semibold text-white">
              Recommended for {activeUserName}
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              {!isPro
                ? 'Personalized Discover relevance based on your play & search history'
                : hasSessionActivity
                  ? recommendationReason
                  : 'Play any track or run a search to personalize recommendations for this session'}
            </p>
          </div>

          {isPro && hasSessionActivity ? (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onRefreshRecommendations}
                disabled={recommendationsLoading}
                className="h-8 px-3 rounded-lg border border-white/[0.1] bg-[#14171F] hover:bg-white/[0.08] text-xs font-medium text-zinc-200 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${recommendationsLoading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              {recommendedTracks.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onPlayTrackList(recommendedTracks, 0)}
                  className="h-8 px-3.5 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-white" />
                  <span>Play Mix</span>
                </button>
              ) : null}
            </div>
          ) : null}
        </div>

        {!isPro ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#12141A] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <span className="w-10 h-10 rounded-xl bg-[#FF2E4C]/15 border border-[#FF2E4C]/30 flex items-center justify-center text-[#FF2E4C] shrink-0">
                <Lock className="w-4 h-4" />
              </span>
              <div>
                <p className="text-sm font-display font-semibold text-white">
                  History-Personalized Discover
                </p>
                <p className="text-xs text-zinc-400 mt-1 max-w-xl leading-relaxed">
                  Upgrade to YTM Pro via Google Play to save listening &amp; search history and
                  tailor Discover mixes automatically to your taste. Curated mixes and music streams
                  below remain free.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onRequestUpgrade('discover_personalization')}
              className="h-9 px-4 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Crown className="w-3.5 h-3.5" />
              <span>Unlock YTM Pro</span>
            </button>
          </div>
        ) : recommendationsLoading && recommendedTracks.length === 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-3 space-y-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-14 rounded-lg bg-white/[0.04] animate-pulse" />
            ))}
          </div>
        ) : recommendedTracks.length > 0 ? (
          <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-2 divide-y divide-white/[0.04]">
            {recommendedTracks.slice(0, 8).map((track, idx) => (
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
        ) : (
          <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <p className="text-sm text-zinc-400">
              Your session history is empty. Start a song or search a genre to unlock live yt-dlp
              recommendations tailored to your taste.
            </p>
            <button
              type="button"
              onClick={() => onQuickSearch('Top Pop & Chill Hits')}
              className="h-9 px-4 rounded-lg border border-white/[0.1] bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-white whitespace-nowrap shrink-0 cursor-pointer"
            >
              Explore Popular Tracks
            </button>
          </div>
        )}
      </section>

      {/* Saved Search History for this User Session (YTM Pro) */}
      {isPro && searchHistory.length > 0 ? (
        <section aria-label="Recent Search History">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#FF2E4C]" />
              <h2 className="text-base font-display font-semibold text-white">
                Recent Searches
              </h2>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {searchHistory.slice(0, 10).map((entry) => (
              <div
                key={entry.query}
                className="inline-flex items-center rounded-lg border border-white/[0.08] bg-[#12141A] hover:border-white/[0.16] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => onQuickSearch(entry.query)}
                  className="pl-3 pr-2 py-1.5 text-xs font-medium text-zinc-200 hover:text-white cursor-pointer"
                >
                  {entry.query}
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteSearchHistory(entry.query)}
                  aria-label={`Remove "${entry.query}" from recent searches`}
                  className="pr-2 py-1.5 text-zinc-500 hover:text-white cursor-pointer"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Curated Live Mixes */}
      <section>
        <div className="flex items-center justify-between mb-4">
          <div>
            <h2 className="text-lg font-display font-semibold text-white">Curated Radio &amp; Mixes</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Click any session to fetch live YouTube tracks with yt-dlp
            </p>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {CURATED_MIXES.map((mix) => (
            <button
              key={mix.id}
              type="button"
              onClick={() => onSelectMix(mix)}
              className="group text-left rounded-xl border border-white/[0.08] bg-[#12141A] hover:bg-[#171A22] p-4 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF2E4C] cursor-pointer"
            >
              <div className="relative aspect-square rounded-lg overflow-hidden mb-3.5">
                <ArtworkImage
                  src={mix.coverImage}
                  alt={mix.title}
                  className="w-full h-full transition-transform duration-300 group-hover:scale-[1.03]"
                />
                <span className="absolute bottom-3 right-3 w-10 h-10 rounded-full bg-[#FF2E4C] text-white flex items-center justify-center shadow-lg opacity-95 group-hover:scale-105 transition-transform">
                  <Play className="w-4 h-4 fill-white ml-0.5" />
                </span>
              </div>

              <div className="min-w-0">
                <h3 className="text-sm font-display font-semibold text-white truncate">
                  {mix.title}
                </h3>
                <p className="text-xs text-zinc-400 mt-1 line-clamp-1">{mix.subtitle}</p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Live Stations / Recently Played */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Radio className="w-4 h-4 text-[#FF2E4C]" />
            <h2 className="text-lg font-display font-semibold text-white">
              {isPro && recentHistory.length > 0 ? 'Recently Played' : '24/7 Music Streams'}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onPlayTrackList(featuredTracks, 0)}
            className="text-xs font-medium text-zinc-300 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Play all
          </button>
        </div>

        <div className="rounded-xl border border-white/[0.08] bg-[#111318] p-2 divide-y divide-white/[0.04]">
          {featuredTracks.map((track, idx) => (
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
      </section>
    </div>
  );
}
