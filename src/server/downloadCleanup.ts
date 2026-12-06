import fs from 'node:fs';
import path from 'node:path';

const PROJECT_ROOT = process.cwd();
const DATA_DIR = path.join(PROJECT_ROOT, '.ytm-data');
const STREAMS_DIR = path.join(DATA_DIR, 'streams');
const PLAY_TIMESTAMPS_FILE = path.join(DATA_DIR, 'download-play-timestamps.json');

const DEFAULT_EXPIRY_DAYS = 14;
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const VIDEO_ID_REGEX = /^[a-zA-Z0-9_-]{11}$/;

function getExpiryDays(): number {
  const raw = process.env.DOWNLOAD_EXPIRY_DAYS;
  if (!raw) return DEFAULT_EXPIRY_DAYS;
  const parsed = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_EXPIRY_DAYS;
}

interface PlayTimestamps {
  [videoId: string]: number;
}

let timestampsCache: PlayTimestamps | null = null;

function loadPlayTimestamps(): PlayTimestamps {
  if (timestampsCache) return timestampsCache;
  try {
    if (!fs.existsSync(PLAY_TIMESTAMPS_FILE)) {
      timestampsCache = {};
      return {};
    }
    const raw = fs.readFileSync(PLAY_TIMESTAMPS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      timestampsCache = parsed as PlayTimestamps;
      return timestampsCache;
    }
  } catch {
    // ignore
  }
  timestampsCache = {};
  return {};
}

function savePlayTimestamps(ts: PlayTimestamps): void {
  timestampsCache = ts;
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(PLAY_TIMESTAMPS_FILE, JSON.stringify(ts, null, 2), { mode: 0o600 });
  } catch {
    // ignore write failures
  }
}

export function getDownloadExpiryDays(): number {
  return getExpiryDays();
}

export function recordDownloadPlay(videoId: string): void {
  if (!VIDEO_ID_REGEX.test(videoId)) return;
  const ts = loadPlayTimestamps();
  ts[videoId] = Date.now();
  savePlayTimestamps(ts);
}

export function cleanupExpiredDownloads(): { deleted: number; errors: number } {
  const expiryDays = getExpiryDays();
  const expiryMs = expiryDays * MS_PER_DAY;
  const now = Date.now();
  const ts = loadPlayTimestamps();

  let deleted = 0;
  let errors = 0;

  if (!fs.existsSync(STREAMS_DIR)) {
    savePlayTimestamps(ts);
    return { deleted: 0, errors: 0 };
  }

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(STREAMS_DIR, { withFileTypes: true });
  } catch {
    savePlayTimestamps(ts);
    return { deleted: 0, errors: 0 };
  }

  for (const entry of entries) {
    if (!entry.isFile()) continue;
    if (!entry.name.endsWith('.m4a') && !entry.name.endsWith('.mp3')) continue;

    const filePath = path.join(STREAMS_DIR, entry.name);
    const videoId = path.basename(entry.name, path.extname(entry.name));

    let referenceTime: number;
    const lastPlayed = ts[videoId];
    if (lastPlayed && VIDEO_ID_REGEX.test(videoId)) {
      referenceTime = lastPlayed;
    } else {
      try {
        const stat = fs.statSync(filePath);
        referenceTime = stat.mtimeMs;
      } catch {
        referenceTime = now;
      }
    }

    if (now - referenceTime > expiryMs) {
      try {
        fs.unlinkSync(filePath);
        deleted++;
        if (videoId in ts) delete ts[videoId];
      } catch {
        errors++;
      }
    }
  }

  savePlayTimestamps(ts);
  return { deleted, errors };
}

let cleanupInterval: NodeJS.Timeout | null = null;

export function startDownloadCleanupScheduler(intervalMs: number = 60 * 60 * 1000): void {
  if (cleanupInterval) {
    clearInterval(cleanupInterval);
  }

  try {
    const result = cleanupExpiredDownloads();
    if (result.deleted > 0) {
      console.log(`[download-cleanup] deleted ${result.deleted} expired file(s)`);
    }
  } catch (err) {
    console.warn('[download-cleanup] startup error:', err instanceof Error ? err.message : err);
  }

  cleanupInterval = setInterval(() => {
    try {
      const result = cleanupExpiredDownloads();
      if (result.deleted > 0) {
        console.log(`[download-cleanup] deleted ${result.deleted} expired file(s)`);
      }
    } catch (err) {
      console.warn('[download-cleanup] error:', err instanceof Error ? err.message : err);
    }
  }, intervalMs);
  cleanupInterval.unref();
}

export function stopDownloadCleanupScheduler(): void {
  if (cleanupInterval) {
    clearInterval(cleanupInterval);
    cleanupInterval = null;
  }
}
