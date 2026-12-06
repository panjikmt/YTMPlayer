import { spawn } from "node:child_process";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  DEFAULT_STREAM_TTL_MS,
  META_CACHE_MAX,
  META_CACHE_TTL_MS,
  PLAYLIST_DEFAULT_LIMIT,
  ROOT_DIR,
  SEARCH_DEFAULT_LIMIT,
  STREAM_CACHE_MAX,
  VALID_QUALITIES,
  getInstallDir,
} from "./config.mjs";

const VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOST_RE = /^(?:(?:www|m|music)\.)?(?:youtube\.com|youtube-nocookie\.com|youtu\.be)$/i;
const UNAVAILABLE_TITLES = new Set(["[Private video]", "[Deleted video]", "[Unavailable video]"]);
const BROWSER_FRIENDLY_EXTS = new Set(["webm", "m4a", "mp4", "mp3", "ogg", "opus"]);

class TTLCache {
  constructor(maxItems) {
    this.maxItems = maxItems;
    this.map = new Map();
  }

  get(key) {
    const entry = this.map.get(key);
    if (!entry) return null;
    if (Date.now() >= entry.expiresAt) {
      this.map.delete(key);
      return null;
    }
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlMs) {
    const expiresAt = Date.now() + Math.max(1000, ttlMs);
    if (this.map.has(key)) this.map.delete(key);
    this.map.set(key, { expiresAt, value });
    while (this.map.size > this.maxItems) {
      const oldestKey = this.map.keys().next().value;
      this.map.delete(oldestKey);
    }
  }
}

const streamCache = new TTLCache(STREAM_CACHE_MAX);
const metaCache = new TTLCache(META_CACHE_MAX);
const inflight = new Map();
let cachedYtDlpVersion = null;
let ytDlpBootstrapPromise = null;

function isServerlessEnv() {
  return Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);
}

function getTmpYtDlpPath() {
  const exeName = process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
  return path.join(os.tmpdir(), exeName);
}

