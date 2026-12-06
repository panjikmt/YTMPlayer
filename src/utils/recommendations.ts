import type { SearchHistoryEntry, Track, UserSessionData } from '../shared/types';

export function cleanMusicTitle(rawTitle: string): string {
  return rawTitle
    .replace(/\((official|music|lyric|lyrics|audio|video|hd|4k|hq|visualizer|live)[^)]*\)/gi, '')
    .replace(/\[(official|music|lyric|lyrics|audio|video|hd|4k|hq|visualizer|live)[^\]]*\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cleanArtistName(rawArtist: string): string {
  return rawArtist.replace(/\s*-\s*Topic$/i, '').trim();
}

export function recordSearchQuery(
  history: SearchHistoryEntry[],
  rawQuery: string,
  now = Date.now(),
  maxItems = 20
): SearchHistoryEntry[] {
  const clean = rawQuery.trim();
  if (!clean) return history;

  const lower = clean.toLowerCase();
  const filtered = history.filter((entry) => entry.query.trim().toLowerCase() !== lower);
  return [{ query: clean, timestamp: now }, ...filtered].slice(0, maxItems);
}

export function removeSearchQuery(
  history: SearchHistoryEntry[],
  queryToRemove: string
): SearchHistoryEntry[] {
  const lower = queryToRemove.trim().toLowerCase();
  return history.filter((entry) => entry.query.trim().toLowerCase() !== lower);
}

export function recordPlayedTrack(
  history: Track[],
  track: Track,
  playedAs?: 'song' | 'playlist',
  maxItems = 50
): Track[] {
  const entry = { ...track, playedAs };
  return [entry, ...history.filter((t) => t.id !== track.id)].slice(0, maxItems);
}

export interface RecommendationSeeds {
  seedTrack: Track | null;
  searchQueries: string[];
  topArtists: string[];
  reason: string;
}

/**
 * Derives personalized recommendation seeds from a user's play history,
 * liked tracks, and search history.
 */
export function buildRecommendationSeeds(
  playHistory: Track[],
  searchHistory: SearchHistoryEntry[],
  likedTracks: Track[]
): RecommendationSeeds {
  // Prefer most recent non-live track in playHistory for rich YouTube RD Mix, else most recent track or liked track
  const seedTrack =
    playHistory.find((t) => !t.isLive) ||
    playHistory[0] ||
    likedTracks.find((t) => !t.isLive) ||
    likedTracks[0] ||
    null;

  // Rank artists by frequency across playHistory + likedTracks
  const artistCounts = new Map<string, { name: string; score: number }>();
  playHistory.slice(0, 20).forEach((t, idx) => {
    const clean = cleanArtistName(t.artist);
    if (!clean) return;
    const key = clean.toLowerCase();
    const prev = artistCounts.get(key);
    const weight = Math.max(1, 5 - Math.floor(idx / 3));
    artistCounts.set(key, { name: clean, score: (prev?.score ?? 0) + weight });
  });
  likedTracks.slice(0, 15).forEach((t) => {
    const clean = cleanArtistName(t.artist);
    if (!clean) return;
    const key = clean.toLowerCase();
    const prev = artistCounts.get(key);
    artistCounts.set(key, { name: clean, score: (prev?.score ?? 0) + 3 });
  });

  const topArtists = [...artistCounts.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((a) => a.name);

  const searchQueries = searchHistory.slice(0, 3).map((s) => s.query);

  const reasonParts: string[] = [];
  if (topArtists.length > 0) {
    reasonParts.push(topArtists.slice(0, 2).join(', '));
  }
  if (searchQueries.length > 0) {
    reasonParts.push(`"${searchQueries[0]}"`);
  }

  const reason =
    reasonParts.length > 0
      ? `Based on your session: ${reasonParts.join(' · ')}`
      : 'Personalized picks from your listening session';

  return {
    seedTrack,
    searchQueries,
    topArtists,
    reason,
  };
}

export function filterRelatedTracks(
  candidates: Track[],
  excludeIds: Set<string>,
  limit = 15
): Track[] {
  const seen = new Set<string>(excludeIds);
  const out: Track[] = [];
  for (const track of candidates) {
    if (!seen.has(track.id)) {
      seen.add(track.id);
      out.push(track);
      if (out.length >= limit) break;
    }
  }
  return out;
}

export function createEmptyUserSession(
  userId: string,
  displayName: string,
  now = Date.now()
): UserSessionData {
  return {
    userId,
    displayName: displayName.trim() || 'Listener',
    createdAt: now,
    playHistory: [],
    searchHistory: [],
    likedTracks: [],
    userPlaylists: [],
    queue: [],
    currentIndex: -1,
    autoMixEnabled: true,
    volume: 100,
    entitlement: null,
  };
}
