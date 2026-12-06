let activeResolveController = null;

async function requestJson(url, options = {}) {
  const response = await fetch(url, options);
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const data = await response.json();
      if (data && data.detail) message = data.detail;
    } catch {
      // ignore non-json error body
    }
    throw new Error(message);
  }
  return response.json();
}

export async function fetchHealth() {
  return requestJson("/api/health");
}

export async function resolveInput(query, { quality = "normal", mode = "yt" } = {}) {
  if (activeResolveController) {
    activeResolveController.abort();
  }
  activeResolveController = new AbortController();
  const params = new URLSearchParams({
    q: query,
    quality,
    mode,
  });
  return requestJson(`/api/resolve?${params.toString()}`, {
    signal: activeResolveController.signal,
  });
}

export async function extractTrack(urlOrId, quality = "normal") {
  const params = new URLSearchParams({
    url: urlOrId,
    quality,
  });
  return requestJson(`/api/extract?${params.toString()}`);
}

export async function fetchRelated(track, quality = "normal") {
  const params = new URLSearchParams({
    id: track.id,
    title: track.title || "",
    artist: track.artist || "",
    quality,
    limit: "8",
  });
  return requestJson(`/api/related?${params.toString()}`);
}

export async function prefetchTracks(items) {
  if (!items || !items.length) return;
  try {
    await fetch("/api/prefetch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items }),
    });
  } catch {
    // non-fatal prefetch
  }
}

export function buildStreamUrl(videoId, quality = "normal", mode = "redirect") {
  const params = new URLSearchParams({ quality, mode });
  return `/api/stream/${encodeURIComponent(videoId)}?${params.toString()}`;
}

export function classifyInput(text) {
  const raw = (text || "").trim();
  if (!raw) return "search";
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return "video";
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      if (url.searchParams.has("list") || url.pathname.includes("/playlist")) {
        return "playlist";
      }
      return "video";
    } catch {
      return "video";
    }
  }
  return "search";
}