export function resolveYtDlpBin() {
  const exeName = process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
  const candidates = [
    process.env.YTM_YTDLP_PATH,
    path.join(ROOT_DIR, ".bin", exeName),
    path.join(getInstallDir(), "bin", exeName),
    getTmpYtDlpPath(),
  ].filter(Boolean);

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

async function ensureYtDlpAvailable() {
  const existing = resolveYtDlpBin();
  if (existing) return existing;

  // On normal non-serverless systems, allow PATH lookup first; on Vercel, bootstrap to /tmp
  if (!isServerlessEnv()) {
    return process.platform === "win32" ? "yt-dlp.exe" : "yt-dlp";
  }

  if (ytDlpBootstrapPromise) return ytDlpBootstrapPromise;

  ytDlpBootstrapPromise = (async () => {
    const target = getTmpYtDlpPath();
    if (fs.existsSync(target)) return target;

    const asset =
      process.platform === "win32"
        ? "yt-dlp.exe"
        : process.platform === "darwin"
          ? "yt-dlp_macos"
          : process.arch === "arm64"
            ? "yt-dlp_linux_aarch64"
            : "yt-dlp_linux";
    const url = `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`;
    const res = await fetch(url, { redirect: "follow" });
    if (!res.ok) {
      throw new Error(`Failed to bootstrap yt-dlp on serverless runtime: HTTP ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    const tmp = `${target}.tmp-${process.pid}`;
    await fsp.writeFile(tmp, buf);
    if (process.platform !== "win32") {
      await fsp.chmod(tmp, 0o755);
    }
    await fsp.rename(tmp, target);
    return target;
  })().finally(() => {
    ytDlpBootstrapPromise = null;
  });

  return ytDlpBootstrapPromise;
}

function getOptionalCookieArgs() {
  const b64 = process.env.YTM_COOKIES_B64;
  if (!b64) return [];
  const cookiePath = path.join(os.tmpdir(), "ytm-cookies.txt");
  if (!fs.existsSync(cookiePath)) {
    fs.writeFileSync(cookiePath, Buffer.from(b64, "base64").toString("utf8"), "utf8");
  }
  return ["--cookies", cookiePath];
}

async function runYtDlp(args, { timeoutMs = 24000 } = {}) {
  const bin = await ensureYtDlpAvailable();
  const extraArgs = [];
  if (process.env.YTM_YTDLP_EXTRACTOR_ARGS) {
    extraArgs.push("--extractor-args", process.env.YTM_YTDLP_EXTRACTOR_ARGS);
  }
  const baseArgs = [
    "--no-warnings",
    "--no-color",
    "--no-cache-dir",
    "--socket-timeout",
    "15",
    "--retries",
    "2",
    "--js-runtimes",
    `node:${process.execPath}`,
    ...getOptionalCookieArgs(),
    ...extraArgs,
    ...args,
  ];

  return new Promise((resolve, reject) => {
    const child = spawn(bin, baseArgs, {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    const stdoutChunks = [];
    const stderrChunks = [];
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill("SIGKILL");
      reject(new Error("yt-dlp timed out."));
    }, timeoutMs);

    child.stdout.on("data", (chunk) => stdoutChunks.push(chunk));
    child.stderr.on("data", (chunk) => stderrChunks.push(chunk));

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`Failed to execute yt-dlp (${bin}): ${err.message}`));
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      const out = Buffer.concat(stdoutChunks).toString("utf8").trim();
      const err = Buffer.concat(stderrChunks).toString("utf8").trim();
      if (code !== 0 && !out) {
        reject(new Error(err || `yt-dlp exited with code ${code}`));
        return;
      }
      resolve({ stdout: out, stderr: err, code });
    });
  });
}

async function runYtDlpJson(args, options) {
  const { stdout } = await runYtDlp(["-J", ...args], options);
  if (!stdout) {
    throw new Error("yt-dlp returned empty JSON output.");
  }
  return JSON.parse(stdout);
}

export async function getYtDlpVersion() {
  if (cachedYtDlpVersion) return cachedYtDlpVersion;
  try {
    const bin = await ensureYtDlpAvailable();
    const res = await new Promise((resolve, reject) => {
      const child = spawn(bin, ["--version"], { windowsHide: true });
      let out = "";
      child.stdout.on("data", (d) => (out += d.toString("utf8")));
      child.on("error", reject);
      child.on("close", (code) => (code === 0 ? resolve(out.trim()) : reject(new Error("version check failed"))));
    });
    cachedYtDlpVersion = res;
    return res;
  } catch {
    return "unavailable";
  }
}

export function normalizeQuality(quality) {
  const q = String(quality || "normal").trim().toLowerCase();
  if (["high", "best", "max", "ultra"].includes(q)) return "highest";
  if (["med", "medium", "standard", "balanced"].includes(q)) return "normal";
  if (["saver", "eco", "min"].includes(q)) return "low";
  return VALID_QUALITIES.has(q) ? q : "normal";
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return "0:00";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) return `${hours}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function extractVideoId(value) {
  const raw = String(value || "").trim();
  if (VIDEO_ID_RE.test(raw)) return raw;
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  if (!parsed.hostname || !YOUTUBE_HOST_RE.test(parsed.hostname)) return null;
  if (parsed.hostname.toLowerCase() === "youtu.be") {
    const cand = parsed.pathname.replace(/^\/+/, "").split("/")[0];
    return VIDEO_ID_RE.test(cand) ? cand : null;
  }
  const v = parsed.searchParams.get("v");
  if (v && VIDEO_ID_RE.test(v)) return v;
  const parts = parsed.pathname.split("/").filter(Boolean);
  if (parts.length >= 2 && ["shorts", "embed", "live", "v"].includes(parts[0])) {
    if (VIDEO_ID_RE.test(parts[1])) return parts[1];
  }
  return null;
}

export function parseInputType(rawInput) {
  const text = String(rawInput || "").trim();
  if (!text) return { type: "empty", value: "" };
  if (VIDEO_ID_RE.test(text)) {
    return { type: "video", value: `https://www.youtube.com/watch?v=${text}`, id: text };
  }
  if (/^https?:\/\//i.test(text)) {
    let parsed;
    try {
      parsed = new URL(text);
    } catch {
      return { type: "video", value: text };
    }
    const listId = parsed.searchParams.get("list");
    const videoId = extractVideoId(text);
    if (listId) {
      return { type: "playlist", value: text, listId, videoId: videoId || undefined };
    }
    if (videoId) {
      return { type: "video", value: `https://www.youtube.com/watch?v=${videoId}`, id: videoId };
    }
    return { type: "video", value: text };
  }
  return { type: "search", value: text };
}

function normalizePlaylistUrl(url) {
  try {
    const parsed = new URL(url.trim());
    const listId = parsed.searchParams.get("list");
    if (listId && !listId.startsWith("RD")) {
      return `https://www.youtube.com/playlist?list=${listId}`;
    }
  } catch {
    // keep raw url
  }
  return url.trim();
}

function pickThumbnail(entry, videoId) {
  if (typeof entry?.thumbnail === "string" && entry.thumbnail.startsWith("http")) {
    return entry.thumbnail;
  }
  if (Array.isArray(entry?.thumbnails)) {
    for (let i = entry.thumbnails.length - 1; i >= 0; i--) {
      const u = entry.thumbnails[i]?.url;
      if (typeof u === "string" && u.startsWith("http")) return u;
    }
  }
  if (videoId && VIDEO_ID_RE.test(videoId)) {
    return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  }
  return "";
}

function parseStreamExpiryMs(streamUrl) {
  try {
    const exp = new URL(streamUrl).searchParams.get("expire");
    if (exp && /^\d+$/.test(exp)) {
      const ttlMs = Number(exp) * 1000 - Date.now() - 120_000;
      if (ttlMs > 60_000) return Math.min(ttlMs, 6 * 3600 * 1000);
    }
  } catch {
    // ignore
  }
  return DEFAULT_STREAM_TTL_MS;
}

function formatBitrate(fmt) {
  return Number(fmt?.abr || fmt?.tbr || 0);
}

function isProgressiveHttp(fmt) {
  const proto = String(fmt?.protocol || "").toLowerCase();
  return proto === "https" || proto === "http";
}

function selectAudioTiers(info, preferM4a = false) {
  const formats = Array.isArray(info?.formats) ? info.formats : [];
  const audioOnly = formats.filter(
    (f) => f?.url && (!f.vcodec || f.vcodec === "none") && f.acodec && f.acodec !== "none"
  );
  const progressive = audioOnly.filter(isProgressiveHttp);
  let pool = progressive.length ? progressive : audioOnly;

  if (!pool.length) {
    const combined = formats.filter(
      (f) => f?.url && f.acodec && f.acodec !== "none" && isProgressiveHttp(f)
    );
    pool = combined.length ? combined : formats.filter((f) => f?.url);
  }

  if (!pool.length) {
    if (!info?.url) throw new Error("No playable audio streams found for this URL.");
    const fallback = {
      url: info.url,
      ext: info.ext || "m4a",
      mime_type: "audio/mp4",
      acodec: info.acodec || "unknown",
      abr: Number(info.abr || 128),
      asr: info.asr || null,
      filesize: info.filesize || info.filesize_approx || null,
      http_headers: info.http_headers || {},
    };
    return { low: fallback, normal: fallback, highest: fallback };
  }

  const browserScore = (fmt) => {
    const ext = String(fmt.ext || "").toLowerCase();
    const acodec = String(fmt.acodec || "").toLowerCase();
    if (preferM4a) {
      if (ext === "m4a" || acodec.includes("mp4a")) return 2;
      return BROWSER_FRIENDLY_EXTS.has(ext) ? 1 : 0;
    }
    if (ext === "webm" || ext === "m4a" || ext === "opus") return 2;
    return BROWSER_FRIENDLY_EXTS.has(ext) ? 1 : 0;
  };

  const pickLow = () => {
    const viable = pool.filter((f) => formatBitrate(f) >= 28);
    const list = viable.length ? viable : pool;
    return [...list].sort((a, b) => {
      const diff = (formatBitrate(a) || 9999) - (formatBitrate(b) || 9999);
      return diff !== 0 ? diff : browserScore(b) - browserScore(a);
    })[0];
  };

  const pickNormal = () => {
    const balanced = pool.filter((f) => formatBitrate(f) >= 64 && formatBitrate(f) <= 145);
    if (balanced.length) {
      return [...balanced].sort((a, b) => {
        const scoreDiff = browserScore(b) - browserScore(a);
        return scoreDiff !== 0 ? scoreDiff : formatBitrate(b) - formatBitrate(a);
      })[0];
    }
    const under = pool.filter((f) => formatBitrate(f) <= 165);
    if (under.length) {
      return [...under].sort((a, b) => {
        const diff = formatBitrate(b) - formatBitrate(a);
        return diff !== 0 ? diff : browserScore(b) - browserScore(a);
      })[0];
    }
    return pickLow();
  };

  const pickHighest = () =>
    [...pool].sort((a, b) => {
      const diff = formatBitrate(b) - formatBitrate(a);
      return diff !== 0 ? diff : browserScore(b) - browserScore(a);
    })[0];

  const mimeMap = {
    m4a: "audio/mp4",
    mp4: "audio/mp4",
    webm: "audio/webm",
    opus: "audio/opus",
    ogg: "audio/ogg",
    mp3: "audio/mpeg",
  };

  const summarize = (fmt) => {
    const ext = String(fmt.ext || "webm").toLowerCase();
    return {
      url: fmt.url,
      ext,
      mime_type: mimeMap[ext] || "audio/webm",
      acodec: fmt.acodec || "unknown",
      abr: Math.round(formatBitrate(fmt) * 10) / 10,
      asr: fmt.asr || null,
      filesize: fmt.filesize || fmt.filesize_approx || null,
      http_headers: fmt.http_headers || {},
    };
  };

  return {
    low: summarize(pickLow()),
    normal: summarize(pickNormal()),
    highest: summarize(pickHighest()),
  };
}

function buildExtractResponse(payload, quality) {
  const tiers = payload.tiers;
  const selected = tiers[quality];
  const vid = payload.id;
  return {
    id: vid,
    title: payload.title,
    artist: payload.artist,
    channel: payload.channel,
    duration: payload.duration,
    duration_text: payload.duration_text,
    thumbnail: payload.thumbnail,
    webpage_url: payload.webpage_url,
    quality,
    stream_url: selected.url,
    proxy_url: vid ? `/api/stream/${vid}?quality=${quality}&mode=proxy` : "",
    mime_type: selected.mime_type,
    ext: selected.ext,
    abr: selected.abr,
    acodec: selected.acodec,
    filesize: selected.filesize,
    http_headers: selected.http_headers || {},
    qualities: Object.fromEntries(
      Object.entries(tiers).map(([k, v]) => [
        k,
        {
          abr: v.abr,
          ext: v.ext,
          acodec: v.acodec,
          mime_type: v.mime_type,
          stream_url: v.url,
        },
      ])
    ),
  };
}

async function withDedupe(key, fn) {
  if (inflight.has(key)) return inflight.get(key);
  const promise = fn().finally(() => inflight.delete(key));
  inflight.set(key, promise);
  return promise;
}

export async function extractAudio(urlOrId, { quality = "normal", preferM4a = false } = {}) {
  const q = normalizeQuality(quality);
  const vid = extractVideoId(urlOrId);
  const targetUrl = vid ? `https://www.youtube.com/watch?v=${vid}` : String(urlOrId || "").trim();
  const cacheKey = `${vid || targetUrl}:${preferM4a ? "m4a" : "any"}`;

  const cached = streamCache.get(cacheKey);
  if (cached) return buildExtractResponse(cached, q);

  const payload = await withDedupe(`extract:${cacheKey}`, async () => {
    const again = streamCache.get(cacheKey);
    if (again) return again;

    let info = await runYtDlpJson(["--no-playlist", "--skip-download", targetUrl]);
    if (Array.isArray(info?.entries) && info.entries.length) {
      info = info.entries.find(Boolean);
    }
    if (!info) throw new Error("Unable to extract audio metadata from URL.");

    const resolvedId = info.id || vid || "";
    const tiers = selectAudioTiers(info, preferM4a);
    const minTtlMs = Math.min(...Object.values(tiers).map((t) => parseStreamExpiryMs(t.url)));
    const duration = info.duration || 0;

    const record = {
      id: resolvedId,
      title: info.title || "Untitled Track",
      artist: info.artist || info.uploader || info.channel || "YouTube",
      channel: info.channel || info.uploader || "",
      duration,
      duration_text: formatDuration(duration),
      thumbnail: pickThumbnail(info, resolvedId),
      webpage_url: info.webpage_url || targetUrl,
      tiers,
    };

    streamCache.set(cacheKey, record, minTtlMs);
    if (resolvedId) {
      streamCache.set(`${resolvedId}:${preferM4a ? "m4a" : "any"}`, record, minTtlMs);
    }
    return record;
  });

  return buildExtractResponse(payload, q);
}

function trackFromFlatEntry(entry, quality, baseUrl = "") {
  if (!entry) return null;
  const title = String(entry.title || "").trim();
  if (!title || UNAVAILABLE_TITLES.has(title)) return null;
  const vid = entry.id || extractVideoId(entry.url || "");
  if (!vid) return null;

  const duration = entry.duration || 0;
  const cleanBase = baseUrl.replace(/\/+$/, "");
  const streamPath = `/api/stream/${vid}?quality=${quality}`;
  const cached = streamCache.get(`${vid}:any`);

  return {
    id: vid,
    title,
    artist: entry.artist || entry.uploader || entry.channel || "YouTube",
    duration,
    duration_text: formatDuration(duration),
    thumbnail: pickThumbnail(entry, vid),
    webpage_url: entry.webpage_url || `https://www.youtube.com/watch?v=${vid}`,
    stream_url: cleanBase ? `${cleanBase}${streamPath}` : streamPath,
    direct_url: cached ? cached.tiers[quality].url : null,
    quality,
  };
}

export async function searchTracks(
  query,
  { limit = SEARCH_DEFAULT_LIMIT, quality = "normal", mode = "yt", baseUrl = "" } = {}
) {
  const q = normalizeQuality(quality);
  const cleanQuery = String(query || "").trim();
  const safeLimit = Math.max(1, Math.min(Number(limit) || 15, 30));
  const searchMode = mode === "ytm" ? "ytmsearch" : "ytsearch";
  const cacheKey = `search:${searchMode}:${safeLimit}:${cleanQuery.toLowerCase()}`;

  const cached = metaCache.get(cacheKey);
  if (cached) {
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const tracks = cached.tracks.map((t) => ({
      ...t,
      quality: q,
      stream_url: `${cleanBase}/api/stream/${t.id}?quality=${q}`,
    }));
    return { query: cleanQuery, count: tracks.length, tracks };
  }

  return withDedupe(cacheKey, async () => {
    let info = await runYtDlpJson([
      "--flat-playlist",
      "--ignore-errors",
      "--skip-download",
      `${searchMode}${safeLimit}:${cleanQuery}`,
    ]);
    if ((!info?.entries || !info.entries.length) && searchMode === "ytmsearch") {
      info = await runYtDlpJson([
        "--flat-playlist",
        "--ignore-errors",
        "--skip-download",
        `ytsearch${safeLimit}:${cleanQuery}`,
      ]);
    }
    const entries = Array.isArray(info?.entries) ? info.entries : [];
    const tracks = entries.map((e) => trackFromFlatEntry(e, q, baseUrl)).filter(Boolean);
    metaCache.set(cacheKey, { tracks }, META_CACHE_TTL_MS);
    return { query: cleanQuery, count: tracks.length, tracks };
  });
}

export async function parsePlaylist(
  url,
  { limit = PLAYLIST_DEFAULT_LIMIT, quality = "normal", baseUrl = "" } = {}
) {
  const q = normalizeQuality(quality);
  const normUrl = normalizePlaylistUrl(url);
  const safeLimit = Math.max(1, Math.min(Number(limit) || 150, 300));
  const cacheKey = `playlist:${safeLimit}:${normUrl}`;

  const cached = metaCache.get(cacheKey);
  if (cached) {
    const cleanBase = baseUrl.replace(/\/+$/, "");
    const tracks = cached.tracks.map((t) => ({
      ...t,
      quality: q,
      stream_url: `${cleanBase}/api/stream/${t.id}?quality=${q}`,
    }));
    return {
      playlist_id: cached.playlist_id,
      playlist_title: cached.playlist_title,
      playlist_author: cached.playlist_author,
      count: tracks.length,
      tracks,
    };
  }

  return withDedupe(cacheKey, async () => {
    const info = await runYtDlpJson([
      "--flat-playlist",
      "--ignore-errors",
      "--skip-download",
      "--playlist-end",
      String(safeLimit),
      normUrl,
    ]);
    if (!info) throw new Error("Could not load playlist from URL.");

    const entries = Array.isArray(info.entries) ? info.entries : [];
    const tracks = entries.map((e) => trackFromFlatEntry(e, q, baseUrl)).filter(Boolean);
    const result = {
      playlist_id: info.id || "",
      playlist_title: info.title || "YouTube Playlist",
      playlist_author: info.uploader || info.channel || "",
      count: tracks.length,
      tracks,
    };
    metaCache.set(cacheKey, result, META_CACHE_TTL_MS);
    return result;
  });
}

export async function getRelatedTracks(
  videoId,
  { title = "", artist = "", limit = 8, quality = "normal", baseUrl = "" } = {}
) {
  const q = normalizeQuality(quality);
  if (videoId && VIDEO_ID_RE.test(videoId)) {
    try {
      const mix = await parsePlaylist(
        `https://www.youtube.com/watch?v=${videoId}&list=RD${videoId}`,
        { limit: limit + 2, quality: q, baseUrl }
      );
      const filtered = mix.tracks.filter((t) => t.id !== videoId).slice(0, limit);
      if (filtered.length) return filtered;
    } catch {
      // fall back to search
    }
  }
  const terms = `${artist} ${title} mix`.trim() || "music mix";
  const res = await searchTracks(terms, { limit: limit + 2, quality: q, baseUrl });
  return res.tracks.filter((t) => t.id !== videoId).slice(0, limit);
}
