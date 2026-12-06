import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import {
  clearCookiesContent,
  downloadAudioTrack,
  ensureYtDlpBinary,
  fetchLyrics,
  getCookiesStatus,
  getPersonalizedRecommendations,
  getRelatedTracks,
  getStreamInfo,
  proxyAudioStream,
  resolveYouTubeUrl,
  saveCookiesContent,
  searchYouTube,
  downloadStreamToLocal,
} from './src/server/ytdlp';
import {
  buildDigitalAssetLinks,
  createPreviewEntitlement,
  getBillingStatus,
  verifyEntitlementToken,
  verifyGooglePlayPurchase,
} from './src/server/googlePlayBilling';
import { startDownloadCleanupScheduler, stopDownloadCleanupScheduler } from './src/server/downloadCleanup';
import type { ProPlanId } from './src/shared/types';

const PORT = Number(process.env.PORT) || 8791;

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Ensure yt-dlp binary is ready at startup (non-blocking)
  ensureYtDlpBinary().catch((err) => {
    console.warn('yt-dlp initialization warning:', err instanceof Error ? err.message : err);
  });

  // Google Play Trusted Web Activity Digital Asset Links verification
  app.get('/.well-known/assetlinks.json', (_req, res) => {
    res.setHeader('Content-Type', 'application/json');
    res.json(buildDigitalAssetLinks());
  });

  app.get('/api/health', async (_req, res) => {
    try {
      const bin = await ensureYtDlpBinary();
      res.json({ ok: true, ytdlp: Boolean(bin), cookies: getCookiesStatus() });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Init failed' });
    }
  });

  app.get('/api/billing/status', (_req, res) => {
    res.json(getBillingStatus());
  });

  app.post('/api/billing/verify-play-purchase', async (req, res) => {
    const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
    const sku = typeof req.body?.sku === 'string' ? req.body.sku.trim() : '';
    const purchaseToken =
      typeof req.body?.purchaseToken === 'string' ? req.body.purchaseToken.trim() : '';
    if (!userId || !sku || !purchaseToken) {
      res.status(400).json({ error: 'userId, sku, and purchaseToken are required' });
      return;
    }
    try {
      const entitlement = await verifyGooglePlayPurchase({ userId, sku, purchaseToken });
      res.json({ entitlement });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Google Play verification failed',
      });
    }
  });

  app.post('/api/billing/verify-token', (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
    const claims = verifyEntitlementToken(token);
    res.json({ valid: Boolean(claims), claims });
  });

  app.post('/api/billing/preview-activate', (req, res) => {
    const userId = typeof req.body?.userId === 'string' ? req.body.userId.trim() : '';
    const planId = req.body?.planId as ProPlanId | undefined;
    if (!userId || (planId !== 'monthly' && planId !== 'yearly' && planId !== 'lifetime')) {
      res.status(400).json({ error: 'Valid userId and planId are required' });
      return;
    }
    try {
      const entitlement = createPreviewEntitlement(userId, planId);
      res.json({ entitlement });
    } catch (err) {
      res.status(403).json({
        error: err instanceof Error ? err.message : 'Preview billing is unavailable',
      });
    }
  });

  app.get('/api/search', async (req, res) => {
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 18;
    if (!q.trim()) {
      res.status(400).json({ error: 'Query parameter q is required' });
      return;
    }
    try {
      const tracks = await searchYouTube(q, Number.isFinite(limit) ? limit : 18);
      res.json({ query: q, tracks });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Search failed' });
    }
  });

  app.get('/api/resolve', async (req, res) => {
    const url = typeof req.query.url === 'string' ? req.query.url : '';
    const preferPlaylist = req.query.playlist !== 'false';
    if (!url.trim()) {
      res.status(400).json({ error: 'Query parameter url is required' });
      return;
    }
    try {
      const resolved = await resolveYouTubeUrl(url, preferPlaylist);
      res.json(resolved);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to resolve URL' });
    }
  });

  app.get('/api/stream-info/:videoId', async (req, res) => {
    try {
      const info = await getStreamInfo(req.params.videoId);
      res.json(info);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid video ID' });
    }
  });

  // Prefetch stream info for adjacent (next/previous) playlist tracks in the background.
  // Warms the in-memory streamCache so the next /api/stream-info/:videoId call is a cache hit
  // and playback starts instantly when the user clicks next or previous. Responds immediately;
  // getStreamInfo calls run fire-and-forget.
  app.post('/api/stream-info/prefetch', async (req, res) => {
    const { videoIds } = req.body || {};
    if (!Array.isArray(videoIds) || videoIds.length === 0) {
      res.status(400).json({ error: 'videoIds array is required' });
      return;
    }

    for (const videoId of videoIds) {
      if (typeof videoId === 'string') {
        void getStreamInfo(videoId).catch(() => {});
      }
    }

    res.json({ ok: true, queued: videoIds.length });
  });

  app.get('/api/stream/:videoId', async (req, res) => {
    try {
      await proxyAudioStream(req.params.videoId, req, res);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Stream error' });
      }
    }
  });

  // Download and cache a track locally via yt-dlp before playback.
  // Ensures the file exists on disk so /api/stream/:videoId serves from cache.
  app.get('/api/stream-cache/:videoId', async (req, res) => {
    try {
      const filePath = await downloadStreamToLocal(req.params.videoId);
      res.json({ ok: true, filePath });
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Cache download error' });
      }
    }
  });

  app.get('/api/download/:videoId', async (req, res) => {
    const format = req.query.format === 'mp3' ? 'mp3' : 'm4a';
    const title = typeof req.query.title === 'string' ? req.query.title : req.params.videoId;
    try {
      await downloadAudioTrack(req.params.videoId, format, title, res);
    } catch (err) {
      if (!res.headersSent) {
        res.status(500).json({ error: err instanceof Error ? err.message : 'Download error' });
      }
    }
  });

  app.get('/api/lyrics', async (req, res) => {
    const title = typeof req.query.title === 'string' ? req.query.title : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist : '';
    if (!title.trim()) {
      res.json({ synced: [], plain: null });
      return;
    }
    try {
      const lyrics = await fetchLyrics(title, artist);
      res.json(lyrics);
    } catch {
      res.json({ synced: [], plain: null });
    }
  });

  app.get('/api/related', async (req, res) => {
    const videoId = typeof req.query.videoId === 'string' ? req.query.videoId : '';
    const title = typeof req.query.title === 'string' ? req.query.title : '';
    const artist = typeof req.query.artist === 'string' ? req.query.artist : '';
    const limit = typeof req.query.limit === 'string' ? Number(req.query.limit) : 14;
    if (!videoId.trim()) {
      res.status(400).json({ error: 'videoId is required' });
      return;
    }
    try {
      const tracks = await getRelatedTracks(
        videoId,
        title,
        artist,
        Number.isFinite(limit) ? limit : 14
      );
      res.json({ videoId, tracks });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Related lookup failed' });
    }
  });

  app.post('/api/recommendations', async (req, res) => {
    const authHeader = req.headers.authorization;
    const bearer =
      typeof authHeader === 'string' && authHeader.startsWith('Bearer ')
        ? authHeader.slice(7).trim()
        : '';
    const headerToken =
      typeof req.headers['x-entitlement-token'] === 'string'
        ? req.headers['x-entitlement-token'].trim()
        : '';
    const claims = verifyEntitlementToken(bearer || headerToken);
    if (!claims) {
      res.status(403).json({
        error: 'YTM Pro subscription is required for history-personalized Discover recommendations.',
        requiresPro: true,
      });
      return;
    }

    try {
      const body = (req.body || {}) as {
        seedTrack?: { id: string; title: string; artist: string } | null;
        topArtists?: string[];
        searchQueries?: string[];
        excludeIds?: string[];
        reason?: string;
      };
      const result = await getPersonalizedRecommendations(body);
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Failed to build recommendations',
      });
    }
  });

  app.get('/api/settings/cookies', (_req, res) => {
    res.json(getCookiesStatus());
  });

  app.post('/api/settings/cookies', (req, res) => {
    const content = typeof req.body?.content === 'string' ? req.body.content : '';
    if (!content.trim()) {
      res.status(400).json({ error: 'Cookies text cannot be empty' });
      return;
    }
    const status = saveCookiesContent(content);
    res.json(status);
  });

  app.delete('/api/settings/cookies', (_req, res) => {
    res.json(clearCookiesContent());
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`YTM Player server running on http://0.0.0.0:${PORT} (NODE_ENV=${process.env.NODE_ENV || 'development'})`);
  });

  // Start download expiry cleanup scheduler (default 14 days via DOWNLOAD_EXPIRY_DAYS)
  startDownloadCleanupScheduler();

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    stopDownloadCleanupScheduler();
    console.log(`Received ${signal}, shutting down YTM Player server...`);
    server.close(() => {
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 4000).unref();
  };

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

// Safety net: never crash the server on unhandled stream/write errors (e.g. client disconnect).
process.on('uncaughtException', (err) => {
  console.error('Uncaught exception:', err instanceof Error ? err.message : err);
});
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason instanceof Error ? reason.message : String(reason));
});
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
