import { useEffect, useState } from 'react';
import { Crown, Moon, Radio, ShieldCheck, Sliders, X, Trash2 } from 'lucide-react';
import { EQ_FREQUENCIES, EQ_PRESETS } from '../shared/types';
import type { SleepTimerMode } from '../hooks/useAudioPlayer';
import { PWAInstallButton } from './PWAInstallButton';
import {
  clearAllCache,
  listCachedTracks,
  getCacheStats,
} from '../utils/localCache';

interface SettingsEqModalProps {
  isOpen: boolean;
  onClose: () => void;
  eqGains: number[];
  onChangeEqGains: (gains: number[]) => void;
  sleepMode: SleepTimerMode;
  sleepSecondsLeft: number | null;
  onSelectSleepTimer: (mode: SleepTimerMode) => void;
  wakeLockActive: boolean;
  onToggleWakeLock: () => void;
  isPro: boolean;
  onOpenBilling: () => void;
}

export function SettingsEqModal({
  isOpen,
  onClose,
  eqGains,
  onChangeEqGains,
  sleepMode,
  sleepSecondsLeft,
  onSelectSleepTimer,
  wakeLockActive,
  onToggleWakeLock,
  isPro,
  onOpenBilling,
}: SettingsEqModalProps) {
  if (!isOpen) return null;

  const [cacheLoading, setCacheLoading] = useState(false);
  const [cacheCount, setCacheCount] = useState(0);
  const { maxFiles } = getCacheStats();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const tracks = await listCachedTracks();
        if (!cancelled) setCacheCount(tracks.length);
      } catch {
        // ignore
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const formatFreq = (hz: number) => (hz >= 1000 ? `${hz / 1000}k` : `${hz}`);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Audio Equalizer and Playback Settings"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl border border-white/[0.1] bg-[#12141A] p-6 space-y-6 shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/[0.08] pb-4">
          <div className="flex items-center gap-2.5">
            <Sliders className="w-5 h-5 text-[#FF2E4C]" />
            <h2 className="text-lg font-display font-bold text-white">
              Studio Equalizer &amp; Background Play
            </h2>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings modal"
            className="p-2 text-zinc-400 hover:text-white rounded-lg hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 10-Band Equalizer (Pro feature) */}
        <section className="space-y-4">
          {isPro ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-display font-semibold text-white">10-Band Equalizer</h3>
                  <p className="text-xs text-zinc-400">
                    Applies in real time when streaming direct yt-dlp audio
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {EQ_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onChangeEqGains([...preset.gains])}
                      className="px-2.5 py-1 rounded-md bg-white/[0.05] hover:bg-white/[0.12] border border-white/[0.08] text-xs text-zinc-200 cursor-pointer"
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-5 sm:grid-cols-10 gap-2 pt-2 bg-[#0A0B0E] rounded-xl border border-white/[0.07] p-4">
                {EQ_FREQUENCIES.map((freq, idx) => (
                  <div key={freq} className="flex flex-col items-center gap-2">
                    <span className="text-[11px] font-mono-tabular text-zinc-400">
                      {eqGains[idx] > 0 ? `+${eqGains[idx]}` : eqGains[idx]}
                    </span>
                    <input
                      type="range"
                      min={-12}
                      max={12}
                      step={1}
                      value={eqGains[idx] ?? 0}
                      onChange={(e) => {
                        const next = [...eqGains];
                        next[idx] = Number(e.target.value);
                        onChangeEqGains(next);
                      }}
                      aria-label={`${formatFreq(freq)} Hz equalizer gain`}
                      className="h-24 w-2 accent-[#FF2E4C] cursor-pointer [writing-mode:vertical-lr] [direction:rtl]"
                    />
                    <span className="text-[11px] font-mono-tabular text-zinc-400">
                      {formatFreq(freq)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="rounded-xl border border-[#FF2E4C]/30 bg-[#FF2E4C]/10 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Crown className="w-4 h-4 text-[#FF2E4C]" />
                <h3 className="text-sm font-display font-semibold text-white">
                  10-Band Equalizer (Pro)
                </h3>
              </div>
              <p className="text-xs text-zinc-300 leading-relaxed">
                Upgrade to YTM Pro to unlock the 10-band graphic equalizer.
              </p>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenBilling();
                }}
                className="h-9 px-4 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] text-white text-xs font-medium cursor-pointer"
              >
                Upgrade to Pro
              </button>
            </div>
          )}
        </section>

        {/* Background Play & Sleep Timer */}
        <section className="grid sm:grid-cols-2 gap-4">
          <div className="rounded-xl border border-white/[0.08] bg-[#0A0B0E] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Moon className="w-4 h-4 text-[#FF2E4C]" />
              <h3 className="text-sm font-display font-semibold text-white">Sleep Timer</h3>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  ['off', 'Off'],
                  ['15', '15m'],
                  ['30', '30m'],
                  ['60', '60m'],
                  ['track', 'End of track'],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onSelectSleepTimer(mode)}
                  className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                    sleepMode === mode
                      ? 'bg-[#FF2E4C] text-white'
                      : 'bg-white/[0.05] text-zinc-300 hover:bg-white/[0.1]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {sleepSecondsLeft !== null ? (
              <p className="text-xs font-mono-tabular text-zinc-400">
                Pausing in {Math.floor(sleepSecondsLeft / 60)}:
                {String(sleepSecondsLeft % 60).padStart(2, '0')}
              </p>
            ) : null}
          </div>

          <div className="rounded-xl border border-white/[0.08] bg-[#0A0B0E] p-4 space-y-3">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-[#FF2E4C]" />
              <h3 className="text-sm font-display font-semibold text-white">
                Background &amp; Lock Screen
              </h3>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Media Session controls and silent Web Audio keep-alive stay active across background
              tabs.
            </p>
            <button
              type="button"
              onClick={onToggleWakeLock}
              className={`h-9 px-3.5 rounded-lg border text-xs font-medium inline-flex items-center gap-2 cursor-pointer ${
                wakeLockActive
                  ? 'border-[#FF2E4C]/50 bg-[#FF2E4C]/15 text-white'
                  : 'border-white/[0.1] bg-white/[0.04] text-zinc-300 hover:text-white'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
              <span>{wakeLockActive ? 'Screen Wake Lock Active' : 'Keep Screen Awake'}</span>
            </button>
          </div>
        </section>

        {/* App Installation & Google Play Billing */}
        <section className="rounded-xl border border-white/[0.08] bg-[#0A0B0E] p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold text-white">YTM Player App &amp; Billing</p>
            <p className="text-xs text-zinc-400 mt-0.5">
              {isPro
                ? 'YTM Pro active via Google Play Billing.'
                : 'Free tier active. Core playback and playlist streaming are unrestricted.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenBilling();
              }}
              className="h-9 px-3.5 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Crown className="w-3.5 h-3.5" />
              <span>{isPro ? 'Manage Pro Plan' : 'Upgrade to Pro'}</span>
            </button>
          </div>
        </section>

        {/* Local Cache */}
        <section className="rounded-xl border border-white/[0.08] bg-[#0A0B0E] p-4 space-y-3">
          <div className="flex items-center gap-2">
            <Trash2 className="w-4 h-4 text-[#FF2E4C]" />
            <h3 className="text-sm font-display font-semibold text-white">Local Audio Cache</h3>
          </div>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Tracks are saved to browser cache for instant playback (no server stream). Max {maxFiles}
            files; oldest unplayed files are removed automatically.
          </p>
          <div className="flex items-center gap-2 text-xs">
            <span className="font-mono-tabular text-zinc-300">
              {cacheCount} / {maxFiles} files cached
            </span>
            <button
              type="button"
              disabled={cacheLoading}
              onClick={async () => {
                setCacheLoading(true);
                try {
                  await clearAllCache();
                  setCacheCount(0);
                } finally {
                  setCacheLoading(false);
                }
              }}
              className={`h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-40 ${
                cacheLoading
                  ? 'border-[#FF2E4C]/50 bg-[#FF2E4C]/15 text-white animate-pulse'
                  : cacheCount > 0
                    ? 'border-white/[0.1] bg-white/[0.04] text-zinc-300 hover:text-white hover:bg-white/[0.08]'
                    : 'border-white/[0.06] text-zinc-500'
              }`}
            >
              {cacheLoading ? 'Menghapus...' : 'Clear Local Cache'}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
