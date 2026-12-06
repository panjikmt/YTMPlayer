const DB_NAME = 'YTMPlayerCache';
const STORE_NAME = 'audioCache';
const MAX_FILES = 100;
const AUTO_DOWNLOAD_LIMIT = 50;

interface CacheEntry {
  videoId: string;
  blob: Blob;
  lastPlayed: number;
  title: string;
  size: number;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function openDB(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'videoId' });
        store.createIndex('lastPlayed', 'lastPlayed', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

export { MAX_FILES, AUTO_DOWNLOAD_LIMIT };

export async function getCachedTrack(videoId: string): Promise<CacheEntry | null> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(videoId);
    req.onsuccess = () => resolve((req.result as CacheEntry) || null);
    req.onerror = () => reject(req.error);
  });
}

export async function cacheTrack(videoId: string, blob: Blob, title: string): Promise<void> {
  const db = await openDB();
  const entry: CacheEntry = {
    videoId,
    blob,
    lastPlayed: Date.now(),
    title,
    size: blob.size,
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(entry);
    tx.oncomplete = async () => {
      await enforceMaxFiles(db);
      resolve();
    };
    tx.onerror = () => reject(tx.error);
  });
}

async function enforceMaxFiles(db: IDBDatabase): Promise<void> {
  const tx = db.transaction(STORE_NAME, 'readonly');
  const store = tx.objectStore(STORE_NAME);
  const all: CacheEntry[] = await new Promise((resolve, reject) => {
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result as CacheEntry[]);
    req.onerror = () => reject(req.error);
  });

  if (all.length <= MAX_FILES) return;

  const sorted = [...all].sort((a, b) => a.lastPlayed - b.lastPlayed);
  const toRemove = sorted.slice(0, all.length - MAX_FILES);

  const delTx = db.transaction(STORE_NAME, 'readwrite');
  const delStore = delTx.objectStore(STORE_NAME);
  for (const entry of toRemove) {
    delStore.delete(entry.videoId);
  }
  await new Promise<void>((resolve, reject) => {
    delTx.oncomplete = () => resolve();
    delTx.onerror = () => reject(delTx.error);
  });
}

export async function updateLastPlayed(videoId: string): Promise<void> {
  const entry = await getCachedTrack(videoId);
  if (!entry) return;
  entry.lastPlayed = Date.now();
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(entry);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listCachedTracks(): Promise<CacheEntry[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result as CacheEntry[]);
    req.onerror = () => reject(req.error);
  });
}

export async function clearAllCache(): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function isCached(videoId: string): Promise<boolean> {
  const entry = await getCachedTrack(videoId);
  return entry !== null;
}

export async function removeCachedTrack(videoId: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(videoId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/**
 * Fetch audio blob from server stream endpoint and cache it locally.
 * Returns the cached entry.
 */
export async function fetchAndCacheTrack(
  videoId: string,
  streamUrl: string,
  title: string,
  signal?: AbortSignal
): Promise<CacheEntry> {
  const res = await fetch(streamUrl, { signal });
  if (!res.ok) throw new Error(`Stream fetch failed: ${res.status}`);
  const blob = await res.blob();
  await cacheTrack(videoId, blob, title);
  return getCachedTrack(videoId) as Promise<CacheEntry>;
}

/**
 * Get a playable blob URL for a cached track. Updates lastPlayed timestamp.
 */
export async function getCachedPlayableUrl(videoId: string): Promise<string | null> {
  const entry = await getCachedTrack(videoId);
  if (!entry) return null;
  await updateLastPlayed(videoId);
  return URL.createObjectURL(entry.blob);
}

export function getCacheStats(): { maxFiles: number; autoDownloadLimit: number } {
  return { maxFiles: MAX_FILES, autoDownloadLimit: AUTO_DOWNLOAD_LIMIT };
}
