import {
  Crown,
  Disc3,
  Heart,
  Library,
  Link2,
  ListMusic,
  Plus,
  Search,
  UserCircle2,
  X,
} from 'lucide-react';
import type { ActiveNavView, UserPlaylist } from '../shared/types';
import type { MonetizedFeature } from '../utils/monetization';

interface SidebarProps {
  activeView: ActiveNavView;
  onNavigate: (view: ActiveNavView) => void;
  userPlaylists: UserPlaylist[];
  likedCount: number;
  selectedUserPlaylistId: string | null;
  onSelectUserPlaylist: (playlistId: string) => void;
  onOpenCreatePlaylist: () => void;
  isPro: boolean;
  onOpenBilling: () => void;
  onRequestUpgrade: (feature: MonetizedFeature) => void;
  activeUserName: string;
  onOpenUserSwitcher: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  activeView,
  onNavigate,
  userPlaylists,
  likedCount,
  selectedUserPlaylistId,
  onSelectUserPlaylist,
  onOpenCreatePlaylist,
  isPro,
  onOpenBilling,
  onRequestUpgrade,
  activeUserName,
  onOpenUserSwitcher,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navItems: Array<{ id: ActiveNavView; label: string; icon: typeof Disc3 }> = [
    { id: 'discover', label: 'Discover', icon: Disc3 },
    { id: 'search', label: 'Search Music', icon: Search },
    { id: 'playlist', label: 'Link & Playlist', icon: Link2 },
    { id: 'library', label: 'Library', icon: Library },
    { id: 'liked', label: 'Liked Songs', icon: Heart },
  ];

  const handleNav = (view: ActiveNavView) => {
    onNavigate(view);
    onCloseMobile();
  };

  return (
    <>
      {mobileOpen ? (
        <div
          className="fixed inset-0 z-40 bg-black/70 backdrop-blur-xs lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      ) : null}

      <aside
        aria-label="Primary navigation"
        className={`fixed inset-y-0 left-0 z-50 w-[248px] shrink-0 bg-[#111318] border-r border-white/[0.08] flex flex-col transition-transform duration-200 lg:static lg:z-auto lg:translate-x-0 ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/[0.06] shrink-0">
          <a
            href="#discover"
            onClick={(e) => {
              e.preventDefault();
              handleNav('discover');
            }}
            className="flex items-center gap-2.5 text-lg font-display font-bold tracking-tight text-white whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF2E4C] rounded-md"
          >
            <span className="w-7 h-7 rounded-md bg-[#FF2E4C] flex items-center justify-center text-white shrink-0">
              <svg viewBox="0 0 24 24" className="w-4 h-4 fill-current" aria-hidden="true">
                <path d="M8 5.14v14l11-7-11-7z" />
              </svg>
            </span>
            <span>YTM Player</span>
          </a>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="lg:hidden p-2 text-zinc-400 hover:text-white rounded-md"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <nav className="p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeView === item.id && !selectedUserPlaylistId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF2E4C] cursor-pointer ${
                  isActive
                    ? 'bg-white/[0.08] text-white'
                    : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#FF2E4C]' : 'text-zinc-400'}`}
                  />
                  <span>{item.label}</span>
                </span>
                {item.id === 'liked' && likedCount > 0 ? (
                  <span className="text-xs font-mono-tabular text-zinc-500">{likedCount}</span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="mt-2 pt-3 border-t border-white/[0.06] px-3 flex-1 overflow-y-auto">
          <div className="flex items-center justify-between px-2 mb-2">
            <span className="text-xs font-medium text-zinc-400">Your Playlists</span>
            <button
              type="button"
              onClick={() => {
                if (!isPro) {
                  onRequestUpgrade('save_playlist');
                  onCloseMobile();
                  return;
                }
                onOpenCreatePlaylist();
              }}
              aria-label="Create new playlist"
              className="p-1.5 text-zinc-400 hover:text-white rounded-md hover:bg-white/[0.06] transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>

          {userPlaylists.length === 0 ? (
            <p className="px-2 py-3 text-xs text-zinc-500 leading-relaxed">
              {isPro
                ? 'Save a queue or auto-read YouTube playlist to access it here.'
                : 'Playlist playback is free. Upgrade to YTM Pro to save custom playlists.'}
            </p>
          ) : (
            <div className="space-y-0.5">
              {userPlaylists.map((pl) => {
                const isSelected = activeView === 'library' && selectedUserPlaylistId === pl.id;
                return (
                  <button
                    key={pl.id}
                    type="button"
                    onClick={() => {
                      onSelectUserPlaylist(pl.id);
                      onCloseMobile();
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg text-sm transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#FF2E4C] cursor-pointer ${
                      isSelected
                        ? 'bg-white/[0.08] text-white'
                        : 'text-zinc-400 hover:text-white hover:bg-white/[0.04]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <ListMusic className="w-3.5 h-3.5 shrink-0 text-zinc-500" />
                      <span className="truncate">{pl.name}</span>
                    </span>
                    <span className="text-xs font-mono-tabular text-zinc-500 shrink-0">
                      {pl.tracks.length}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* YTM Pro Billing & User Session Footer (padded above bottom PlayerDock) */}
        <div className="p-3 pb-24 border-t border-white/[0.06] space-y-2">
          <button
            type="button"
            onClick={() => {
              onOpenBilling();
              onCloseMobile();
            }}
            aria-label={isPro ? 'Manage YTM Pro subscription' : 'Upgrade to YTM Pro'}
            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
              isPro
                ? 'bg-[#FF2E4C]/10 border-[#FF2E4C]/35 hover:bg-[#FF2E4C]/15'
                : 'bg-white/[0.03] border-white/[0.07] hover:bg-white/[0.07]'
            }`}
          >
            <span className="flex items-center gap-2.5 min-w-0">
              <Crown className={`w-4 h-4 shrink-0 ${isPro ? 'text-[#FF2E4C]' : 'text-zinc-400'}`} />
              <span className="text-xs font-medium text-white truncate">
                {isPro ? 'YTM Pro Active' : 'Upgrade to Pro'}
              </span>
            </span>
            <span className="text-[11px] text-zinc-400 shrink-0">
              {isPro ? 'Plan' : 'Google Play'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              onOpenUserSwitcher();
              onCloseMobile();
            }}
            aria-label={`Switch user session (${activeUserName})`}
            className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.06] text-left transition-colors cursor-pointer"
          >
            <UserCircle2 className="w-4 h-4 text-[#FF2E4C] shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-medium text-white truncate">{activeUserName}</p>
              <p className="text-[11px] text-zinc-400 truncate">User Session</p>
            </div>
          </button>
        </div>
      </aside>
    </>
  );
}
