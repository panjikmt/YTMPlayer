import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import type {
  LyricsPayload,
  PlaylistResolution,
  RecommendationResponse,
  StreamInfoResponse,
  Track,
} from '../shared/types';
import {
  cleanArtistName,
  cleanMusicTitle,
  filterRelatedTracks,
} from '../utils/recommendations';
import { recordDownloadPlay } from './downloadCleanup';
import { parseLrcLyrics, parseYouTubeInput } from '../utils/youtubeUrl';

const PROJECT_ROOT = process.cwd();
const YTDLP_BIN_NAME = process.platform === 'win32' ? 'yt-dlp.exe' : 'yt-dlp';
const FFMPEG_BIN_NAME = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
const LOCAL_YTDLP_BIN = path.join(PROJECT_ROOT, 'bin', YTDLP_BIN_NAME);
const LOCAL_FFMPEG_BIN = path.join(PROJECT_ROOT, 'bin', FFMPEG_BIN_NAME);
const DATA_DIR = path.join(PROJECT_ROOT, '.ytm-data');
const COOKIES_FILE = path.join(DATA_DIR, 'cookies.txt');

const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;
const PLAYLIST_ID_REGEX = /^[a-zA-Z0-9_-]{10,}$/;

interface CachedStream {
  audioUrl: string;
  ext: string;
  abr?: number;
  title: string;
  duration: number | null;
  mimeType: string;
  expiresAt: number;
}

const streamCache = new Map<string, CachedStream>();
const localStreamCache = new Map<string, { filePath: string; expiresAt: number }>();
const searchCache = new Map<string, { tracks: Track[]; expiresAt: number }>();
const relatedCache = new Map<string, { tracks: Track[]; expiresAt: number }>();

let resolvedBinPromise: Promise<string> | null = null;

function checkCommandExists(cmd: string, args: string[]): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn(cmd, args, {
      stdio: 'ignore',
      shell: process.platform === 'win32',
    });
    proc.on('close', (code) => resolve(code === 0));
    proc.on('error', () => resolve(false));
  });
}

async function resolveDownloadAssetName(): Promise<string> {
  if (process.platform === 'win32') return 'yt-dlp.exe';

  const hasPython =
    (await checkCommandExists('python3', ['--version'])) ||
    (await checkCommandExists('python', ['--version']));

  if (process.platform === 'darwin') {
    return hasPython ? 'yt-dlp' : 'yt-dlp_macos';
  }
  if (hasPython) return 'yt-dlp';
  return process.arch === 'arm64' ? 'yt-dlp_linux_aarch64' : 'yt-dlp_linux';
}

export async function ensureYtDlpBinary(): Promise<string> {
  if (resolvedBinPromise) return resolvedBinPromise;

  resolvedBinPromise = (async () => {
    if (fs.existsSync(LOCAL_YTDLP_BIN)) {
      return LOCAL_YTDLP_BIN;
    }

    // Check if global yt-dlp exists
    const lookupCmd = process.platform === 'win32' ? 'where' : 'which';
    const systemCheck = await new Promise<string | null>((resolve) => {
      const proc = spawn(lookupCmd, ['yt-dlp']);
      let out = '';
      proc.stdout.on('data', (chunk) => {
        out += String(chunk);
      });
      proc.on('close', (code) => {
        const firstLine = out.trim().split(/\r?\n/)[0]?.trim();
        if (code === 0 && firstLine) resolve(firstLine);
        else resolve(null);
      });
      proc.on('error', () => resolve(null));
    });

    if (systemCheck) return systemCheck;

    // Auto-download official yt-dlp binary into ./bin/
    const assetName = await resolveDownloadAssetName();
    fs.mkdirSync(path.dirname(LOCAL_YTDLP_BIN), { recursive: true });
    const response = await fetch(
      `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${assetName}`,
      { redirect: 'follow' }
    );
    if (!response.ok) {
      throw new Error(`Failed to download yt-dlp binary (${assetName}): HTTP ${response.status}`);
    }
    const arrayBuffer = await response.arrayBuffer();
    fs.writeFileSync(LOCAL_YTDLP_BIN, Buffer.from(arrayBuffer), { mode: 0o755 });
    if (process.platform !== 'win32') {
      fs.chmodSync(LOCAL_YTDLP_BIN, 0o755);
    }
    return LOCAL_YTDLP_BIN;
  })();

  return resolvedBinPromise;
}

