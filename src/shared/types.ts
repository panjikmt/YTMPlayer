export interface Track {
  id: string;
  title: string;
  artist: string;
  channelUrl?: string | null;
  duration: number | null; // seconds; null for live streams
  thumbnail: string;
  url: string;
  isLive?: boolean;
  viewCount?: number | null;
  playedAs?: 'song' | 'playlist';
}

export interface PlaylistResolution {
  kind: 'playlist' | 'single';
  title: string;
  description?: string;
  author?: string;
  playlistId?: string;
  startVideoId?: string;
  sourceUrl: string;
  tracks: Track[];
}

export interface StreamInfoResponse {
  videoId: string;
  engine: 'audio' | 'iframe';
  audioUrl?: string;
  ext?: string;
  abr?: number;
  title?: string;
  duration?: number | null;
  reason?: string;
  hasCookies?: boolean;
}

export type RepeatMode = 'off' | 'all' | 'one';

export type PlaybackEngineMode = 'audio' | 'iframe';

export type StageMode = 'audio' | 'video';

export type ActiveNavView = 'discover' | 'search' | 'playlist' | 'library' | 'liked';

export interface UserPlaylist {
  id: string;
  name: string;
  createdAt: number;
  tracks: Track[];
}

export interface LyricLine {
  time: number; // seconds
  text: string;
}

export interface LyricsPayload {
  synced: LyricLine[];
  plain: string | null;
  trackName?: string;
  artistName?: string;
}

export interface EqPreset {
  id: string;
  name: string;
  gains: number[]; // 10 bands: 32, 64, 125, 250, 500, 1k, 2k, 4k, 8k, 16k
}

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const EQ_PRESETS: EqPreset[] = [
  { id: 'flat', name: 'Flat Studio', gains: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { id: 'bass', name: 'Deep Bass', gains: [6, 5, 4, 2, 0, 0, 0, 1, 2, 2] },
  { id: 'vocal', name: 'Vocal Clarity', gains: [-2, -1, 0, 2, 4, 4, 3, 2, 0, -1] },
  { id: 'warmth', name: 'Analog Warmth', gains: [3, 2, 2, 1, 0, -1, -1, 0, 1, 1] },
  { id: 'electronic', name: 'Electronic Club', gains: [5, 4, 2, 0, -1, 1, 2, 3, 4, 4] },
  { id: 'acoustic', name: 'Acoustic Room', gains: [2, 1, 1, 2, 2, 1, 2, 3, 2, 1] },
];

export interface CuratedMix {
  id: string;
  title: string;
  subtitle: string;
  query: string;
  coverImage: string;
  mode: 'search' | 'playlist';
}

export interface SearchHistoryEntry {
  query: string;
  timestamp: number;
}

export type ProPlanId = 'monthly' | 'yearly' | 'lifetime';

export interface ProPlan {
  id: ProPlanId;
  sku: string;
  name: string;
  billingType: 'subs' | 'inapp';
  intervalLabel: string;
  fallbackPriceText: string;
  currencyCode: string;
  amountValue: string;
  badge?: string;
}

export interface BillingEntitlement {
  active: boolean;
  planId: ProPlanId;
  sku: string;
  source: 'google_play' | 'preview_sandbox';
  purchaseToken?: string;
  token: string;
  activatedAt: number;
  expiresAt: number | null; // null for lifetime
}

export interface BillingStatusResponse {
  googlePlayConfigured: boolean;
  packageName: string | null;
  hasAssetLinks: boolean;
  previewBillingAvailable: boolean;
  billingMethod: string;
  plans: ProPlan[];
}

export interface UserSessionData {
  userId: string;
  displayName: string;
  createdAt: number;
  playHistory: Track[];
  searchHistory: SearchHistoryEntry[];
  likedTracks: Track[];
  userPlaylists: UserPlaylist[];
  queue: Track[];
  currentIndex: number;
  autoMixEnabled: boolean;
  volume: number;
  entitlement?: BillingEntitlement | null;
}

export interface RecommendationResponse {
  title: string;
  reason: string;
  tracks: Track[];
}


