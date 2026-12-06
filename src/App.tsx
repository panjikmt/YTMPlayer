import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Trash2, UserPlus, Users, X } from 'lucide-react';
import type {
  ActiveNavView,
  CuratedMix,
  PlaylistResolution,
  RecommendationResponse,
  Track,
} from './shared/types';
import {
  canSavePlaylist,
  canUsePersonalizedDiscover,
  type MonetizedFeature,
} from './utils/monetization';
import { buildRecommendationSeeds } from './utils/recommendations';
import { parseYouTubeInput } from './utils/youtubeUrl';
import { useAudioPlayer } from './hooks/useAudioPlayer';
import { useUserSessions } from './hooks/useUserSessions';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { DiscoverView } from './components/DiscoverView';
import { SearchView } from './components/SearchView';
import { PlaylistView } from './components/PlaylistView';
import { LibraryView } from './components/LibraryView';
import { PlayerDock } from './components/PlayerDock';
import { QueuePanel } from './components/QueuePanel';
import { NowPlayingDrawer } from './components/NowPlayingDrawer';
import { SettingsEqModal } from './components/SettingsEqModal';
import { BillingModal } from './components/BillingModal';

const PLAYBACK_RATES = [0.75, 1, 1.25, 1.5, 2];

export default function App() {
  const [activeView, setActiveView] = useState<ActiveNavView>('discover');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Command bar & search state
  const [commandQuery, setCommandQuery] = useState('');
  const [submittedSearchQuery, setSubmittedSearchQuery] = useState('');
  const [searchTracks, setSearchTracks] = useState<Track[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  // Resolved Link / Playlist state
  const [playlistResolution, setPlaylistResolution] = useState<PlaylistResolution | null>(null);
  const [playlistLoading, setPlaylistLoading] = useState(false);
  const [playlistError, setPlaylistError] = useState<string | null>(null);

  // Per-user persisted sessions (play history, search history, liked tracks, playlists, queue, Pro entitlement)
  const {
    activeSession,
    isPro,
    allUsers,
    setEntitlement,
    addPlayHistory,
    clearPlayHistory,
    addSearchHistory,
    deleteSearchHistoryItem,
    clearSearchHistory,
    toggleLikeTrack,
    createPlaylist,
    deletePlaylist,
    addTracksToPlaylist,
    removeTrackFromPlaylist,
    setSessionQueue,
    setAutoMixEnabled,
    switchUser,
    createUserProfile,
    deleteUserProfile,
  } = useUserSessions();

  // Discover personalized recommendations state (YTM Pro)
  const [recommendedTracks, setRecommendedTracks] = useState<Track[]>([]);
  const [recommendationReason, setRecommendationReason] = useState(
    'Personalized picks from your listening session'
  );
  const [recommendationsLoading, setRecommendationsLoading] = useState(false);
  const recRequestIdRef = useRef(0);

  const [selectedUserPlaylistId, setSelectedUserPlaylistId] = useState<string | null>(null);
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  const [isNowPlayingOpen, setIsNowPlayingOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isBillingOpen, setIsBillingOpen] = useState(false);
  const [highlightedProFeature, setHighlightedProFeature] = useState<MonetizedFeature | null>(null);
  const [isUserSwitcherOpen, setIsUserSwitcherOpen] = useState(false);
  const [newUserName, setNewUserName] = useState('');
  const [saveModalTracks, setSaveModalTracks] = useState<Track[] | null>(null);
  const [newModalPlaylistName, setNewModalPlaylistName] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const videoSlotRef = useRef<HTMLDivElement | null>(null);
  const ytHostWrapRef = useRef<HTMLDivElement | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? null : prev));
    }, 2400);
  }, []);

  const openUpgradeModal = useCallback((feature: MonetizedFeature | null = null) => {
    setHighlightedProFeature(feature);
    setIsBillingOpen(true);
  }, []);

  const requestSaveToPlaylist = useCallback(
    (tracks: Track[]) => {
      if (!canSavePlaylist(isPro)) {
        openUpgradeModal('save_playlist');
        return;
      }
      setSaveModalTracks(tracks);
    },
    [isPro, openUpgradeModal]
  );

  const player = useAudioPlayer({
    activeUserId: activeSession.userId,
    initialQueue: activeSession.queue,
    initialIndex: activeSession.currentIndex,
    autoMixEnabled: activeSession.autoMixEnabled,
    onTrackPlayed: addPlayHistory,
    onQueueSync: setSessionQueue,
  });

  const likedIds = useMemo(
    () => new Set(activeSession.likedTracks.map((t) => t.id)),
    [activeSession.likedTracks]
  );

  // Build personalized Discover recommendations from active user's play & search history (Pro only)
  const fetchRecommendations = useCallback(async () => {
    if (!canUsePersonalizedDiscover(isPro) || !activeSession.entitlement?.token) {
      recRequestIdRef.current += 1;
      setRecommendedTracks([]);
      setRecommendationsLoading(false);
      return;
    }

    const seeds = buildRecommendationSeeds(
      activeSession.playHistory,
      activeSession.searchHistory,
      activeSession.likedTracks
    );

    if (!seeds.seedTrack && seeds.searchQueries.length === 0 && seeds.topArtists.length === 0) {
      recRequestIdRef.current += 1;
      setRecommendedTracks([]);
      setRecommendationReason('Play any track or run a search to personalize recommendations');
      setRecommendationsLoading(false);
      return;
    }

    const reqId = ++recRequestIdRef.current;
    setRecommendationsLoading(true);
    setRecommendationReason(seeds.reason);

    try {
      const res = await fetch('/api/recommendations', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${activeSession.entitlement.token}`,
        },
        body: JSON.stringify({
          seedTrack: seeds.seedTrack
            ? {
                id: seeds.seedTrack.id,
                title: seeds.seedTrack.title,
                artist: seeds.seedTrack.artist,
              }
            : null,
          topArtists: seeds.topArtists,
          searchQueries: seeds.searchQueries,
          excludeIds: activeSession.playHistory.slice(0, 6).map((t) => t.id),
          reason: seeds.reason,
        }),
      });
      if (res.status === 403) {
        setEntitlement(null);
        setRecommendedTracks([]);
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as RecommendationResponse;
      if (reqId !== recRequestIdRef.current) return;
      setRecommendedTracks(Array.isArray(data.tracks) ? data.tracks : []);
      if (data.reason) setRecommendationReason(data.reason);
    } catch {
      // ignore transient recommendation errors
    } finally {
      if (reqId === recRequestIdRef.current) {
        setRecommendationsLoading(false);
      }
    }
  }, [
    activeSession.entitlement,
    activeSession.likedTracks,
    activeSession.playHistory,
    activeSession.searchHistory,
    isPro,
    setEntitlement,
  ]);

  const seedSignature = `${activeSession.userId}|${isPro ? 'pro' : 'free'}|${
    activeSession.playHistory[0]?.id ?? ''
  }|${activeSession.searchHistory[0]?.query ?? ''}|${activeSession.likedTracks[0]?.id ?? ''}`;

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchRecommendations();
    }, 250);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seedSignature]);

  // Verify stored token against running server on startup / user switch
  useEffect(() => {
    const token = activeSession.entitlement?.token;
    if (!token) return;
    let cancelled = false;
    fetch('/api/billing/verify-token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    })
      .then((res) => res.json())
      .then((data: { valid?: boolean }) => {
        if (!cancelled && data.valid === false) {
          setEntitlement(null);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeSession.userId, activeSession.entitlement?.token, setEntitlement]);

  // Position the persistent YouTube IFrame container over videoSlotRef when Video Stage is active,
  // or keep it tiny in corner (still mounted and un-hidden!) for uninterrupted background audio playback.
  useEffect(() => {
    const updateIframeGeometry = () => {
      const wrap = ytHostWrapRef.current;
      if (!wrap) return;
      const showVideo =
        player.engineMode === 'iframe' &&
        player.stageMode === 'video' &&
        isNowPlayingOpen &&
        videoSlotRef.current;

      if (showVideo && videoSlotRef.current) {
        const rect = videoSlotRef.current.getBoundingClientRect();
        wrap.style.position = 'fixed';
        wrap.style.left = `${rect.left}px`;
        wrap.style.top = `${rect.top}px`;
        wrap.style.width = `${rect.width}px`;
        wrap.style.height = `${rect.height}px`;
        wrap.style.opacity = '1';
        wrap.style.pointerEvents = 'auto';
        wrap.style.zIndex = '42';
      } else {
        wrap.style.position = 'fixed';
        wrap.style.left = '0px';
        wrap.style.top = '0px';
        wrap.style.width = '2px';
        wrap.style.height = '2px';
        wrap.style.opacity = '0.001';
        wrap.style.pointerEvents = 'none';
        wrap.style.zIndex = '-1';
      }
    };

    updateIframeGeometry();
    window.addEventListener('resize', updateIframeGeometry);
    window.addEventListener('scroll', updateIframeGeometry, true);
    return () => {
      window.removeEventListener('resize', updateIframeGeometry);
      window.removeEventListener('scroll', updateIframeGeometry, true);
    };
  }, [player.engineMode, player.stageMode, isNowPlayingOpen]);

  // Global keyboard shortcuts (Space, M, N, P, Q, ArrowLeft/Right)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (isEditing) return;

      if (e.code === 'Space') {
        e.preventDefault();
        player.togglePlayPause();
      } else if (e.key.toLowerCase() === 'm') {
        player.toggleMute();
      } else if (e.key.toLowerCase() === 'n') {
        player.nextTrack();
      } else if (e.key.toLowerCase() === 'p') {
        player.prevTrack();
      } else if (e.key.toLowerCase() === 'q') {
        setIsQueueOpen((o) => !o);
      } else if (e.key === 'ArrowRight' && player.currentTrack) {
        player.seekTo(player.currentTime + 10);
      } else if (e.key === 'ArrowLeft' && player.currentTrack) {
        player.seekTo(player.currentTime - 10);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [player]);

  const executeSearch = useCallback(
    async (query: string) => {
      const clean = query.trim();
      if (!clean) return;
      addSearchHistory(clean);
      setSelectedUserPlaylistId(null);
      setActiveView('search');
      setSubmittedSearchQuery(clean);
      setSearchLoading(true);
      setSearchError(null);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(clean)}&limit=18`);
        const data = (await res.json()) as { tracks?: Track[]; error?: string };
        if (!res.ok) throw new Error(data.error || 'Search request failed');
        setSearchTracks(data.tracks || []);
      } catch (err) {
        setSearchError(err instanceof Error ? err.message : 'Unable to search YouTube');
      } finally {
        setSearchLoading(false);
      }
    },
    [addSearchHistory]
  );

  const executeResolveUrl = useCallback(
    async (rawUrl: string, readPlaylist = true) => {
      setSelectedUserPlaylistId(null);
      setActiveView('playlist');
      setPlaylistLoading(true);
      setPlaylistError(null);
      try {
        const res = await fetch(
          `/api/resolve?url=${encodeURIComponent(rawUrl)}&playlist=${readPlaylist}`
        );
        const data = (await res.json()) as PlaylistResolution & { error?: string };
        if (!res.ok) throw new Error(data.error || 'Could not resolve YouTube URL');
        setPlaylistResolution(data);

        // If it's a single link, immediately play and auto-mix related tracks when enabled
        if (data.kind === 'single' && data.tracks.length > 0) {
          player.playTrackNow(data.tracks[0]);
          showToast(`Playing: ${data.tracks[0].title}`);
        } else if (data.kind === 'playlist') {
          showToast(`Loaded ${data.tracks.length} tracks from playlist`);
        }
      } catch (err) {
        setPlaylistError(err instanceof Error ? err.message : 'Could not load URL');
      } finally {
        setPlaylistLoading(false);
      }
    },
    [player, showToast]
  );

  const handleSubmitCommand = useCallback(
    (input: string) => {
      const classified = parseYouTubeInput(input);
      if (classified.kind === 'playlist' || classified.kind === 'single') {
        void executeResolveUrl(classified.normalizedUrl, true);
      } else {
        void executeSearch(classified.query);
      }
    },
    [executeResolveUrl, executeSearch]
  );

  const handleSelectMix = useCallback(
    async (mix: CuratedMix) => {
      setCommandQuery(mix.query);
      await executeSearch(mix.query);
    },
    [executeSearch]
  );

  const handleStartMix = useCallback(
    (track: Track) => {
      player.startRelatedMix(track);
      showToast(`Building related mix from "${track.title}"`);
    },
    [player, showToast]
  );

  const handleToggleAutoMix = useCallback(() => {
    const next = !activeSession.autoMixEnabled;
    setAutoMixEnabled(next);
    showToast(next ? 'Auto-Mix related songs enabled' : 'Auto-Mix disabled');
  }, [activeSession.autoMixEnabled, setAutoMixEnabled, showToast]);

  const cyclePlaybackRate = useCallback(() => {
    const idx = PLAYBACK_RATES.indexOf(player.playbackRate);
    const next = PLAYBACK_RATES[(idx + 1) % PLAYBACK_RATES.length];
    player.setPlaybackRate(next);
  }, [player]);

  const isLoadingBar = searchLoading || playlistLoading;

  return (
    <div className="min-h-screen bg-[#0A0B0E] text-[#F4F5F7] flex">
      {/* Persistent YouTube IFrame container kept mounted for seamless Audio/Video & background play */}
      <div
        ref={ytHostWrapRef}
        aria-hidden={!(player.engineMode === 'iframe' && player.stageMode === 'video' && isNowPlayingOpen)}
        className="overflow-hidden rounded-xl"
      >
        <div ref={player.ytContainerRef} className="w-full h-full" />
      </div>

      <Sidebar
        activeView={activeView}
        onNavigate={(view) => {
          setSelectedUserPlaylistId(null);
          setActiveView(view);
        }}
        userPlaylists={activeSession.userPlaylists}
        likedCount={activeSession.likedTracks.length}
        selectedUserPlaylistId={selectedUserPlaylistId}
        onSelectUserPlaylist={(id) => {
          setActiveView('library');
          setSelectedUserPlaylistId(id);
        }}
        onOpenCreatePlaylist={() => {
          setActiveView('library');
          setSelectedUserPlaylistId(null);
        }}
        isPro={isPro}
        onOpenBilling={() => openUpgradeModal(null)}
        onRequestUpgrade={openUpgradeModal}
        activeUserName={activeSession.displayName}
        onOpenUserSwitcher={() => setIsUserSwitcherOpen(true)}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col min-h-screen">
        <TopBar
          query={commandQuery}
          onQueryChange={setCommandQuery}
          onSubmitCommand={handleSubmitCommand}
          isPro={isPro}
          onOpenUpgrade={() => openUpgradeModal('history')}
          searchHistory={activeSession.searchHistory}
          onDeleteSearchHistory={deleteSearchHistoryItem}
          onClearSearchHistory={clearSearchHistory}
          isLoading={isLoadingBar}
          onOpenMenu={() => setMobileMenuOpen(true)}
          onOpenSettings={() => setIsSettingsOpen(true)}
          sleepSecondsLeft={player.sleepSecondsLeft}
          sleepMode={player.sleepMode}
        />

        <main className="flex-1 px-4 sm:px-8 pt-6 pb-28 max-w-[1280px] w-full mx-auto">
          {activeView === 'discover' ? (
            <DiscoverView
              isPro={isPro}
              onRequestUpgrade={openUpgradeModal}
              activeUserName={activeSession.displayName}
              recentHistory={activeSession.playHistory}
              searchHistory={activeSession.searchHistory}
              recommendedTracks={recommendedTracks}
              recommendationReason={recommendationReason}
              recommendationsLoading={recommendationsLoading}
              onRefreshRecommendations={() => void fetchRecommendations()}
              onDeleteSearchHistory={deleteSearchHistoryItem}
              currentTrackId={player.currentTrack?.id}
              isPlaying={player.isPlaying}
              likedIds={likedIds}
              onSelectMix={handleSelectMix}
              onQuickSearch={(q) => {
                setCommandQuery(q);
                void executeSearch(q);
              }}
              onLoadExamplePlaylist={(url) => {
                setCommandQuery(url);
                void executeResolveUrl(url, true);
              }}
              onPlayTrack={player.playTrackNow}
              onStartMix={handleStartMix}
              onPlayTrackList={(tracks, idx) => player.playTrackList(tracks, idx)}
              onTogglePlayPause={player.togglePlayPause}
              onToggleLike={toggleLikeTrack}
              onAddToQueue={(t) => {
                player.addToQueue(t);
                showToast(`Added "${t.title}" to queue`);
              }}
              onPlayNext={(t) => {
                player.playNextInQueue(t);
                showToast(`Playing "${t.title}" next`);
              }}
              onSaveToPlaylist={(t) => requestSaveToPlaylist([t])}
            />
          ) : activeView === 'search' ? (
            <SearchView
              query={submittedSearchQuery}
              tracks={searchTracks}
              isLoading={searchLoading}
              error={searchError}
              currentTrackId={player.currentTrack?.id}
              isPlaying={player.isPlaying}
              likedIds={likedIds}
              onPlayTrack={player.playTrackNow}
              onStartMix={handleStartMix}
              onPlayAll={(tracks) => player.playTrackList(tracks, 0)}
              onAddAllToQueue={(tracks) => {
                player.addToQueue(tracks);
                showToast(`Queued ${tracks.length} tracks`);
              }}
              onTogglePlayPause={player.togglePlayPause}
              onToggleLike={toggleLikeTrack}
              onAddToQueue={(t) => {
                player.addToQueue(t);
                showToast(`Added "${t.title}" to queue`);
              }}
              onPlayNext={(t) => {
                player.playNextInQueue(t);
                showToast(`Playing "${t.title}" next`);
              }}
              onSaveToPlaylist={(t) => requestSaveToPlaylist([t])}
              onQuickSearch={(q) => {
                setCommandQuery(q);
                void executeSearch(q);
              }}
            />
          ) : activeView === 'playlist' ? (
            <PlaylistView
              isPro={isPro}
              onRequestUpgrade={openUpgradeModal}
              resolution={playlistResolution}
              isLoading={playlistLoading}
              error={playlistError}
              currentTrackId={player.currentTrack?.id}
              isPlaying={player.isPlaying}
              likedIds={likedIds}
              onResolveUrl={(url, readPlaylist) => void executeResolveUrl(url, readPlaylist)}
              onPlayTrackList={(tracks, idx, shuffle) => player.playTrackList(tracks, idx, shuffle)}
              onPlayTrack={player.playTrackNow}
              onStartMix={handleStartMix}
              onAddAllToQueue={(tracks) => {
                player.addToQueue(tracks);
                showToast(`Queued ${tracks.length} tracks`);
              }}
              onSaveAsPlaylist={(name, tracks) => {
                if (!canSavePlaylist(isPro)) {
                  openUpgradeModal('save_playlist');
                  return;
                }
                createPlaylist(name, tracks);
                showToast(`Saved "${name}" to Library`);
              }}
              onTogglePlayPause={player.togglePlayPause}
              onToggleLike={toggleLikeTrack}
              onAddToQueue={(t) => {
                player.addToQueue(t);
                showToast(`Added "${t.title}" to queue`);
              }}
              onPlayNext={(t) => {
                player.playNextInQueue(t);
                showToast(`Playing "${t.title}" next`);
              }}
              onSaveToPlaylist={(t) => requestSaveToPlaylist([t])}
            />
          ) : (
            <LibraryView
              mode={activeView === 'liked' ? 'liked' : 'library'}
              isPro={isPro}
              onRequestUpgrade={openUpgradeModal}
              likedTracks={activeSession.likedTracks}
              historyTracks={activeSession.playHistory}
              userPlaylists={activeSession.userPlaylists}
              selectedPlaylistId={selectedUserPlaylistId}
              currentTrackId={player.currentTrack?.id}
              isPlaying={player.isPlaying}
              likedIds={likedIds}
              onSelectPlaylist={setSelectedUserPlaylistId}
              onCreatePlaylist={(name) => {
                if (!canSavePlaylist(isPro)) {
                  openUpgradeModal('save_playlist');
                  return;
                }
                createPlaylist(name);
                showToast(`Created "${name}"`);
              }}
              onDeletePlaylist={(id) => {
                deletePlaylist(id);
                showToast('Playlist deleted');
              }}
              onRemoveFromPlaylist={removeTrackFromPlaylist}
              onClearHistory={clearPlayHistory}
              onPlayTrack={player.playTrackNow}
              onStartMix={handleStartMix}
              onPlayTrackList={(tracks, idx, shuffle) => player.playTrackList(tracks, idx, shuffle)}
              onTogglePlayPause={player.togglePlayPause}
              onToggleLike={toggleLikeTrack}
              onAddToQueue={(t) => {
                player.addToQueue(t);
                showToast(`Added "${t.title}" to queue`);
              }}
              onPlayNext={(t) => {
                player.playNextInQueue(t);
                showToast(`Playing "${t.title}" next`);
              }}
              onSaveToPlaylist={(t) => requestSaveToPlaylist([t])}
            />
          )}
        </main>
      </div>

      <QueuePanel
        isOpen={isQueueOpen}
        isPro={isPro}
        queue={player.queue}
        currentIndex={player.currentIndex}
        isPlaying={player.isPlaying}
        autoMixEnabled={activeSession.autoMixEnabled}
        isAutoMixLoading={player.isAutoMixLoading}
        autoMixSeedTitle={player.autoMixSeedTitle}
        onToggleAutoMix={handleToggleAutoMix}
        onClose={() => setIsQueueOpen(false)}
        onPlayAtIndex={player.playAtIndex}
        onMoveItem={player.moveQueueItem}
        onRemoveItem={player.removeFromQueue}
        onClearQueue={player.clearQueue}
        onSaveQueueAsPlaylist={() => requestSaveToPlaylist(player.queue)}
      />

      <NowPlayingDrawer
        isOpen={isNowPlayingOpen}
        track={player.currentTrack}
        isPlaying={player.isPlaying}
        currentTime={player.currentTime}
        engineMode={player.engineMode}
        stageMode={player.stageMode}
        isLiked={player.currentTrack ? likedIds.has(player.currentTrack.id) : false}
        analyserRef={player.analyserRef}
        videoSlotRef={videoSlotRef}
        playerError={player.playerError}
        onClose={() => setIsNowPlayingOpen(false)}
        onSwitchStageMode={player.switchStageMode}
        onToggleLike={toggleLikeTrack}
        onSeek={player.seekTo}
      />

      <PlayerDock
        currentTrack={player.currentTrack}
        isPlaying={player.isPlaying}
        isBuffering={player.isBuffering}
        currentTime={player.currentTime}
        duration={player.duration}
        volume={player.volume}
        isMuted={player.isMuted}
        playbackRate={player.playbackRate}
        repeatMode={player.repeatMode}
        isShuffled={player.isShuffled}
        isLiked={player.currentTrack ? likedIds.has(player.currentTrack.id) : false}
        queueCount={player.queue.length}
        engineMode={player.engineMode}
        stageMode={player.stageMode}
        isNowPlayingOpen={isNowPlayingOpen}
        isQueueOpen={isQueueOpen}
        onTogglePlayPause={player.togglePlayPause}
        onPrev={player.prevTrack}
        onNext={player.nextTrack}
        onSeek={player.seekTo}
        onVolumeChange={player.setVolume}
        onToggleMute={player.toggleMute}
        onCyclePlaybackRate={cyclePlaybackRate}
        onToggleShuffle={player.toggleShuffle}
        onCycleRepeat={player.cycleRepeat}
        onToggleLike={toggleLikeTrack}
        onToggleNowPlaying={() => {
          if (player.currentTrack) setIsNowPlayingOpen((o) => !o);
        }}
        onToggleQueue={() => setIsQueueOpen((o) => !o)}
        onToggleStageMode={() => {
          const next = player.stageMode === 'video' ? 'audio' : 'video';
          player.switchStageMode(next);
          if (next === 'video' && player.currentTrack) {
            setIsNowPlayingOpen(true);
          }
        }}
      />

      <SettingsEqModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        eqGains={player.eqGains}
        onChangeEqGains={player.setEqGains}
        sleepMode={player.sleepMode}
        sleepSecondsLeft={player.sleepSecondsLeft}
        onSelectSleepTimer={player.selectSleepTimer}
        wakeLockActive={player.wakeLockActive}
        onToggleWakeLock={player.toggleWakeLock}
        isPro={isPro}
        onOpenBilling={() => openUpgradeModal(null)}
      />

      <BillingModal
        isOpen={isBillingOpen}
        onClose={() => setIsBillingOpen(false)}
        userId={activeSession.userId}
        userName={activeSession.displayName}
        isPro={isPro}
        entitlement={activeSession.entitlement}
        highlightedFeature={highlightedProFeature}
        onEntitlementUpdated={(nextEnt) => {
          setEntitlement(nextEnt);
          if (nextEnt) {
            showToast(`YTM Pro activated (${nextEnt.sku})`);
          }
        }}
      />

      {/* User Session Switcher Modal (isolated per-user history, searches, playlists & Pro entitlement) */}
      {isUserSwitcherOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="User Session Profiles"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#12141A] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#FF2E4C]" />
                <h2 className="text-base font-display font-bold text-white">User Sessions</h2>
              </div>
              <button
                type="button"
                onClick={() => setIsUserSwitcherOpen(false)}
                aria-label="Close user sessions modal"
                className="p-1.5 text-zinc-400 hover:text-white rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              Each user session keeps its own listening history, saved playlists, and Google Play
              subscription entitlement locally.
            </p>

            <div className="space-y-2 max-h-60 overflow-y-auto">
              {allUsers.map((user) => {
                const isActive = user.userId === activeSession.userId;
                return (
                  <div
                    key={user.userId}
                    className={`flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl border transition-colors ${
                      isActive
                        ? 'bg-white/[0.08] border-[#FF2E4C]/50'
                        : 'bg-white/[0.03] border-white/[0.06] hover:bg-white/[0.06]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        switchUser(user.userId);
                        setSelectedUserPlaylistId(null);
                        setIsUserSwitcherOpen(false);
                        showToast(`Switched session to ${user.displayName}`);
                      }}
                      className="flex items-center gap-2.5 flex-1 min-w-0 text-left cursor-pointer"
                    >
                      <span
                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 ${
                          isActive ? 'bg-[#FF2E4C] text-white' : 'bg-white/[0.08] text-zinc-400'
                        }`}
                      >
                        {isActive ? <Check className="w-3 h-3" /> : user.displayName.charAt(0).toUpperCase()}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-white truncate">
                          {user.displayName}
                          {user.entitlement?.active ? ' · Pro' : ''}
                        </p>
                        <p className="text-[11px] text-zinc-400 font-mono-tabular truncate">
                          {user.playHistory.length} played · {user.searchHistory.length} searches ·{' '}
                          {user.userPlaylists.length} playlists
                        </p>
                      </div>
                    </button>

                    {allUsers.length > 1 ? (
                      <button
                        type="button"
                        onClick={() => {
                          deleteUserProfile(user.userId);
                          showToast(`Removed session "${user.displayName}"`);
                        }}
                        aria-label={`Delete user session ${user.displayName}`}
                        className="p-1.5 text-zinc-500 hover:text-red-400 rounded cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = newUserName.trim();
                if (!clean) return;
                createUserProfile(clean);
                setNewUserName('');
                setSelectedUserPlaylistId(null);
                setIsUserSwitcherOpen(false);
                showToast(`Created session "${clean}"`);
              }}
              className="flex gap-2 pt-2 border-t border-white/[0.08]"
            >
              <input
                type="text"
                value={newUserName}
                onChange={(e) => setNewUserName(e.target.value)}
                placeholder="New user name..."
                aria-label="New user profile name"
                className="flex-1 h-9 px-3 rounded-lg bg-[#0A0B0E] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#FF2E4C]/70"
              />
              <button
                type="submit"
                disabled={!newUserName.trim()}
                className="h-9 px-3.5 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] disabled:opacity-45 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add User</span>
              </button>
            </form>
          </div>
        </div>
      ) : null}

      {/* Save to Playlist Modal (YTM Pro) */}
      {saveModalTracks && isPro ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Save track to playlist"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#12141A] p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-display font-bold text-white">Save to Playlist</h2>
              <button
                type="button"
                onClick={() => setSaveModalTracks(null)}
                aria-label="Close save to playlist modal"
                className="p-1.5 text-zinc-400 hover:text-white rounded-md cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {activeSession.userPlaylists.length > 0 ? (
              <div className="space-y-1.5 max-h-52 overflow-y-auto">
                {activeSession.userPlaylists.map((pl) => (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      addTracksToPlaylist(pl.id, saveModalTracks);
                      setSaveModalTracks(null);
                      showToast('Added to playlist');
                    }}
                    className="w-full flex items-center justify-between px-3 py-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] text-sm text-zinc-100 cursor-pointer"
                  >
                    <span className="truncate">{pl.name}</span>
                    <span className="text-xs font-mono-tabular text-zinc-400">
                      {pl.tracks.length}
                    </span>
                  </button>
                ))}
              </div>
            ) : null}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!newModalPlaylistName.trim()) return;
                createPlaylist(newModalPlaylistName.trim(), saveModalTracks);
                setNewModalPlaylistName('');
                setSaveModalTracks(null);
                showToast('Created playlist and added tracks');
              }}
              className="flex gap-2 pt-2 border-t border-white/[0.08]"
            >
              <input
                type="text"
                value={newModalPlaylistName}
                onChange={(e) => setNewModalPlaylistName(e.target.value)}
                placeholder="New playlist name..."
                aria-label="Create new playlist name"
                className="flex-1 h-9 px-3 rounded-lg bg-[#0A0B0E] border border-white/[0.1] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#FF2E4C]/70"
              />
              <button
                type="submit"
                disabled={!newModalPlaylistName.trim()}
                className="h-9 px-4 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] disabled:opacity-45 text-white text-xs font-medium cursor-pointer"
              >
                Create &amp; Save
              </button>
            </form>
          </div>
        </div>
      ) : null}

      {/* Non-intrusive toast */}
      {toastMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-24 right-6 z-50 px-4 py-2.5 rounded-lg bg-[#1A1E28] border border-white/[0.12] text-xs font-medium text-white shadow-xl"
        >
          {toastMessage}
        </div>
      ) : null}
    </div>
  );
}
