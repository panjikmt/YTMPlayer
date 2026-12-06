import fs from "node:fs";
import fsp from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import { APP_NAME, DIST_DIR, HOST, PORT, VERSION } from "./config.mjs";
import {
  extractAudio,
  getRelatedTracks,
  getYtDlpVersion,
  normalizeQuality,
  parseInputType,
  parsePlaylist,
  searchTracks,
} from "./ytService.mjs";

const START_TIME = Date.now();

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(body);
}

function prefersM4a(req) {
  const ua = String(req.headers["user-agent"] || "").toLowerCase();
  return (
    (ua.includes("safari") && !ua.includes("chrome") && !ua.includes("chromium") && !ua.includes("android")) ||
    ua.includes("iphone") ||
    ua.includes("ipad")
  );
}

function getBaseUrl(req) {
  const proto = req.headers["x-forwarded-proto"] || "http";
  const host = req.headers.host || `${HOST}:${PORT}`;
  return `${proto}://${host}`;
}

async function readJsonBody(req, maxBytes = 64 * 1024) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) throw new Error("Payload too large");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function handleApi(req, res, urlObj) {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    res.end();
    return;
  }

  const pathname = urlObj.pathname;
  const params = urlObj.searchParams;
  const base = getBaseUrl(req);
  const m4a = prefersM4a(req);

  if (pathname === "/api/health" && req.method === "GET") {
    const ytVer = await getYtDlpVersion();
    sendJson(res, 200, {
      ok: true,
      app: APP_NAME,
      version: VERSION,
      runtime: `node ${process.version}`,
      yt_dlp_version: ytVer,
      uptime_sec: Math.round((Date.now() - START_TIME) / 100) / 10,
    });
    return;
  }

  if (pathname === "/api/extract" && req.method === "GET") {
    const target = params.get("url") || "";
    if (target.trim().length < 3) {
      sendJson(res, 400, { detail: "Missing required 'url' parameter." });
      return;
    }
    const quality = params.get("quality") || "normal";
    const data = await extractAudio(target, { quality, preferM4a: m4a });
    if (data.proxy_url) data.proxy_url = `${base}${data.proxy_url}`;
    sendJson(res, 200, data);
    return;
  }

  if (pathname === "/api/search" && req.method === "GET") {
    const q = (params.get("q") || "").trim();
    if (!q) {
      sendJson(res, 400, { detail: "Missing required 'q' parameter." });
      return;
    }
    const limit = Number(params.get("limit") || 15);
    const quality = params.get("quality") || "normal";
    const mode = params.get("mode") === "ytm" ? "ytm" : "yt";
    const format = params.get("format") === "array" ? "array" : "object";
    const result = await searchTracks(q, { limit, quality, mode, baseUrl: base });
    sendJson(res, 200, format === "array" ? result.tracks : result);
    return;
  }

  if (pathname === "/api/playlist" && req.method === "GET") {
    const target = (params.get("url") || "").trim();
    if (target.length < 4) {
      sendJson(res, 400, { detail: "Missing required 'url' parameter." });
      return;
    }
    const limit = Number(params.get("limit") || 150);
    const quality = params.get("quality") || "normal";
    const format = params.get("format") === "array" ? "array" : "object";
    const result = await parsePlaylist(target, { limit, quality, baseUrl: base });
    sendJson(res, 200, format === "array" ? result.tracks : result);
    return;
  }

  if (pathname === "/api/resolve" && req.method === "GET") {
    const q = (params.get("q") || "").trim();
    if (!q) {
      sendJson(res, 400, { detail: "Missing required 'q' parameter." });
      return;
    }
    const quality = normalizeQuality(params.get("quality"));
    const limit = Number(params.get("limit") || 15);
    const mode = params.get("mode") === "ytm" ? "ytm" : "yt";
    const parsed = parseInputType(q);

    if (parsed.type === "playlist") {
      const data = await parsePlaylist(parsed.value, {
        limit: Math.max(limit, 100),
        quality,
        baseUrl: base,
      });
      sendJson(res, 200, { type: "playlist", ...data });
      return;
    }

    if (parsed.type === "video") {
      const track = await extractAudio(parsed.value, { quality, preferM4a: m4a });
      const item = {
        id: track.id,
        title: track.title,
        artist: track.artist,
        duration: track.duration,
        duration_text: track.duration_text,
        thumbnail: track.thumbnail,
        webpage_url: track.webpage_url,
        stream_url: `${base}/api/stream/${track.id}?quality=${quality}`,
        direct_url: track.stream_url,
        proxy_url: `${base}/api/stream/${track.id}?quality=${quality}&mode=proxy`,
        quality,
        abr: track.abr,
        ext: track.ext,
        qualities: track.qualities,
      };
      sendJson(res, 200, { type: "video", count: 1, tracks: [item] });
      return;
    }

    const data = await searchTracks(parsed.value, {
      limit: Math.min(limit, 30),
      quality,
      mode,
      baseUrl: base,
    });
    sendJson(res, 200, { type: "search", ...data });
    return;
  }

  if (pathname === "/api/related" && req.method === "GET") {
    const id = (params.get("id") || "").trim();
    if (id.length < 3) {
      sendJson(res, 400, { detail: "Missing required 'id' parameter." });
      return;
    }
    const tracks = await getRelatedTracks(id, {
      title: params.get("title") || "",
      artist: params.get("artist") || "",
      limit: Math.max(1, Math.min(Number(params.get("limit") || 8), 20)),
      quality: params.get("quality") || "normal",
      baseUrl: base,
    });
    sendJson(res, 200, { count: tracks.length, tracks });
    return;
  }

  if (pathname === "/api/prefetch" && req.method === "POST") {
    const body = await readJsonBody(req);
    const items = Array.isArray(body?.items) ? body.items.slice(0, 3) : [];
    await Promise.allSettled(
      items
        .filter((it) => it?.id)
        .map((it) => extractAudio(it.id, { quality: it.quality || "normal", preferM4a: m4a }))
    );
    sendJson(res, 200, { prefetched: items.length });
    return;
  }

  if (pathname.startsWith("/api/stream/") && req.method === "GET") {
    const videoId = decodeURIComponent(pathname.slice("/api/stream/".length)).trim();
    if (!videoId) {
      sendJson(res, 400, { detail: "Missing video id." });
      return;
    }
    const quality = params.get("quality") || "normal";
    const mode = params.get("mode") === "proxy" ? "proxy" : "redirect";
    const data = await extractAudio(videoId, { quality, preferM4a: m4a });

    if (mode === "redirect") {
      res.writeHead(302, { Location: data.stream_url, "Cache-Control": "no-store" });
      res.end();
      return;
    }

    const upstreamHeaders = {};
    for (const [k, v] of Object.entries(data.http_headers || {})) {
      if (["user-agent", "referer", "origin"].includes(k.toLowerCase())) {
        upstreamHeaders[k] = v;
      }
    }
    if (req.headers.range) {
      upstreamHeaders.Range = req.headers.range;
    }

    const ac = new AbortController();
    req.on("close", () => ac.abort());

    const upstream = await fetch(data.stream_url, {
      headers: upstreamHeaders,
      redirect: "follow",
      signal: ac.signal,
    });

    if (!upstream.ok && upstream.status !== 206) {
      sendJson(res, 502, { detail: `Upstream audio returned HTTP ${upstream.status}` });
      return;
    }

    const outHeaders = {
      "Content-Type": upstream.headers.get("content-type") || data.mime_type || "audio/webm",
      "Accept-Ranges": upstream.headers.get("accept-ranges") || "bytes",
      "Cache-Control": "private, max-age=1800",
    };
    for (const h of ["content-length", "content-range"]) {
      const val = upstream.headers.get(h);
      if (val) outHeaders[h] = val;
    }

    res.writeHead(upstream.status, outHeaders);
    if (upstream.body) {
      const nodeStream = Readable.fromWeb(upstream.body);
      nodeStream.on("error", () => {
        if (!res.writableEnded) res.end();
      });
      nodeStream.pipe(res);
    } else {
      res.end();
    }
    return;
  }

  sendJson(res, 404, { detail: "API endpoint not found." });
}

