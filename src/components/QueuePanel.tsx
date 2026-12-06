import { ArrowDown, ArrowUp, BookmarkPlus, Loader2, Lock, Play, Radio, Trash2, X } from 'lucide-react';
import type { Track } from '../shared/types';
import { formatDuration } from '../utils/youtubeUrl';
import { ArtworkImage } from './ArtworkImage';

interface QueuePanelProps {
  isOpen: boolean;
  isPro: boolean;
  queue: Track[];
  currentIndex: number;
  isPlaying: boolean;
  autoMixEnabled: boolean;
  isAutoMixLoading: boolean;
  autoMixSeedTitle: string | null;
  onToggleAutoMix: () => void;
  onClose: () => void;
  onPlayAtIndex: (index: number) => void;
  onMoveItem: (from: number, to: number) => void;
  onRemoveItem: (index: number) => void;
  onClearQueue: () => void;
  onSaveQueueAsPlaylist: () => void;
}

export function QueuePanel({
  isOpen,
  isPro,
  queue,
  currentIndex,
  autoMixEnabled,
  isAutoMixLoading,
  autoMixSeedTitle,
  onToggleAutoMix,
  onClose,
  onPlayAtIndex,
  onMoveItem,
  onRemoveItem,
  onClearQueue,
  onSaveQueueAsPlaylist,
}: QueuePanelProps) {
  if (!isOpen) return null;

  return (
    <aside
      aria-label="Playback Queue"
      className="fixed top-16 right-0 bottom-20 z-30 w-full sm:w-96 bg-[#111318] border-l border-white/[0.08] flex flex-col shadow-2xl"
    >
      <div className="px-4 py-3.5 border-b border-white/[0.07] space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-display font-semibold text-white">Up Next Queue</h2>
            <p className="text-xs text-zinc-400 font-mono-tabular">
              {queue.length} {queue.length === 1 ? 'track' : 'tracks'}
            </p>
          </div>

          <div className="flex items-center gap-1">
            {queue.length > 0 ? (
              <>
                <button
                  type="button"
                  onClick={onSaveQueueAsPlaylist}
                  aria-label="Save queue as playlist"
                  title={isPro ? 'Save queue as playlist' : 'Save queue as playlist (YTM Pro)'}
                  className="p-2 text-zinc-400 hover:text-white rounded-md hover:bg-white/[0.06] cursor-pointer"
                >
                  {isPro ? <BookmarkPlus className="w-4 h-4" /> : <Lock className="w-4 h-4 text-[#FF2E4C]" />}
                </button>
                <button
                  type="button"
                  onClick={onClearQueue}
                  aria-label="Clear playback queue"
                  title="Clear queue"
                  className="p-2 text-zinc-400 hover:text-red-400 rounded-md hover:bg-white/[0.06] cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </>
            ) : null}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close queue panel"
              className="p-2 text-zinc-400 hover:text-white rounded-md hover:bg-white/[0.06] cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.05]">
          <div className="min-w-0 flex items-center gap-2 text-xs text-zinc-300">
            {isAutoMixLoading ? (
              <Loader2 className="w-3.5 h-3.5 text-[#FF2E4C] animate-spin shrink-0" />
            ) : (
              <Radio
                className={`w-3.5 h-3.5 shrink-0 ${
                  autoMixEnabled ? 'text-[#FF2E4C]' : 'text-zinc-500'
                }`}
              />
            )}
            <span className="truncate">
              {isAutoMixLoading
                ? 'Building related mix...'
                : autoMixSeedTitle
                  ? `Auto-Mix: ${autoMixSeedTitle}`
                  : 'Auto-Mix related songs'}
            </span>
          </div>

          <button
            type="button"
            role="switch"
            aria-checked={autoMixEnabled}
            aria-label="Toggle Auto-Mix related songs"
            onClick={onToggleAutoMix}
            className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              autoMixEnabled
                ? 'bg-[#FF2E4C] text-white'
                : 'bg-white/[0.06] text-zinc-400 hover:text-white'
            }`}
          >
            {autoMixEnabled ? 'Auto-Mix On' : 'Auto-Mix Off'}
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {queue.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-zinc-300">Queue is empty</p>
            <p className="mt-1 text-xs text-zinc-500">
              Play any song to automatically build a related Auto-Mix queue.
            </p>
          </div>
        ) : (
          queue.map((track, idx) => {
            const isCurrent = idx === currentIndex;
            return (
              <div
                key={`${track.id}-${idx}`}
                className={`group flex items-center gap-2.5 px-2.5 py-2 rounded-lg border transition-colors ${
                  isCurrent
                    ? 'bg-white/[0.07] border-white/[0.12]'
                    : 'border-transparent hover:bg-white/[0.04]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onPlayAtIndex(idx)}
                  aria-label={`Play ${track.title} from queue`}
                  className="relative w-10 h-10 rounded overflow-hidden shrink-0 cursor-pointer"
                >
                  <ArtworkImage
                    src={track.thumbnail}
                    alt={track.title}
                    className="w-full h-full"
                  />
                  <span
                    className={`absolute inset-0 bg-black/50 flex items-center justify-center ${
                      isCurrent ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                    }`}
                  >
                    <Play className="w-3.5 h-3.5 text-white fill-white ml-0.5" />
                  </span>
                </button>

                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onPlayAtIndex(idx)}
                    className={`text-left text-xs font-medium truncate block max-w-full cursor-pointer ${
                      isCurrent ? 'text-[#FF2E4C]' : 'text-zinc-100'
                    }`}
                  >
                    {track.title}
                  </button>
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                    {track.artist} ·{' '}
                    <span className="font-mono-tabular">
                      {formatDuration(track.duration, track.isLive)}
                    </span>
                  </p>
                </div>

                <div className="flex items-center gap-0.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onMoveItem(idx, idx - 1)}
                    disabled={idx === 0}
                    aria-label={`Move ${track.title} up`}
                    className="p-1 text-zinc-500 hover:text-white disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onMoveItem(idx, idx + 1)}
                    disabled={idx === queue.length - 1}
                    aria-label={`Move ${track.title} down`}
                    className="p-1 text-zinc-500 hover:text-white disabled:opacity-25 cursor-pointer"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(idx)}
                    aria-label={`Remove ${track.title} from queue`}
                    className="p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