export function getCookiesStatus(): { hasCookies: boolean; lineCount: number } {
  if (!fs.existsSync(COOKIES_FILE)) {
    return { hasCookies: false, lineCount: 0 };
  }
  try {
    const content = fs.readFileSync(COOKIES_FILE, 'utf8');
    const lines = content
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'));
    return { hasCookies: lines.length > 0, lineCount: lines.length };
  } catch {
    return { hasCookies: false, lineCount: 0 };
  }
}

export function saveCookiesContent(content: string): { hasCookies: boolean; lineCount: number } {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(COOKIES_FILE, content.trim() + '\n', { mode: 0o600 });
  streamCache.clear();
  return getCookiesStatus();
}

export function clearCookiesContent(): { hasCookies: boolean; lineCount: number } {
  if (fs.existsSync(COOKIES_FILE)) {
    fs.unlinkSync(COOKIES_FILE);
  }
  streamCache.clear();
  return { hasCookies: false, lineCount: 0 };
}

function getCookieArgs(): string[] {
  const status = getCookiesStatus();
  return status.hasCookies ? ['--cookies', COOKIES_FILE] : [];
}

function getCookieHeader(): string {
  const status = getCookiesStatus();
  if (!status.hasCookies) return '';
  try {
    const content = fs.readFileSync(COOKIES_FILE, 'utf8');
    const cookies = content
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('#'))
      .map((l) => {
        const parts = l.split(/\s+/);
        if (parts.length >= 7) {
          return `${parts[5]}=${parts[6]}`;
        }
        return null;
      })
      .filter((c): c is string => c !== null);
    return cookies.join('; ');
  } catch {
    return '';
  }
}

function runYtDlp(args: string[], timeoutMs = 25000): Promise<{ stdout: string; stderr: string; code: number }> {
  return new Promise(async (resolve, reject) => {
    let bin: string;
    try {
      bin = await ensureYtDlpBinary();
    } catch (err) {
      reject(err);
      return;
    }

    const child = spawn(bin, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
    });

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        child.kill('SIGKILL');
        reject(new Error('yt-dlp command timed out'));
      }
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });

    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });

    child.on('error', (err) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        reject(err);
      }
    });

    child.on('close', (code) => {
      if (!settled) {
        settled = true;
        clearTimeout(timer);
        resolve({ stdout, stderr, code: code ?? 1 });
      }
    });
  });
}

function pickThumbnail(entry: Record<string, unknown>, videoId: string): string {
  const thumbs = Array.isArray(entry.thumbnails) ? entry.thumbnails : [];
  // Prefer high-res square-friendly or 16:9 thumbnail without broken parameters
  for (let i = thumbs.length - 1; i >= 0; i--) {
    const t = thumbs[i] as { url?: unknown };
    if (typeof t?.url === 'string' && t.url.startsWith('http')) {
      return t.url;
    }
  }
  if (typeof entry.thumbnail === 'string' && entry.thumbnail.startsWith('http')) {
    return entry.thumbnail;
  }
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

function normalizeEntry(raw: Record<string, unknown>): Track | null {
  const id = typeof raw.id === 'string' ? raw.id : '';
  if (!VIDEO_ID_REGEX.test(id)) return null;

  const title = typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim() : 'Untitled Track';
  if (title === '[Private video]' || title === '[Deleted video]') return null;

  const artist =
    (typeof raw.channel === 'string' && raw.channel.trim()) ||
    (typeof raw.uploader === 'string' && raw.uploader.trim()) ||
    'YouTube Music';

  const duration =
    typeof raw.duration === 'number' && Number.isFinite(raw.duration) ? raw.duration : null;

  const liveStatus = typeof raw.live_status === 'string' ? raw.live_status : '';
  const isLive = Boolean(raw.is_live) || liveStatus === 'is_live';

  const viewCount =
    typeof raw.view_count === 'number' && Number.isFinite(raw.view_count) ? raw.view_count : null;

  return {
    id,
    title,
    artist,
    channelUrl: typeof raw.channel_url === 'string' ? raw.channel_url : null,
    duration,
    thumbnail: pickThumbnail(raw, id),
    url: `https://www.youtube.com/watch?v=${id}`,
    isLive,
    viewCount,
  };
}

export async function searchYouTube(query: string, limit = 18): Promise<Track[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) return [];

  const cacheKey = `${cleanQuery.toLowerCase()}::${limit}`;
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.tracks;
  }

  const safeLimit = Math.min(Math.max(1, limit), 30);
  const args = [
    '--flat-playlist',
    '--dump-single-json',
    '--no-warnings',
    '--ignore-errors',
    `ytsearch${safeLimit}:${cleanQuery}`,
  ];

  const { stdout, code, stderr } = await runYtDlp(args, 25000);
  if (code !== 0 && !stdout.trim()) {
    throw new Error(stderr.trim() || 'Search failed in yt-dlp');
  }

  const data = JSON.parse(stdout) as { entries?: Record<string, unknown>[] };
  const entries = Array.isArray(data.entries) ? data.entries : [];
  const tracks = entries.map(normalizeEntry).filter((t): t is Track => t !== null);

  searchCache.set(cacheKey, {
    tracks,
    expiresAt: Date.now() + 5 * 60 * 1000,
  });

  return tracks;
}