async function serveStatic(req, res, urlObj) {
  let reqPath = decodeURIComponent(urlObj.pathname);
  if (reqPath === "/") reqPath = "/index.html";
  if (reqPath === "/favicon.ico") reqPath = "/icon.svg";

  const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, "");
  let filePath = path.join(DIST_DIR, safePath);

  if (!filePath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  let stat;
  try {
    stat = await fsp.stat(filePath);
    if (stat.isDirectory()) {
      filePath = path.join(filePath, "index.html");
      stat = await fsp.stat(filePath);
    }
  } catch {
    filePath = path.join(DIST_DIR, "index.html");
    try {
      stat = await fsp.stat(filePath);
    } catch {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Frontend build not found. Run 'npm run build' first.");
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] || "application/octet-stream";
  const isImmutableAsset = filePath.includes(`${path.sep}assets${path.sep}`);
  const cacheControl = isImmutableAsset
    ? "public, max-age=31536000, immutable"
    : ext === ".html" || filePath.endsWith("sw.js")
      ? "no-cache"
      : "public, max-age=3600";

  res.writeHead(200, {
    "Content-Type": mime,
    "Content-Length": stat.size,
    "Cache-Control": cacheControl,
  });
  fs.createReadStream(filePath).pipe(res);
}

export async function handleRequest(req, res, { host = HOST, port = PORT } = {}) {
  try {
    const urlObj = new URL(req.url || "/", `http://${req.headers.host || `${host}:${port}`}`);
    // Support Vercel rewrite query param if present
    if (urlObj.searchParams.has("__route")) {
      const routePart = urlObj.searchParams.get("__route") || "";
      urlObj.searchParams.delete("__route");
      urlObj.pathname = `/api/${routePart.replace(/^\/+/, "")}`;
    }
    if (urlObj.pathname.startsWith("/api/")) {
      await handleApi(req, res, urlObj);
    } else {
      await serveStatic(req, res, urlObj);
    }
  } catch (err) {
    if (err?.name === "AbortError") return;
    if (!res.headersSent) {
      sendJson(res, 502, { detail: err?.message || "Internal server error" });
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}

export function startServer({ host = HOST, port = PORT } = {}) {
  const server = http.createServer((req, res) => handleRequest(req, res, { host, port }));

  server.listen(port, host, () => {
    console.log(`[YTM Player] Listening at http://${host}:${port}`);
  });
  return server;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"))) {
  startServer();
}
