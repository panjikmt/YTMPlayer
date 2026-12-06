# YTM Player

Lightweight, low-battery, real-time YouTube Music web player built with **Vite**, **Node.js**, and standalone **[yt-dlp](https://github.com/yt-dlp/yt-dlp)** (zero Python runtime required).

## Features

- **Audio-Only Streaming (`low` / `normal` / `highest`)**: Extracts direct streamable audio URLs via standalone `yt-dlp` (no video decoding), with automatic Safari M4A compatibility and optional local HTTP Range proxy fallback.
- **Background Playback & Media Session API**: Native `<audio>` playback continues when tabs are switched or mobile screens are locked, with OS lockscreen/media-key controls (`play`, `pause`, `next`, `previous`, `seek`).
- **Smart Omni Search & Auto-Read Playlist**:
  - **Search Music** via YouTube or YouTube Music (`ytsearch` / `ytmsearch`).
  - **Single Link** (`youtube.com/watch?v=...`, `youtu.be/...`, `music.youtube.com/...`) auto-extracts and plays.
  - **Auto-Read Playlist** (`youtube.com/playlist?list=...`, `&list=...`, Mix `RD...`) auto-detects on paste or submit and parses all tracks into JSON.
- **Real-Time Player Features**: Queue management (reorder, remove, clear), Shuffle, Repeat (`off` / `all` / `one`), Radio Autoplay, Sleep Timer, Saved Local Playlists, Keyboard Shortcuts, and Light/Dark system theme support.
- **Low Battery Consumption**: Tiny Vite-bundled vanilla ESM client (~17 KB gzipped), zero polling loops, CSS `content-visibility: auto`, lazy-loaded thumbnails, and an Ultra Battery Saver toggle.

---

## One-Command Deployment (Any System)

### Windows (PowerShell)
```powershell
.\ytm-player.ps1
```

### Linux / macOS
```bash
chmod +x ytm-player.sh
./ytm-player.sh
```

What `install` automatically does:
1. Detects and auto-installs **Node.js 18+** (and optional `ffmpeg`) if missing.
2. Installs Vite dev dependencies, builds the optimized production frontend into `dist/`, and copies only `server/`, `dist/`, `package.json`, and `ytmctl.mjs` to the system install directory (`%LOCALAPPDATA%\YTMPlayer` on Windows, `~/.local/share/ytm-player` or `/opt/ytm-player` on Unix).
3. Automatically downloads the standalone native **`yt-dlp`** executable from GitHub Releases into the app `bin/` folder (no Python installation needed).
4. Registers and starts a native background service (`Task Scheduler` + hidden `node.exe` on Windows, `systemd` or detached daemon on Linux, `launchd` on macOS).
5. Exposes the global `ytm-player` CLI command.

Open **http://127.0.0.1:8765** once installed.

---

## Deploy to Vercel (Automatic)

YTM Player includes zero-config Vercel support ([vercel.json](vercel.json) + serverless entrypoint [api/index.mjs](api/index.mjs)):

1. **GitHub -> Vercel Auto-Deploy (Recommended)**:
   - Push this repository to GitHub and import it in the Vercel Dashboard, **or** add `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID` to your GitHub Repository Secrets so [deploy-vercel.yml](.github/workflows/deploy-vercel.yml) builds and deploys automatically on every push to `main`/`master` (plus preview deploys on PRs).
2. **One-Command CLI Deploy**:
   ```bash
   npm run deploy:vercel
   ```
3. **How Serverless `yt-dlp` Works on Vercel**:
   - Vite builds the static frontend into `dist/` served from Vercel's CDN.
   - Requests to `/api/*` route to `api/index.mjs`, which automatically bootstraps the standalone Linux `yt-dlp` binary into `/tmp/yt-dlp` on cold start (zero Python required).
   - *(Optional)* If YouTube challenges datacenter IPs, set `YTM_COOKIES_B64` (base64-encoded Netscape `cookies.txt`) or `YTM_YTDLP_EXTRACTOR_ARGS` in Vercel Project Environment Variables.

---

## Development (Vite HMR + Node API)

```bash
npm run dev:server   # Terminal 1: Node.js API on :8765
npm run dev          # Terminal 2: Vite dev server on :5173 (proxies /api -> :8765)
```

---

## Service Lifecycle Commands

| Command | Description |
| :--- | :--- |
| `ytm-player install [--host 127.0.0.1] [--port 8765]` | Build with Vite, download `yt-dlp`, register service, and start in background |
| `ytm-player status` | Show running state, PID, Node.js runtime, `yt-dlp` version, and uptime |
| `ytm-player start` | Start the background service |
| `ytm-player stop` | Stop the background service cleanly |
| `ytm-player restart` | Restart the background service |
| `ytm-player logs [--lines 50]` | View service logs |
| `ytm-player update` | Update `yt-dlp` (`yt-dlp -U`), rebuild Vite bundle if from source, and restart |
| `ytm-player uninstall` | Stop service, remove OS startup/service registration, CLI shim, and delete all installed files |

---

## Backend API Endpoints

- `GET /api/health` — Backend, Node.js runtime, and `yt-dlp` version check.
- `GET /api/extract?url=<url>&quality=low|normal|highest` — Extract audio metadata + direct `stream_url`, `proxy_url`, and all 3 quality tiers.
- `GET /api/search?q=<query>&limit=15&quality=normal&mode=yt|ytm&format=object|array` — Search YouTube/YT Music and return tracks with titles, thumbnails, and streamable URLs.
- `GET /api/playlist?url=<playlist_url>&quality=normal&limit=150&format=object|array` — Parse YouTube playlist metadata and tracks.
- `GET /api/resolve?q=<query_or_url>&quality=normal` — Auto-detects single video, playlist, or search query.
- `GET /api/stream/{video_id}?quality=low|normal|highest&mode=redirect|proxy` — Stream endpoint (`302` redirect or Range-enabled byte proxy).
- `GET /api/related?id=<video_id>&title=...&artist=...` — Fetch related tracks for Radio Autoplay.
