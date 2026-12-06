const STORAGE_KEY = "ytm_player_state_v1";
const PLAYLISTS_KEY = "ytm_player_playlists_v1";

const DEFAULT_STATE = {
  queue: [],
  currentIndex: -1,
  quality: "normal",
  volume: 0.85,
  muted: false,
  shuffle: false,
  repeat: "off",
  radioAutoplay: true,
  streamMode: "redirect",
  lowBattery: false,
  theme: "auto",
  searchSource: "yt",
};

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STATE };
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_STATE,
      ...parsed,
      queue: Array.isArray(parsed.queue) ? parsed.queue : [],
    };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export function saveState(patch) {
  const merged = { ...loadState(), ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(merged));
  } catch {
    // ignore quota errors
  }
  return merged;
}

export function loadSavedPlaylists() {
  try {
    const raw = localStorage.getItem(PLAYLISTS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSavedPlaylists(playlists) {
  try {
    localStorage.setItem(PLAYLISTS_KEY, JSON.stringify(playlists));
  } catch {
    // ignore quota errors
  }
}