async function fetchSingleVideoMetadata(videoId: string): Promise<Track> {
  if (!VIDEO_ID_REGEX.test(videoId)) {
    throw new Error('Invalid YouTube video ID');
  }

  // Try flat-playlist single search first (immune to player bot check)
  try {
    const { stdout } = await runYtDlp(
      ['--flat-playlist', '--dump-single-json', '--no-warnings', `ytsearch1:${videoId}`],
      18000
    );
    const data = JSON.parse(stdout) as { entries?: Record<string, unknown>[] };
    const first = Array.isArray(data.entries) ? data.entries[0] : undefined;
    if (first) {
      const normalized = normalizeEntry(first);
      if (normalized && normalized.id === videoId) {
        return normalized;
      }
    }
  } catch {
    // Fall through to oEmbed
  }

  // Reliable oEmbed fallback
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(
    `https://www.youtube.com/watch?v=${videoId}`
  )}&format=json`;
  const resp = await fetch(oembedUrl);
  if (resp.ok) {
    const meta = (await resp.json()) as {
      title?: string;
      author_name?: string;
      author_url?: string;
      thumbnail_url?: string;
    };
    return {
      id: videoId,
      title: meta.title?.trim() || `YouTube Track (${videoId})`,
      artist: meta.author_name?.trim() || 'YouTube',
      channelUrl: meta.author_url ?? null,
      duration: null,
      thumbnail: meta.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${videoId}`,
    };
  }

  return {
    id: videoId,
    title: `YouTube Track (${videoId})`,
    artist: 'YouTube',
    duration: null,
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    url: `https://www.youtube.com/watch?v=${videoId}`,
  };
}

export async function resolveYouTubeUrl(
  rawUrl: string,
  preferPlaylist = true
): Promise<PlaylistResolution> {
  const parsed = parseYouTubeInput(rawUrl);

  if (parsed.kind === 'search') {
    throw new Error('Input is not a valid YouTube or YouTube Music link');
  }

  if (parsed.kind === 'playlist' && preferPlaylist) {
    if (!PLAYLIST_ID_REGEX.test(parsed.playlistId)) {
      throw new Error('Invalid playlist ID');
    }

    const playlistUrl = `https://www.youtube.com/playlist?list=${parsed.playlistId}`;
    const args = [
      '--flat-playlist',
      '--dump-single-json',
      '--playlist-end',
      '100',
      '--no-warnings',
      '--ignore-errors',
      ...getCookieArgs(),
      playlistUrl,
    ];

    const { stdout, code, stderr } = await runYtDlp(args, 30000);
    if (code === 0 && stdout.trim()) {
      const data = JSON.parse(stdout) as {
        title?: string;
        description?: string;
        channel?: string;
        uploader?: string;
        entries?: Record<string, unknown>[];
      };
      const rawEntries = Array.isArray(data.entries) ? data.entries : [];
      const tracks = rawEntries.map(normalizeEntry).filter((t): t is Track => t !== null);

      if (tracks.length > 0) {
        return {
          kind: 'playlist',
          title: data.title?.trim() || 'YouTube Playlist',
          description: data.description?.trim() || undefined,
          author: data.channel?.trim() || data.uploader?.trim() || 'YouTube',
          playlistId: parsed.playlistId,
          startVideoId: parsed.videoId,
          sourceUrl: parsed.normalizedUrl,
          tracks,
        };
      }
    }

    // If playlist read failed (e.g. private RD mix without video) but videoId exists, fall back to single
    if (parsed.videoId) {
      const track = await fetchSingleVideoMetadata(parsed.videoId);
      return {
        kind: 'single',
        title: track.title,
        author: track.artist,
        startVideoId: track.id,
        sourceUrl: track.url,
        tracks: [track],
      };
    }

    throw new Error(stderr.trim() || 'Could not load tracks from this playlist');
  }

  const targetVideoId = parsed.kind === 'single' ? parsed.videoId : parsed.videoId!;
  const track = await fetchSingleVideoMetadata(targetVideoId);

  return {
    kind: 'single',
    title: track.title,
    author: track.artist,
    startVideoId: track.id,
    sourceUrl: track.url,
    tracks: [track],
  };
}

