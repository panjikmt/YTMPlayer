import { useCallback, useEffect, useState } from 'react';
import type {
  BillingEntitlement,
  Track,
  UserPlaylist,
  UserSessionData,
} from '../shared/types';
import { hasProEntitlement, shouldRecordHistory } from '../utils/monetization';
import {
  createEmptyUserSession,
  recordPlayedTrack,
  recordSearchQuery,
  removeSearchQuery,
} from '../utils/recommendations';

const SESSIONS_MAP_KEY = 'ytm_user_sessions_v1';
const ACTIVE_USER_KEY = 'ytm_active_user_id_v1';

// Legacy v1 keys for seamless migration into the default user session
const LEGACY_LIKED_KEY = 'ytm_player_liked_v1';
const LEGACY_HISTORY_KEY = 'ytm_player_history_v1';
const LEGACY_PLAYLISTS_KEY = 'ytm_player_playlists_v1';
const LEGACY_QUEUE_KEY = 'ytm_player_queue_v1';

interface SessionStore {
  activeUserId: string;
  sessions: Record<string, UserSessionData>;
}

function loadInitialStore(): SessionStore {
  try {
    const rawSessions = localStorage.getItem(SESSIONS_MAP_KEY);
    const savedActiveId = localStorage.getItem(ACTIVE_USER_KEY);
    if (rawSessions) {
      const parsed = JSON.parse(rawSessions) as Record<string, UserSessionData>;
      const ids = Object.keys(parsed);
      if (ids.length > 0) {
        const activeUserId =
          savedActiveId && parsed[savedActiveId] ? savedActiveId : ids[0];
        return { activeUserId, sessions: parsed };
      }
    }
  } catch {
    // ignore storage errors
  }

  // Create default user session (migrating any pre-existing browser data)
  const defaultId = `user_${Date.now().toString(36)}`;
  const session = createEmptyUserSession(defaultId, 'Default User');

  try {
    const liked = localStorage.getItem(LEGACY_LIKED_KEY);
    if (liked) session.likedTracks = JSON.parse(liked) as Track[];
    const hist = localStorage.getItem(LEGACY_HISTORY_KEY);
    if (hist) session.playHistory = JSON.parse(hist) as Track[];
    const pls = localStorage.getItem(LEGACY_PLAYLISTS_KEY);
    if (pls) session.userPlaylists = JSON.parse(pls) as UserPlaylist[];
    const qRaw = localStorage.getItem(LEGACY_QUEUE_KEY);
    if (qRaw) {
      const qParsed = JSON.parse(qRaw) as { queue?: Track[]; currentIndex?: number };
      if (Array.isArray(qParsed.queue)) session.queue = qParsed.queue;
      if (typeof qParsed.currentIndex === 'number') session.currentIndex = qParsed.currentIndex;
    }
  } catch {
    // ignore migration parse issues
  }

  return {
    activeUserId: defaultId,
    sessions: { [defaultId]: session },
  };
}

