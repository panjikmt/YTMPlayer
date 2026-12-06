import type { LyricLine, Track } from '../shared/types';

export type ParsedYouTubeInput =
  | { kind: 'playlist'; playlistId: string; videoId?: string; normalizedUrl: string }
  | { kind: 'single'; videoId: string; normalizedUrl: string }
  | { kind: 'search'; query: string };

const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const PLAYLIST_ID_REGEX = /^[a-zA-Z0-9_-]{10,}$/;

const ALLOWED_YT_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'www.youtu.be',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

/**
 * Classifies a user-supplied string from the universal command bar into:
 * - playlist (direct playlist URL or watch URL containing &list=...)
 * - single (watch, shorts, live, embed, youtu.be, or bare 11-char video ID)
 * - search (free-text music search query)
 */
export function parseYouTubeInput(rawInput: string): ParsedYouTubeInput {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { kind: 'search', query: '' };
  }

  // Bare 11-character YouTube video ID
  if (VIDEO_ID_REGEX.test(trimmed) && !trimmed.includes(' ')) {
    return {
      kind: 'single',
      videoId: trimmed,
      normalizedUrl: `https://www.youtube.com/watch?v=${trimmed}`,
    };
  }

  // Attempt URL parsing (add https:// if protocol omitted on domain-like strings)
  let candidate = trimmed;
  if (/^(www\.|m\.|music\.)?(youtube\.com|youtu\.be)\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  if (/^https?:\/\//i.test(candidate)) {
    try {
      const parsed = new URL(candidate);
      const hostname = parsed.hostname.toLowerCase();

      if (ALLOWED_YT_HOSTS.has(hostname)) {
        const listParam = parsed.searchParams.get('list');
        const vParam = parsed.searchParams.get('v');
        let extractedVideoId: string | undefined;

        if (vParam && VIDEO_ID_REGEX.test(vParam)) {
          extractedVideoId = vParam;
        } else if (hostname.endsWith('youtu.be')) {
          const shortId = parsed.pathname.split('/').filter(Boolean)[0];
          if (shortId && VIDEO_ID_REGEX.test(shortId)) {
            extractedVideoId = shortId;
          }
        } else {
          const parts = parsed.pathname.split('/').filter(Boolean);
          if (parts.length >= 2 && ['shorts', 'live', 'embed', 'v'].includes(parts[0])) {
            if (VIDEO_ID_REGEX.test(parts[1])) {
              extractedVideoId = parts[1];
            }
          }
        }

        // Auto-read playlist whenever a valid list parameter exists
        if (listParam && PLAYLIST_ID_REGEX.test(listParam)) {
          const normalizedUrl = extractedVideoId
            ? `https://www.youtube.com/watch?v=${extractedVideoId}&list=${listParam}`
            : `https://www.youtube.com/playlist?list=${listParam}`;

          return {
            kind: 'playlist',
            playlistId: listParam,
            videoId: extractedVideoId,
            normalizedUrl,
          };
        }

        if (extractedVideoId) {
          return {
            kind: 'single',
            videoId: extractedVideoId,
            normalizedUrl: `https://www.youtube.com/watch?v=${extractedVideoId}`,
          };
        }
      }

      const listParam = parsed.searchParams.get('list');
      const vParam = parsed.searchParams.get('v');

      if (listParam && PLAYLIST_ID_REGEX.test(listParam)) {
        const hasVideo = vParam && VIDEO_ID_REGEX.test(vParam);
        const normalizedUrl = hasVideo
          ? `https://www.youtube.com/watch?v=${vParam}&list=${listParam}`
          : `https://www.youtube.com/playlist?list=${listParam}`;

        return {
          kind: 'playlist',
          playlistId: listParam,
          videoId: hasVideo ? vParam : undefined,
          normalizedUrl,
        };
      }

      if (vParam && VIDEO_ID_REGEX.test(vParam)) {
        return {
          kind: 'single',
          videoId: vParam,
          normalizedUrl: `https://www.youtube.com/watch?v=${vParam}`,
        };
      }
    } catch {
      // Fall back to search
    }
  }

  return { kind: 'search', query: trimmed };
}

export function formatDuration(seconds: number | null | undefined, isLive?: boolean): string {
  if (isLive) return 'LIVE';
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '--:--';
  }
  const totalSeconds = Math.floor(seconds);
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;

  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatTotalDuration(tracks: Track[]): string {
  const totalSec = tracks.reduce((acc, t) => acc + (t.duration && t.duration > 0 ? t.duration : 0), 0);
  if (totalSec <= 0) return '0m';
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  if (hrs > 0) {
    return `${hrs}h ${mins}m`;
  }
  return `${Math.max(1, mins)}m`;
}

export function formatViewCount(count: number | null | undefined): string {
  if (count === null || count === undefined || !Number.isFinite(count) || count < 0) {
    return '';
  }
  if (count >= 1_000_000_000) return `${(count / 1_000_000_000).toFixed(1).replace(/\.0$/, '')}B views`;
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M views`;
  if (count >= 1_000) return `${(count / 1_000).toFixed(1).replace(/\.0$/, '')}K views`;
  return `${count} views`;
}

/**
 * Deterministic-capable Fisher-Yates shuffle that keeps the currently playing track
 * pinned at index 0 if `anchorId` is provided.
 */
export function shuffleTracks(
  tracks: Track[],
  anchorId?: string,
  rng: () => number = Math.random
): Track[] {
  const copy = [...tracks];
  let anchorTrack: Track | undefined;

  if (anchorId) {
    const idx = copy.findIndex((t) => t.id === anchorId);
    if (idx !== -1) {
      [anchorTrack] = copy.splice(idx, 1);
    }
  }

  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }

  return anchorTrack ? [anchorTrack, ...copy] : copy;
}

export function moveTrackInQueue(tracks: Track[], fromIndex: number, toIndex: number): Track[] {
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= tracks.length ||
    toIndex >= tracks.length ||
    fromIndex === toIndex
  ) {
    return tracks;
  }
  const next = [...tracks];
  const [item] = next.splice(fromIndex, 1);
  next.splice(toIndex, 0, item);
  return next;
}

export function dedupeTracks(tracks: Track[]): Track[] {
  const seen = new Set<string>();
  const result: Track[] = [];
  for (const track of tracks) {
    if (!seen.has(track.id)) {
      seen.add(track.id);
      result.push(track);
    }
  }
  return result;
}

/**
 * Parses LRC format synced lyrics: `[mm:ss.xx] Lyric text`
 */
export function parseLrcLyrics(lrc: string): LyricLine[] {
  if (!lrc.trim()) return [];
  const lines: LyricLine[] = [];
  const tagRegex = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

  for (const rawLine of lrc.split('\n')) {
    const matches = [...rawLine.matchAll(tagRegex)];
    if (matches.length === 0) continue;
    const text = rawLine.replace(tagRegex, '').trim();
    if (!text) continue;

    for (const match of matches) {
      const mins = Number(match[1]);
      const secs = Number(match[2]);
      const fracStr = match[3] || '0';
      const frac = Number(fracStr.padEnd(3, '0')) / 1000;
      const time = mins * 60 + secs + frac;
      lines.push({ time, text });
    }
  }

  return lines.sort((a, b) => a.time - b.time);
}

export function findActiveLyricIndex(lines: LyricLine[], currentTime: number): number {
  if (lines.length === 0) return -1;
  let active = -1;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].time <= currentTime + 0.15) {
      active = i;
    } else {
      break;
    }
  }
  return active;
}