export async function getStreamInfo(videoId: string): Promise<StreamInfoResponse> {
  if (!VIDEO_ID_REGEX.test(videoId)) {
    throw new Error('Invalid video ID');
  }

  const cookieStatus = getCookiesStatus();
  const cached = streamCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) {
    return {
      videoId,
      engine: 'audio',
      audioUrl: `/api/stream/${videoId}`,
      ext: cached.ext,
      abr: cached.abr,
      title: cached.title,
      duration: cached.duration,
      hasCookies: cookieStatus.hasCookies,
    };
  }

  const args = [
    '--js-runtimes',
    'node',
    '--no-playlist',
    '--dump-single-json',
    '--no-warnings',
    '-f',
    'bestaudio[ext=m4a]/bestaudio[ext=webm]/bestaudio/best',
    ...getCookieArgs(),
    `https://www.youtube.com/watch?v=${videoId}`,
  ];

  try {
    const { stdout, code, stderr } = await runYtDlp(args, 22000);
    if (code === 0 && stdout.trim()) {
      const info = JSON.parse(stdout) as {
        url?: string;
        ext?: string;
        abr?: number;
        title?: string;
        duration?: number;
        acodec?: string;
      };

      if (info.url && info.url.startsWith('http')) {
        const ext = info.ext || 'm4a';
        const mimeType =
          ext === 'webm' ? 'audio/webm' : ext === 'mp3' ? 'audio/mpeg' : 'audio/mp4';
        streamCache.set(videoId, {
          audioUrl: info.url,
          ext,
          abr: info.abr,
          title: info.title || videoId,
          duration: typeof info.duration === 'number' ? info.duration : null,
          mimeType,
          expiresAt: Date.now() + 25 * 60 * 1000,
        });

        return {
          videoId,
          engine: 'audio',
          audioUrl: `/api/stream/${videoId}`,
          ext,
          abr: info.abr,
          title: info.title,
          duration: typeof info.duration === 'number' ? info.duration : null,
          hasCookies: cookieStatus.hasCookies,
        };
      }
    }

    const isBotCheck = /not a bot|confirm you|Sign in/i.test(stderr);
    return {
      videoId,
      engine: 'iframe',
      reason: isBotCheck ? 'youtube_bot_check' : 'stream_unavailable',
      hasCookies: cookieStatus.hasCookies,
    };
  } catch {
    return {
      videoId,
      engine: 'iframe',
      reason: 'extraction_timeout',
      hasCookies: cookieStatus.hasCookies,
    };
  }
}

