# YTM Player

YouTube Music Player — a self-hosted web app for searching, streaming, and downloading audio from YouTube.

## Features

- Search YouTube tracks and playlists
- Stream audio (`m4a`) directly in the browser
- Download tracks as `m4a` or `mp3`
- Synced and plain lyrics lookup
- Related tracks and personalized recommendations (YTM Pro)
- YouTube Music Pro entitlements via Google Play Billing (TWA / Digital Goods)
- Progressive Web App (PWA) with offline support
- YouTube cookies support for datacenter/VPS IPs
- Download expiry cleanup scheduler

## Tech Stack

- React 19 + TypeScript + Vite + Tailwind CSS
- Express server
- yt-dlp + ffmpeg (auto-downloaded binaries)
- PM2-ready production process manager

## Run Locally

### Prerequisites

- Node.js v18 or newer (v20 / v22 LTS recommended) with npm
- Internet connection on first startup (to install npm dependencies and download `yt-dlp` / `ffmpeg` binaries)

### Quick Start

```bash
npm install
npm start
```

`npm start` runs `scripts/bootstrap-and-start.mjs`, which automatically:

1. Verifies Node.js version (`v18+`)
2. Initializes `.env` from `.env.example` and creates `./bin/` and `./.ytm-data/`
3. Installs missing npm packages (`npm ci` / `npm install`)
4. Downloads the `yt-dlp` binary to `./bin/` if missing
5. Downloads the `ffmpeg` static binary (optional; streaming works without it)
6. Builds the production frontend (`dist/`) if needed
7. Starts the Express server with `NODE_ENV=production`

Open the app at: `http://localhost:3000/`

### Development Mode

```bash
npm run dev
```

Runs Express with Vite dev middleware (`NODE_ENV` not set to `production`).

## Environment Configuration

Copy `.env.example` to `.env` and adjust:

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `PORT` | No | `3000` | HTTP port for the Express server |
| `APP_URL` | No | — | Public URL of the application |
| `BILLING_SIGNING_SECRET` | Recommended (prod) | — | HMAC key for YTM Pro entitlement tokens |
| `ALLOW_BILLING_PREVIEW` | No | `true` | Set `"false"` in production after Play Billing is live |
| `GOOGLE_PLAY_PACKAGE_NAME` | For Play Billing | — | Android / TWA Application ID |
| `GOOGLE_PLAY_SHA256_CERT_FINGERPRINTS` | For Play Billing | — | SHA-256 fingerprints (comma-separated) |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | For Play Billing | — | Google Cloud Service Account JSON / Base64 |
| `GOOGLE_PLAY_BILLING_SKUS` | No | `ytm_pro_monthly,ytm_pro_yearly,ytm_pro_lifetime` | Registered Play Billing SKUs |
| `DOWNLOAD_EXPIRY_DAYS` | No | `14` | Days before downloaded music is auto-deleted |

## Run with PM2 (Recommended for VPS / Server)

```bash
npm install -g pm2
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```

Monitor:

```bash
pm2 status
pm2 logs ytm-player
pm2 restart ytm-player
pm2 stop ytm-player
```

## Verify the Server

Once running:

- Web App: `http://localhost:3000/`
- Health Check: `GET http://localhost:3000/api/health`
- Billing Status: `GET http://localhost:3000/api/billing/status`
- TWA Asset Links: `GET http://localhost:3000/.well-known/assetlinks.json`

## NPM Scripts

| Command | Description |
| :--- | :--- |
| `npm start` | Bootstrap requirements, build frontend, start production server |
| `npm run preflight` | Check/install requirements and build without starting the server |
| `npm run dev` | Start Express + Vite dev middleware for local development |
| `npm run build` | Build production frontend bundle with PWA Service Worker |
| `npm run lint` | TypeScript type check (`tsc --noEmit`) |
| `npm run clean` | Remove `dist/` build output |

See [INSTALL.md](./INSTALL.md) for the full installation and PM2 deployment guide.
