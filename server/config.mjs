import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const APP_NAME = "YTM Player";
export const APP_SLUG = "ytm-player";
export const VERSION = "2.0.0";

export const ROOT_DIR = path.resolve(__dirname, "..");
export const DIST_DIR = path.join(ROOT_DIR, "dist");

export const HOST = process.env.YTM_HOST || "127.0.0.1";
export const PORT = Number(process.env.YTM_PORT || 8765);

export const STREAM_CACHE_MAX = Number(process.env.YTM_STREAM_CACHE_MAX || 256);
export const META_CACHE_MAX = Number(process.env.YTM_META_CACHE_MAX || 128);
export const META_CACHE_TTL_MS = Number(process.env.YTM_META_CACHE_TTL || 900) * 1000;
export const DEFAULT_STREAM_TTL_MS = 4 * 3600 * 1000;

export const PLAYLIST_DEFAULT_LIMIT = Number(process.env.YTM_PLAYLIST_LIMIT || 150);
export const SEARCH_DEFAULT_LIMIT = Number(process.env.YTM_SEARCH_LIMIT || 15);

export const VALID_QUALITIES = new Set(["low", "normal", "highest"]);

export function getInstallDir() {
  if (process.platform === "win32") {
    const base = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local");
    return path.join(base, "YTMPlayer");
  }
  if (typeof process.geteuid === "function" && process.geteuid() === 0) {
    return path.join("/opt", APP_SLUG);
  }
  const xdg = process.env.XDG_DATA_HOME || path.join(os.homedir(), ".local", "share");
  return path.join(xdg, APP_SLUG);
}