export async function downloadStreamToLocal(videoId: string): Promise<string> {
  const cached = localStreamCache.get(videoId);
  if (cached && cached.expiresAt > Date.now() && fs.existsSync(cached.filePath)) {
    return cached.filePath;
  }

  const bin = await ensureYtDlpBinary();
  const tempDir = path.join(DATA_DIR, 'streams');
  fs.mkdirSync(tempDir, { recursive: true });
  const filePath = path.join(tempDir, `${videoId}.m4a`);

  const ffmpegArgs = fs.existsSync(LOCAL_FFMPEG_BIN)
    ? ['--ffmpeg-location', path.dirname(LOCAL_FFMPEG_BIN)]
    : [];

  const args = [
    '--js-runtimes',
    'node',
    '--no-playlist',
    '-f',
    'bestaudio[ext=m4a]/bestaudio/best',
    ...ffmpegArgs,
    '-o',
    filePath,
    ...getCookieArgs(),
    `https://www.youtube.com/watch?v=${videoId}`,
  ];

  const { code, stderr } = await runYtDlp(args, 120000);
  if (code !== 0 || !fs.existsSync(filePath)) {
    throw new Error(stderr.trim() || `Local download failed with code ${code}`);
  }

  localStreamCache.set(videoId, {
    filePath,
    expiresAt: Date.now() + 30 * 60 * 1000,
  });

  return filePath;
}

export async function proxyAudioStream(
  videoId: string,
  req: Request,
  res: Response
): Promise<void> {
  if (!VIDEO_ID_REGEX.test(videoId)) {
    res.status(400).json({ error: 'Invalid video ID' });
    return;
  }

  // 1. Try direct proxy stream from in-memory cache server first (no local disk download).
  // This streams the YouTube audio URL directly through /api/stream/:videoId without
  // saving to the device, so next/previous playback starts from the cache server.
  let cached = streamCache.get(videoId);
  if (!cached || cached.expiresAt <= Date.now()) {
    const info = await getStreamInfo(videoId);
    if (info.engine === 'audio') {
      cached = streamCache.get(videoId);
    }
  }

  if (cached?.audioUrl && getCookiesStatus().hasCookies) {
    const upstreamHeaders: Record<string, string> = {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      Referer: 'https://www.youtube.com/',
      Origin: 'https://www.youtube.com',
    };
    const cookieHeader = getCookieHeader();
    if (cookieHeader) upstreamHeaders.Cookie = cookieHeader;
    if (req.headers.range) {
      upstreamHeaders.Range = req.headers.range;
    }

    try {
      const upstream = await fetch(cached.audioUrl, { headers: upstreamHeaders });
      if (upstream.ok || upstream.status === 206) {
        return pipeUpstreamResponse(res, req, upstream, cached.mimeType);
      }
    } catch {
      // fall through to local cache / yt-dlp stream download below
    }
  }

  // 2. Serve from local disk cache if available (fallback when direct proxy is not possible)
  const localCached = localStreamCache.get(videoId);
  if (localCached && fs.existsSync(localCached.filePath)) {
    recordDownloadPlay(videoId);
    return serveLocalFile(res, localCached.filePath, 'audio/mp4', req.headers.range);
  }

  // 3. Stream while downloading via yt-dlp stdout (no waiting for full download)
  return streamYtDlpDownload(res, req, videoId);
}

async function pipeUpstreamResponse(
  res: Response,
  req: Request,
  upstream: any,
  mimeType: string
): Promise<void> {
  const status = (upstream as any).status;
  const headers = (upstream as any).headers;
  const body = (upstream as any).body;

  res.status(status);
  res.setHeader('Content-Type', headers.get('content-type') || mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  const contentLength = headers.get('content-length');
  if (contentLength) res.setHeader('Content-Length', contentLength);
  const contentRange = headers.get('content-range');
  if (contentRange) res.setHeader('Content-Range', contentRange);
  res.setHeader('Cache-Control', 'no-store');

  if (!body) {
    res.end();
    return;
  }

  const reader = body.getReader();
  const pump = async () => {
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!res.writableEnded) {
          res.write(Buffer.from(value));
        } else {
          await reader.cancel();
          break;
        }
      }
      if (!res.writableEnded) res.end();
    } catch {
      if (!res.writableEnded) res.end();
    }
  };

  req.on('close', () => {
    reader.cancel().catch(() => {});
  });

  await pump();
}