export function useUserSessions() {
  const [store, setStore] = useState<SessionStore>(loadInitialStore);

  useEffect(() => {
    try {
      localStorage.setItem(SESSIONS_MAP_KEY, JSON.stringify(store.sessions));
      localStorage.setItem(ACTIVE_USER_KEY, store.activeUserId);
    } catch {
      // ignore quota errors
    }
  }, [store]);

  const activeSession =
    store.sessions[store.activeUserId] || Object.values(store.sessions)[0];

  const isPro = hasProEntitlement(activeSession.entitlement);
  const allUsers = Object.values(store.sessions).sort((a, b) => a.createdAt - b.createdAt);

  const updateActiveSession = useCallback(
    (updater: (prev: UserSessionData) => UserSessionData) => {
      setStore((prev) => {
        const current = prev.sessions[prev.activeUserId];
        if (!current) return prev;
        return {
          ...prev,
          sessions: {
            ...prev.sessions,
            [prev.activeUserId]: updater(current),
          },
        };
      });
    },
    []
  );

  const setEntitlement = useCallback(
    (entitlement: BillingEntitlement | null) => {
      updateActiveSession((s) => ({
        ...s,
        entitlement,
      }));
    },
    [updateActiveSession]
  );

  // Monetized: Play History saving is active only when user has YTM Pro
  const addPlayHistory = useCallback(
    (track: Track, playedAs?: 'song' | 'playlist') => {
      updateActiveSession((s) => {
        if (!shouldRecordHistory(hasProEntitlement(s.entitlement))) return s;
        return {
          ...s,
          playHistory: recordPlayedTrack(s.playHistory, track, playedAs, 50),
        };
      });
    },
    [updateActiveSession]
  );

  const clearPlayHistory = useCallback(() => {
    updateActiveSession((s) => ({ ...s, playHistory: [] }));
  }, [updateActiveSession]);

  // Monetized: Search History saving is active only when user has YTM Pro
  const addSearchHistory = useCallback(
    (query: string) => {
      updateActiveSession((s) => {
        if (!shouldRecordHistory(hasProEntitlement(s.entitlement))) return s;
        return {
          ...s,
          searchHistory: recordSearchQuery(s.searchHistory, query, Date.now(), 20),
        };
      });
    },
    [updateActiveSession]
  );

  const deleteSearchHistoryItem = useCallback(
    (query: string) => {
      updateActiveSession((s) => ({
        ...s,
        searchHistory: removeSearchQuery(s.searchHistory, query),
      }));
    },
    [updateActiveSession]
  );

  const clearSearchHistory = useCallback(() => {
    updateActiveSession((s) => ({ ...s, searchHistory: [] }));
  }, [updateActiveSession]);

  const toggleLikeTrack = useCallback(
    (track: Track) => {
      updateActiveSession((s) => {
        const exists = s.likedTracks.some((t) => t.id === track.id);
        return {
          ...s,
          likedTracks: exists
            ? s.likedTracks.filter((t) => t.id !== track.id)
            : [track, ...s.likedTracks],
        };
      });
    },
    [updateActiveSession]
  );

  const createPlaylist = useCallback(
    (name: string, initialTracks: Track[] = []) => {
      const id = `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const newPl: UserPlaylist = {
        id,
        name,
        createdAt: Date.now(),
        tracks: initialTracks,
      };
      updateActiveSession((s) => ({
        ...s,
        userPlaylists: [newPl, ...s.userPlaylists],
      }));
      return id;
    },
    [updateActiveSession]
  );

  const deletePlaylist = useCallback(
    (playlistId: string) => {
      updateActiveSession((s) => ({
        ...s,
        userPlaylists: s.userPlaylists.filter((p) => p.id !== playlistId),
      }));
    },
    [updateActiveSession]
  );

  const addTracksToPlaylist = useCallback(
    (playlistId: string, tracks: Track[]) => {
      updateActiveSession((s) => ({
        ...s,
        userPlaylists: s.userPlaylists.map((pl) => {
          if (pl.id !== playlistId) return pl;
          const existing = new Set(pl.tracks.map((t) => t.id));
          const fresh = tracks.filter((t) => !existing.has(t.id));
          return { ...pl, tracks: [...pl.tracks, ...fresh] };
        }),
      }));
    },
    [updateActiveSession]
  );

  const removeTrackFromPlaylist = useCallback(
    (playlistId: string, trackId: string) => {
      updateActiveSession((s) => ({
        ...s,
        userPlaylists: s.userPlaylists.map((pl) =>
          pl.id === playlistId
            ? { ...pl, tracks: pl.tracks.filter((t) => t.id !== trackId) }
            : pl
        ),
      }));
    },
    [updateActiveSession]
  );

  const setSessionQueue = useCallback(
    (queue: Track[], currentIndex: number) => {
      updateActiveSession((s) => ({
        ...s,
        queue: queue.slice(0, 100),
        currentIndex,
      }));
    },
    [updateActiveSession]
  );

  const setAutoMixEnabled = useCallback(
    (enabled: boolean) => {
      updateActiveSession((s) => ({ ...s, autoMixEnabled: enabled }));
    },
    [updateActiveSession]
  );

  const switchUser = useCallback((userId: string) => {
    setStore((prev) => {
      if (!prev.sessions[userId]) return prev;
      return { ...prev, activeUserId: userId };
    });
  }, []);

  const createUserProfile = useCallback((displayName: string) => {
    const clean = displayName.trim();
    if (!clean) return;
    const id = `user_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 5)}`;
    const newSession = createEmptyUserSession(id, clean);
    setStore((prev) => ({
      activeUserId: id,
      sessions: {
        ...prev.sessions,
        [id]: newSession,
      },
    }));
  }, []);

  const deleteUserProfile = useCallback((userId: string) => {
    setStore((prev) => {
      const ids = Object.keys(prev.sessions);
      if (ids.length <= 1) return prev;
      const nextSessions = { ...prev.sessions };
      delete nextSessions[userId];
      const nextActive =
        prev.activeUserId === userId ? Object.keys(nextSessions)[0] : prev.activeUserId;
      return {
        activeUserId: nextActive,
        sessions: nextSessions,
      };
    });
  }, []);

  return {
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
    updateActiveSession,
    switchUser,
    createUserProfile,
    deleteUserProfile,
  };
}
