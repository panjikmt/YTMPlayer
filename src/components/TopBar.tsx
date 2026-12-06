import { useEffect, useMemo, useRef, useState } from 'react';
import { Clock, Link2, ListVideo, Menu, Search, SlidersHorizontal, X } from 'lucide-react';
import type { SearchHistoryEntry } from '../shared/types';
import { parseYouTubeInput } from '../utils/youtubeUrl';

interface TopBarProps {
  query: string;
  onQueryChange: (value: string) => void;
  onSubmitCommand: (value: string) => void;
  isPro: boolean;
  onOpenUpgrade: () => void;
  searchHistory: SearchHistoryEntry[];
  onDeleteSearchHistory: (query: string) => void;
  onClearSearchHistory: () => void;
  isLoading: boolean;
  onOpenMenu: () => void;
  onOpenSettings: () => void;
  sleepSecondsLeft: number | null;
  sleepMode: string;
}

export function TopBar({
  query,
  onQueryChange,
  onSubmitCommand,
  isPro,
  onOpenUpgrade,
  searchHistory,
  onDeleteSearchHistory,
  onClearSearchHistory,
  isLoading,
  onOpenMenu,
  onOpenSettings,
  sleepSecondsLeft,
  sleepMode,
}: TopBarProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [dropdownOpen, setDropdownOpen] = useState(false);

  const parsed = useMemo(() => parseYouTubeInput(query), [query]);

  const matchingHistory = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return searchHistory.slice(0, 8);
    return searchHistory
      .filter((entry) => entry.query.toLowerCase().includes(q))
      .slice(0, 6);
  }, [query, searchHistory]);

  // '/' keyboard shortcut focuses the universal command bar
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable);
      if (e.key === '/' && !isEditing) {
        e.preventDefault();
        inputRef.current?.focus();
        setDropdownOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Close search history dropdown when clicking outside
  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setDropdownOpen(false);
    onSubmitCommand(query);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text');
    if (!pasted) return;
    const classified = parseYouTubeInput(pasted);
    if (classified.kind === 'playlist' || classified.kind === 'single') {
      setDropdownOpen(false);
      setTimeout(() => {
        onSubmitCommand(pasted);
      }, 20);
    }
  };

  const actionLabel =
    parsed.kind === 'playlist'
      ? 'Read Playlist'
      : parsed.kind === 'single'
        ? 'Load Link'
        : 'Search';

  return (
    <header className="h-16 px-4 sm:px-6 border-b border-white/[0.08] bg-[#0A0B0E]/95 backdrop-blur-md flex items-center justify-between gap-4 shrink-0 sticky top-0 z-30">
      <div className="flex items-center gap-3 flex-1 min-w-0 max-w-3xl" ref={containerRef}>
        <button
          type="button"
          onClick={onOpenMenu}
          aria-label="Open navigation menu"
          className="lg:hidden p-2 -ml-1 text-zinc-300 hover:text-white rounded-lg hover:bg-white/[0.06]"
        >
          <Menu className="w-5 h-5" />
        </button>

        <form onSubmit={handleSubmit} className="relative flex items-center gap-2 flex-1 min-w-0">
          <div className="relative flex-1 min-w-0">
            <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-zinc-400">
              {parsed.kind === 'playlist' ? (
                <ListVideo className="w-4 h-4 text-[#FF2E4C]" />
              ) : parsed.kind === 'single' ? (
                <Link2 className="w-4 h-4 text-[#FF2E4C]" />
              ) : (
                <Search className="w-4 h-4" />
              )}
            </span>

            <input
              ref={inputRef}
              type="text"
              value={query}
              onFocus={() => setDropdownOpen(true)}
              onChange={(e) => {
                onQueryChange(e.target.value);
                setDropdownOpen(true);
              }}
              onPaste={handlePaste}
              aria-label="Search music or paste a YouTube link or playlist URL"
              placeholder="Search songs, artists, or paste a YouTube / playlist link..."
              className="w-full h-10 pl-10 pr-9 rounded-lg bg-[#14171F] border border-white/[0.09] text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#FF2E4C]/70 focus:ring-1 focus:ring-[#FF2E4C]/50 transition-colors"
            />

            {query ? (
              <button
                type="button"
                onClick={() => onQueryChange('')}
                aria-label="Clear search input"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-zinc-400 hover:text-white rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : null}

            {dropdownOpen && parsed.kind === 'search' && (isPro ? matchingHistory.length > 0 : true) ? (
              <div
                role="region"
                aria-label="Recent Search History"
                className="absolute left-0 right-0 top-12 rounded-xl border border-white/[0.1] bg-[#14171F] shadow-2xl overflow-hidden z-40"
              >
                {!isPro ? (
                  <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <span className="text-xs text-zinc-400">
                      Save search history with <span className="text-zinc-200">YTM Pro</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setDropdownOpen(false);
                        onOpenUpgrade();
                      }}
                      className="text-xs font-medium text-[#FF2E4C] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      Unlock Pro
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="px-3.5 py-2 border-b border-white/[0.06] flex items-center justify-between">
                      <span className="text-xs font-medium text-zinc-400">Recent Searches</span>
                      <button
                        type="button"
                        onClick={onClearSearchHistory}
                        className="text-xs text-zinc-400 hover:text-white cursor-pointer"
                      >
                        Clear all
                      </button>
                    </div>
                    <div className="py-1 max-h-64 overflow-y-auto">
                      {matchingHistory.map((item) => (
                        <div
                          key={item.query}
                          className="flex items-center justify-between px-3 py-1.5 hover:bg-white/[0.05] transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => {
                              onQueryChange(item.query);
                              setDropdownOpen(false);
                              onSubmitCommand(item.query);
                            }}
                            className="flex items-center gap-2.5 flex-1 min-w-0 text-left text-sm text-zinc-200 hover:text-white py-1 cursor-pointer"
                          >
                            <Clock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                            <span className="truncate">{item.query}</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => onDeleteSearchHistory(item.query)}
                            aria-label={`Remove "${item.query}" from search history`}
                            className="p-1 text-zinc-500 hover:text-white rounded cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={isLoading || !query.trim()}
            className="h-10 px-4 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] disabled:opacity-45 disabled:pointer-events-none text-white text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {isLoading ? 'Loading...' : actionLabel}
          </button>
        </form>
      </div>

      <div className="flex items-center gap-3 shrink-0">
        {sleepMode !== 'off' ? (
          <span className="hidden sm:inline text-xs font-mono-tabular text-zinc-300 whitespace-nowrap">
            {sleepMode === 'track'
              ? 'Sleep: End of track'
              : `Sleep: ${Math.floor((sleepSecondsLeft || 0) / 60)}:${String(
                  (sleepSecondsLeft || 0) % 60
                ).padStart(2, '0')}`}
          </span>
        ) : null}

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open Equalizer and Audio Settings"
          className="h-10 px-3.5 rounded-lg border border-white/[0.1] bg-[#14171F] hover:bg-[#1A1E28] text-sm font-medium text-zinc-200 hover:text-white flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <SlidersHorizontal className="w-4 h-4 text-zinc-400" />
          <span className="hidden sm:inline">Audio &amp; EQ</span>
        </button>
      </div>
    </header>
  );
}