function streamYtDlpDownload(
  res: Response,
  req: Request,
  videoId: string
): Promise<void> {
  return new Promise((resolve, reject) => {
    (async () => {
      const bin = await ensureYtDlpBinary();
      const tempDir = path.join(DATA_DIR, 'streams');
      fs.mkdirSync(tempDir, { recursive: true });
      const tempFile = path.join(tempDir, `${videoId}.part`);
      const finalFile = path.join(tempDir, `${videoId}.m4a`);

      const ffmpegArgs = fs.existsSync(LOCAL_FFMPEG_BIN)
        ? ['--ffmpeg-location', path.dirname(LOCAL_FFMPEG_BIN)]
        : [];

      const args = [
        '--js-runtimes',
        'node',
        '--no-playlist',
        '-f',
        'bestaudio[ext=m4a]/bestaudio/best',
        ...ffmpegArgs,
        '-o',
        '-',
        ...getCookieArgs(),
        `https://www.youtube.com/watch?v=${videoId}`,
      ];

      const child = spawn(bin, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
      });

      res.setHeader('Content-Type', 'audio/mp4');
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Cache-Control', 'no-store');

      // Gracefully handle client disconnect / stream write errors so server never crashes.
      res.on('error', () => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        try {
          writeStream.end();
        } catch {
          // ignore
        }
        if (!settled) {
          settled = true;
          resolve();
        }
      });

      const writeStream = fs.createWriteStream(tempFile);
      let settled = false;

      child.stdout.on('data', (chunk) => {
        writeStream.write(chunk);
        if (!res.writableEnded) {
          try {
            res.write(chunk);
          } catch {
            // Response already ended (client disconnected). Stop writing.
          }
        }
      });

      child.stderr.on('data', () => {
        // ignore progress output
      });

      child.on('error', (err) => {
        if (!settled) {
          settled = true;
          writeStream.end();
          if (!res.writableEnded) res.end();
          reject(err);
        }
      });

      child.on('close', (code) => {
        if (settled) return;
        settled = true;
        writeStream.end();

        if (!res.writableEnded) {
          res.end();
        }

        if (code === 0 && fs.existsSync(tempFile)) {
          try {
            fs.renameSync(tempFile, finalFile);
            localStreamCache.set(videoId, {
              filePath: finalFile,
              expiresAt: Date.now() + 30 * 60 * 1000,
            });
            recordDownloadPlay(videoId);
          } catch {
            // ignore cache save failure
          }
        } else {
          try {
            fs.unlinkSync(tempFile);
          } catch {
            // ignore
          }
        }

        resolve();
      });

      req.on('close', () => {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore
        }
        writeStream.end();
        if (!res.writableEnded) res.end();
        if (!settled) {
          settled = true;
          resolve();
        }
      });
    })().catch((err) => {
      reject(err);
    });
  });
}

