# Installation & Deployment Guide — YTM Player

This document explains how to install, run, and manage **YTM Player** on a local machine or a VPS/Cloud server, including with **PM2**.

## 1. Minimum Requirements

Make sure the machine/server has the following installed:

- **Node.js v18 or newer** (recommended v20 / v22 LTS) with **npm**
- Internet connection on first startup (to download npm dependencies, the `yt-dlp` binary, and the static `ffmpeg` binary if not present on the system)

> **Note:** You do **not** need to install Python or `yt-dlp` manually. If they are missing, the `npm start` startup script detects the operating system and architecture, then downloads the standalone binary (`yt-dlp_linux`, `yt-dlp_linux_aarch64`, `yt-dlp_macos`, or `yt-dlp.exe`) automatically to `./bin/`.

## 2. Quick Start (Automatic Requirements Check & Install)

Enter the project directory and run:

```bash
npm start
```

When executed, `npm start` (`scripts/bootstrap-and-start.mjs`) automatically performs the following steps in order:

1. **Verify Node.js**: Ensures Node.js version is at least `v18+`.
2. **Initialize `.env` and data folders**: Creates `.env` from `.env.example` (if `.env` does not exist) and sets up `./bin/` and `./.ytm-data/`.
3. **Check and install npm packages**: Verifies that `node_modules` is complete (including `express`, `vite`, `react`, `tsx`, etc.). If anything is missing, it automatically runs `npm ci` / `npm install`.
4. **Check and download `yt-dlp`**: Verifies `./bin/yt-dlp` or `yt-dlp` in `PATH`. If missing, it automatically downloads the latest official release from GitHub to `./bin/` (choosing the standalone binary if Python is not installed).
5. **Check and download `ffmpeg`**: Verifies `./bin/ffmpeg` or `ffmpeg` in `PATH`. If missing, it attempts to download the static `ffmpeg` binary for MP3 conversion (optional; audio streaming still works without `ffmpeg`).
6. **Build production frontend**: Checks whether `dist/index.html` exists and is up to date with changes in `src/`, `public/`, `index.html`, `vite.config.ts`, or `package.json`. If needed, it runs `npm run build`.
7. **Start production server**: Runs `server.ts` with `NODE_ENV=production` and forwards `SIGINT`/`SIGTERM` signals for clean shutdown.

If you only want to check and download all requirements without starting the server (for example during initial provisioning):

```bash
npm run preflight
```

## 3. Running with PM2 (Recommended for VPS / Server)

### Install PM2 (if not installed)

```bash
npm install -g pm2
```

### Option A — Using `ecosystem.config.cjs` (Recommended)

This project already includes a ready-to-use PM2 configuration (`ecosystem.config.cjs`) with `fork` mode, `instances: 1`, `autorestart: true`, a `750M` memory limit, and `NODE_ENV=production`:

```bash
pm2 start ecosystem.config.cjs
```

### Option B — Direct PM2 Command with `npm start`

```bash
pm2 start npm --name "ytm-player" -- start
```

> **Important:** Keep `instances: 1` (fork mode, not cluster mode) because the stream `yt-dlp` cache, local YouTube cookies (`./.ytm-data/cookies.txt`), and fallback signing secret reside in a single process memory/storage.

### Auto-start PM2 After Server Reboot

```bash
pm2 save
pm2 startup
```

Run the command printed by `pm2 startup` if prompted in the terminal.

### PM2 Monitoring & Management Commands

```bash
pm2 status                  # Check process status
pm2 logs ytm-player         # View realtime logs and bootstrap output
pm2 restart ytm-player      # Restart server (automatically re-checks requirements and rebuilds if code changed)
pm2 stop ytm-player         # Stop the server
pm2 delete ytm-player       # Remove from PM2 process list
```

## 4. Environment Configuration (`.env`)

On first run, `.env` is created from `.env.example`. Adjust the values to match your deployment:

| Variable | Required | Default / Example | Description |
| :--- | :--- | :--- | :--- |
| `PORT` | No | `3000` | HTTP port where the Express server runs (`0.0.0.0:PORT`). |
| `APP_URL` | Optional | `https://your-domain.com` | Public URL of your application. |
| `BILLING_SIGNING_SECRET` | Recommended (prod) | random string >= 16 chars | HMAC key for signing `YTM Pro` entitlement tokens. If empty, the server generates a temporary random secret per restart (Pro users must restore purchase after server restart). |
| `ALLOW_BILLING_PREVIEW` | Optional | `true` (if Play not set) | Set `"false"` in production after Google Play Billing is active to disable preview checkout mode. |
| `GOOGLE_PLAY_PACKAGE_NAME` | For Play Billing | `com.example.ytmplayer` | Android / TWA Application ID in Google Play Console. |
| `GOOGLE_PLAY_SHA256_CERT_FINGERPRINTS` | For Play Billing | `AA:BB:CC:...` | SHA-256 fingerprint (comma-separated if multiple) for the TWA `/.well-known/assetlinks.json` endpoint. |
| `GOOGLE_PLAY_SERVICE_ACCOUNT_JSON` | For Play Billing | JSON / Base64 JSON | Google Cloud Service Account credentials with Android Publisher API (`androidpublisher`) permission to verify purchase tokens server-side. |
| `GOOGLE_PLAY_BILLING_SKUS` | Optional | `ytm_pro_monthly,ytm_pro_yearly,ytm_pro_lifetime` | List of registered Google Play products/subscriptions. |
| `DOWNLOAD_EXPIRY_DAYS` | No | `14` | Days before a downloaded music file is automatically deleted if not played by the user. |

## 5. Overcoming Datacenter IP Restrictions / YouTube Cookies

If the app runs on a VPS/Cloud with a datacenter IP and YouTube requests *"Sign in to confirm you're not a bot"* verification:

1. Export `cookies.txt` from your browser using a Netscape cookies extension on a logged-in YouTube session.
2. Open the **Settings** menu in the YTM Player web app, paste the `cookies.txt` contents into the YouTube Cookies section, and save. The server stores it at `./.ytm-data/cookies.txt`.

## 6. NPM Scripts Reference

| Command | Function |
| :--- | :--- |
| `npm start` | Checks and installs all requirements, builds the frontend if needed, then starts the production server (`NODE_ENV=production`). |
| `npm run preflight` | Only checks/installs requirements and builds `dist/` without starting the server (`--check-only`). |
| `npm run dev` | Runs the Express server with Vite dev middleware for local development. |
| `npm run build` | Builds the production frontend bundle to `dist/`, including the PWA Service Worker. |
| `npm run lint` | TypeScript type check (`tsc --noEmit`). |
| `npm run clean` | Removes the build output folder `dist/`. |

## 7. Verify After the Server is Running

Once the server is active, confirm normal operation via the following endpoints:

- **Web App**: `http://localhost:3000/`
- **Health Check**: `GET http://localhost:3000/api/health` → returns `{ ok: true, ytdlp: true, cookies: ... }`
- **Billing Status**: `GET http://localhost:3000/api/billing/status`
- **TWA Asset Links**: `GET http://localhost:3000/.well-known/assetlinks.json`