function serveLocalFile(
  res: Response,
  filePath: string,
  mimeType: string,
  rangeHeader?: string | string[]
): void {
  const stat = fs.statSync(filePath);
  const fileSize = stat.size;
  const ext = path.extname(filePath).toLowerCase();
  const contentType =
    ext === '.mp3' ? 'audio/mpeg' : ext === '.webm' ? 'audio/webm' : mimeType || 'audio/mp4';

  if (rangeHeader) {
    const range = Array.isArray(rangeHeader) ? rangeHeader[0] : rangeHeader;
    const match = /bytes=(\d+)-(\d*)/.exec(range);
    if (match) {
      const start = parseInt(match[1], 10);
      const end = match[2] ? parseInt(match[2], 10) : fileSize - 1;
      const chunkSize = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${fileSize}`);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Length', String(chunkSize));
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'no-store');
      const stream = fs.createReadStream(filePath, { start, end });
      stream.pipe(res);
      stream.on('error', () => {
        if (!res.writableEnded) res.end();
      });
      return;
    }
  }

  res.status(200);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Length', String(fileSize));
  res.setHeader('Content-Type', contentType);
  res.setHeader('Cache-Control', 'no-store');
  fs.createReadStream(filePath).pipe(res);
}

export async function downloadAudioTrack(
  videoId: string,
  format: 'm4a' | 'mp3',
  titleHint: string,
  res: Response
): Promise<void> {
  if (!VIDEO_ID_REGEX.test(videoId)) {
    res.status(400).json({ error: 'Invalid video ID' });
    return;
  }

  const bin = await ensureYtDlpBinary();
  const safeTitle = (titleHint || videoId).replace(/[^a-zA-Z0-9._ -]/g, '').trim() || videoId;
  const ext = format === 'mp3' ? 'mp3' : 'm4a';

  const ffmpegArgs = fs.existsSync(LOCAL_FFMPEG_BIN)
    ? ['--ffmpeg-location', path.dirname(LOCAL_FFMPEG_BIN)]
    : [];

  const args = [
    '--js-runtimes',
    'node',
    '--no-playlist',
    '-f',
    'bestaudio[ext=m4a]/bestaudio/best',
    '-x',
    '--audio-format',
    ext,
    ...ffmpegArgs,
    '-o',
    '-',
    ...getCookieArgs(),
    `https://www.youtube.com/watch?v=${videoId}`,
  ];

  const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  let headersSent = false;
  let errOutput = '';

  child.stderr.on('data', (chunk) => {
    errOutput += chunk.toString('utf8');
  });

  child.stdout.once('data', (firstChunk) => {
    headersSent = true;
    res.setHeader('Content-Type', ext === 'mp3' ? 'audio/mpeg' : 'audio/mp4');
    res.setHeader('Content-Disposition', `attachment; filename="${safeTitle}.${ext}"`);
    res.write(firstChunk);

    child.stdout.on('data', (chunk) => {
      if (!res.writableEnded) res.write(chunk);
    });
  });

  child.on('close', (code) => {
    if (!headersSent) {
      const needsCookies = /not a bot|Sign in/i.test(errOutput);
      res.status(needsCookies ? 403 : 500).json({
        error: needsCookies
          ? 'YouTube requires cookies.txt in Settings to download direct audio from this server IP.'
          : errOutput.trim() || `Download exited with code ${code}`,
      });
    } else if (!res.writableEnded) {
      res.end();
    }
  });
}

function cleanTrackTitleForLyrics(rawTitle: string): string {
  return rawTitle
    .replace(/\((official|music|lyric|lyrics|audio|video|hd|4k|hq|visualizer|live)[^)]*\)/gi, '')
    .replace(/\[(official|music|lyric|lyrics|audio|video|hd|4k|hq|visualizer|live)[^\]]*\]/gi, '')
    .replace(/ft\.|feat\./gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function fetchLyrics(title: string, artist: string): Promise<LyricsPayload> {
  const cleanedTitle = cleanTrackTitleForLyrics(title);
  const cleanedArtist = artist.replace(/- Topic$/i, '').trim();

  // Split "Artist - Song" if YouTube title uses dash format
  let queryTitle = cleanedTitle;
  let queryArtist = cleanedArtist;
  if (cleanedTitle.includes(' - ')) {
    const [maybeArtist, ...rest] = cleanedTitle.split(' - ');
    if (rest.length > 0 && maybeArtist.trim().length > 1) {
      queryArtist = maybeArtist.trim();
      queryTitle = rest.join(' - ').trim();
    }
  }

  const searchUrl = `https://lrclib.net/api/search?track_name=${encodeURIComponent(
    queryTitle
  )}&artist_name=${encodeURIComponent(queryArtist)}`;

  const resp = await fetch(searchUrl, {
    headers: { 'User-Agent': 'YTM-Player/1.0' },
  });

  if (!resp.ok) {
    return { synced: [], plain: null };
  }

  const results = (await resp.json()) as Array<{
    trackName?: string;
    artistName?: string;
    syncedLyrics?: string;
    plainLyrics?: string;
  }>;

  if (!Array.isArray(results) || results.length === 0) {
    // Retry with title-only search
    const fallbackResp = await fetch(
      `https://lrclib.net/api/search?q=${encodeURIComponent(queryTitle)}`,
      { headers: { 'User-Agent': 'YTM-Player/1.0' } }
    );
    if (!fallbackResp.ok) return { synced: [], plain: null };
    const fallbackResults = (await fallbackResp.json()) as typeof results;
    if (!Array.isArray(fallbackResults) || fallbackResults.length === 0) {
      return { synced: [], plain: null };
    }
    const best = fallbackResults.find((r) => r.syncedLyrics) || fallbackResults[0];
    return {
      synced: best.syncedLyrics ? parseLrcLyrics(best.syncedLyrics) : [],
      plain: best.plainLyrics || null,
      trackName: best.trackName,
      artistName: best.artistName,
    };
  }

  const best = results.find((r) => r.syncedLyrics) || results[0];
  return {
    synced: best.syncedLyrics ? parseLrcLyrics(best.syncedLyrics) : [],
    plain: best.plainLyrics || null,
    trackName: best.trackName,
    artistName: best.artistName,
  };
}

export async function getRelatedTracks(
  videoId: string,
  titleHint = '',
  artistHint = '',
  limit = 14
): Promise<Track[]> {
  if (!VIDEO_ID_REGEX.test(videoId)) {
    throw new Error('Invalid video ID');
  }

  const cacheKey = `${videoId}::${limit}`;
  const cached = relatedCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.tracks;
  }

  const exclude = new Set<string>([videoId]);
  let candidates: Track[] = [];

  // Primary strategy: YouTube Radio Mix (RD<videoId>) via yt-dlp --flat-playlist
  try {
    const mixUrl = `https://www.youtube.com/watch?v=${videoId}&list=RD${videoId}`;
    const { stdout, code } = await runYtDlp(
      [
        '--flat-playlist',
        '--dump-single-json',
        '--playlist-end',
        String(Math.min(25, limit + 6)),
        '--no-warnings',
        '--ignore-errors',
        ...getCookieArgs(),
        mixUrl,
      ],
      22000
    );

    if (code === 0 && stdout.trim()) {
      const data = JSON.parse(stdout) as { entries?: Record<string, unknown>[] };
      const entries = Array.isArray(data.entries) ? data.entries : [];
      candidates = entries.map(normalizeEntry).filter((t): t is Track => t !== null);
    }
  } catch {
    // Fall back to search-based related tracks
  }

  let related = filterRelatedTracks(candidates, exclude, limit);

  // Fallback/augment if RD mix returned fewer than 5 tracks (e.g. niche or live stream)
  if (related.length < 5) {
    const cleanTitle = cleanMusicTitle(titleHint);
    const cleanArtist = cleanArtistName(artistHint);
    const fallbackQuery =
      cleanArtist && cleanTitle
        ? `${cleanArtist} ${cleanTitle} similar songs`
        : cleanArtist
          ? `${cleanArtist} top songs mix`
          : cleanTitle || 'chill music mix';

    try {
      const searchResults = await searchYouTube(fallbackQuery, limit + 4);
      const existingIds = new Set<string>([videoId, ...related.map((t) => t.id)]);
      const extras = filterRelatedTracks(searchResults, existingIds, limit - related.length);
      related = [...related, ...extras];
    } catch {
      // keep whatever RD mix found
    }
  }

  if (related.length > 0) {
    relatedCache.set(cacheKey, {
      tracks: related,
      expiresAt: Date.now() + 15 * 60 * 1000,
    });
  }

  return related;
}

export async function getPersonalizedRecommendations(input: {
  seedTrack?: { id: string; title: string; artist: string } | null;
  topArtists?: string[];
  searchQueries?: string[];
  excludeIds?: string[];
  reason?: string;
}): Promise<RecommendationResponse> {
  const exclude = new Set<string>(input.excludeIds || []);
  const tasks: Promise<Track[]>[] = [];

  if (input.seedTrack && VIDEO_ID_REGEX.test(input.seedTrack.id)) {
    exclude.add(input.seedTrack.id);
    tasks.push(
      getRelatedTracks(input.seedTrack.id, input.seedTrack.title, input.seedTrack.artist, 10).catch(
        () => []
      )
    );
  }

  const primarySearch = input.searchQueries?.[0]?.trim();
  const primaryArtist = input.topArtists?.[0]?.trim();

  if (primarySearch) {
    tasks.push(searchYouTube(primarySearch, 8).catch(() => []));
  } else if (primaryArtist) {
    tasks.push(searchYouTube(`${primaryArtist} mix`, 8).catch(() => []));
  }

  if (input.topArtists && input.topArtists.length > 1) {
    tasks.push(searchYouTube(`${input.topArtists[1]} songs`, 6).catch(() => []));
  }

  const batches = await Promise.all(tasks);
  const interleaved: Track[] = [];
  const maxLen = batches.reduce((m, b) => Math.max(m, b.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const batch of batches) {
      if (batch[i]) interleaved.push(batch[i]);
    }
  }

  const tracks = filterRelatedTracks(interleaved, exclude, 12);

  return {
    title: 'Recommended For You',
    reason: input.reason || 'Curated from your session history',
    tracks,
  };
}

