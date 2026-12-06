import { useEffect, useState } from 'react';
import {
  Check,
  Crown,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react';
import type {
  BillingEntitlement,
  BillingStatusResponse,
  ProPlan,
  ProPlanId,
} from '../shared/types';
import {
  activatePreviewEntitlement,
  fetchBillingStatus,
  fetchLocalizedPlayPlans,
  purchaseViaGooglePlay,
  restoreGooglePlayPurchases,
} from '../utils/googlePlayBilling';
import { MONETIZED_FEATURE_COPY, PRO_PLANS, type MonetizedFeature } from '../utils/monetization';

interface BillingModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId: string;
  userName: string;
  isPro: boolean;
  entitlement?: BillingEntitlement | null;
  highlightedFeature?: MonetizedFeature | null;
  onEntitlementUpdated: (entitlement: BillingEntitlement | null) => void;
}

export function BillingModal({
  isOpen,
  onClose,
  userId,
  userName,
  isPro,
  entitlement,
  highlightedFeature,
  onEntitlementUpdated,
}: BillingModalProps) {
  const [plans, setPlans] = useState<ProPlan[]>(PRO_PLANS);
  const [selectedPlanId, setSelectedPlanId] = useState<ProPlanId>('yearly');
  const [billingStatus, setBillingStatus] = useState<BillingStatusResponse | null>(null);
  const [digitalGoodsAvailable, setDigitalGoodsAvailable] = useState(false);
  const [loadingInit, setLoadingInit] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setError(null);
    setNotice(null);
    setLoadingInit(true);

    Promise.all([
      fetchBillingStatus().catch(() => null),
      fetchLocalizedPlayPlans(PRO_PLANS).catch(() => ({
        plans: PRO_PLANS,
        digitalGoodsAvailable: false,
      })),
    ])
      .then(([statusData, localized]) => {
        if (cancelled) return;
        if (statusData) setBillingStatus(statusData);
        setPlans(localized.plans);
        setDigitalGoodsAvailable(localized.digitalGoodsAvailable);
      })
      .finally(() => {
        if (!cancelled) setLoadingInit(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  if (!isOpen) return null;

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || plans[1] || plans[0];
  const featureBanner = highlightedFeature ? MONETIZED_FEATURE_COPY[highlightedFeature] : null;

  const handleGooglePlayCheckout = async () => {
    setError(null);
    setNotice(null);
    setProcessing(true);
    try {
      const result = await purchaseViaGooglePlay(userId, selectedPlan);
      onEntitlementUpdated(result);
      setNotice(`Google Play verified ${selectedPlan.name}. YTM Pro is now active.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Google Play purchase did not complete');
    } finally {
      setProcessing(false);
    }
  };

  const handlePreviewActivate = async () => {
    setError(null);
    setNotice(null);
    setProcessing(true);
    try {
      const result = await activatePreviewEntitlement(userId, selectedPlan.id);
      onEntitlementUpdated(result);
      setNotice(`Preview YTM Pro activated (${selectedPlan.name}) for ${userName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to activate preview plan');
    } finally {
      setProcessing(false);
    }
  };

  const handleRestore = async () => {
    setError(null);
    setNotice(null);
    setProcessing(true);
    try {
      const restored = await restoreGooglePlayPurchases(userId);
      if (restored) {
        onEntitlementUpdated(restored);
        setNotice(`Restored Google Play purchase (${restored.sku}).`);
      } else {
        setNotice(
          digitalGoodsAvailable
            ? 'No active Google Play purchases were found for this account.'
            : 'Restore via Google Play is available inside the Android Play Store app.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore Google Play purchases');
    } finally {
      setProcessing(false);
    }
  };

  const handleCancelPreview = () => {
    onEntitlementUpdated(null);
    setNotice('Reverted session to Free tier. Core music playback remains active.');
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="YTM Pro Google Play Billing"
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-white/[0.1] bg-[#12141A] p-6 space-y-5 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-white/[0.08] pb-4">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl bg-[#FF2E4C]/15 border border-[#FF2E4C]/35 flex items-center justify-center text-[#FF2E4C] shrink-0">
              <Crown className="w-4 h-4" />
            </span>
            <div>
              <h2 className="text-lg font-display font-bold text-white">YTM Pro</h2>
              <p className="text-xs text-zinc-400">
                Google Play Billing integration for {userName}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close YTM Pro billing modal"
            className="p-2 text-zinc-400 hover:text-white rounded-lg hover:bg-white/[0.06] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {featureBanner && !isPro ? (
          <div className="rounded-xl border border-[#FF2E4C]/30 bg-[#FF2E4C]/10 p-3.5">
            <p className="text-xs font-semibold text-white">{featureBanner.title}</p>
            <p className="text-xs text-zinc-300 mt-1 leading-relaxed">{featureBanner.description}</p>
          </div>
        ) : null}

        {!billingStatus?.googlePlayConfigured && (
          <div className="rounded-xl border border-[#FF2E4C]/30 bg-[#FF2E4C]/10 p-4 space-y-2">
            <p className="text-xs font-semibold text-white text-center">
              Pro version is under construction.
            </p>
            <p className="text-xs text-zinc-300 text-center leading-relaxed">
              You can use the Default version Free Forever! We really appreciate your interest for
              this.
            </p>
          </div>
        )}

        {/* Clear Free vs Pro boundary */}
        <div className="rounded-xl border border-white/[0.08] bg-[#0A0B0E] p-4 space-y-2.5">
          <p className="text-xs font-semibold text-white">What unlocks with YTM Pro</p>
          <ul className="space-y-2 text-xs text-zinc-300">
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-[#FF2E4C] shrink-0 mt-0.5" />
              <span>Save full listening play history &amp; recent search history per user session</span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-[#FF2E4C] shrink-0 mt-0.5" />
              <span>History-driven Discover relevance &amp; personalized daily recommendations</span>
            </li>
            <li className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-[#FF2E4C] shrink-0 mt-0.5" />
              <span>Create custom playlists &amp; save auto-read YouTube playlists or queues</span>
            </li>
          </ul>
          <p className="pt-2 border-t border-white/[0.06] text-[11px] text-zinc-400">
            Music streaming, search, single-link playback, Auto-Mix radio, and playing playlists stay
            100% free without interruption.
          </p>
        </div>

        {isPro && entitlement ? (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span className="text-sm font-semibold text-white">YTM Pro Active</span>
              </div>
              <span className="text-xs font-mono-tabular text-emerald-300">{entitlement.sku}</span>
            </div>
            <p className="text-xs text-zinc-300">
              Source:{' '}
              {entitlement.source === 'google_play'
                ? 'Verified Google Play Purchase'
                : 'Preview Sandbox Entitlement'}
              {entitlement.expiresAt
                ? ` · Renews / expires ${new Date(entitlement.expiresAt).toLocaleDateString()}`
                : ' · Lifetime unlock'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleRestore}
                disabled={processing}
                className="h-9 px-3.5 rounded-lg border border-white/[0.12] bg-white/[0.04] hover:bg-white/[0.09] text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Restore Purchases</span>
              </button>
              {entitlement.source === 'preview_sandbox' ? (
                <button
                  type="button"
                  onClick={handleCancelPreview}
                  className="h-9 px-3.5 rounded-lg border border-white/[0.1] text-xs font-medium text-zinc-300 hover:text-white cursor-pointer"
                >
                  Revert to Free (Test)
                </button>
              ) : null}
            </div>
          </div>
        ) : (
          <>
            {/* Plan Selector */}
            <div className="grid sm:grid-cols-3 gap-2.5">
              {plans.map((plan) => {
                const selected = plan.id === selectedPlanId;
                return (
                  <button
                    key={plan.id}
                    type="button"
                    onClick={() => setSelectedPlanId(plan.id)}
                    className={`text-left rounded-xl p-3.5 border transition-colors cursor-pointer ${
                      selected
                        ? 'border-[#FF2E4C] bg-[#FF2E4C]/10'
                        : 'border-white/[0.08] bg-[#0A0B0E] hover:border-white/[0.18]'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-semibold text-white">{plan.name}</span>
                    </div>
                    <p className="mt-2 text-base font-display font-bold text-white font-mono-tabular">
                      {plan.fallbackPriceText}
                    </p>
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      {plan.intervalLabel}
                      {plan.badge ? ` · ${plan.badge}` : ''}
                    </p>
                  </button>
                );
              })}
            </div>

            {/* Google Play Billing / Google Project Connection Status */}
            <div className="rounded-xl border border-white/[0.08] bg-[#0A0B0E] px-4 py-3 flex items-start gap-3">
              <Smartphone className="w-4 h-4 text-zinc-400 shrink-0 mt-0.5" />
              <div className="text-xs text-zinc-400 leading-relaxed space-y-1">
                <p className="text-zinc-200 font-medium">
                  {digitalGoodsAvailable
                    ? 'Google Play Digital Goods API connected'
                    : 'Google Play Billing (TWA) Integration Ready'}
                </p>
                <p>
                  {loadingInit
                    ? 'Checking Google Project billing status...'
                    : digitalGoodsAvailable
                      ? `Live Play Store checkout ready for SKU "${selectedPlan.sku}".`
                      : billingStatus?.googlePlayConfigured
                        ? `Server Android Publisher API configured (${billingStatus.packageName}). Open from Google Play Android TWA to run Play Store payments, or test with Preview unlock below.`
                        : 'Configure GOOGLE_PLAY_PACKAGE_NAME, SHA-256 assetlinks, and Service Account JSON in your Google Project environment to process live Google Play Store payments.'}
                </p>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-col sm:flex-row gap-2.5">
              {digitalGoodsAvailable ? (
                <button
                  type="button"
                  onClick={handleGooglePlayCheckout}
                  disabled={processing}
                  className="flex-1 h-10 px-5 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {processing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Crown className="w-4 h-4" />}
                  <span>Subscribe via Google Play · {selectedPlan.fallbackPriceText}</span>
                </button>
              ) : billingStatus?.previewBillingAvailable ? (
                <button
                  type="button"
                  onClick={handlePreviewActivate}
                  disabled={processing}
                  className="flex-1 h-10 px-5 rounded-lg bg-[#FF2E4C] hover:bg-[#e62642] disabled:opacity-50 text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  {processing ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Sparkles className="w-4 h-4" />
                  )}
                  <span>Activate Preview Pro · {selectedPlan.fallbackPriceText}</span>
                </button>
              ) : null}

              <button
                type="button"
                onClick={handleRestore}
                disabled={processing}
                className="h-10 px-4 rounded-lg border border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.08] text-xs font-medium text-zinc-200 inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Restore Purchases</span>
              </button>
            </div>
          </>
        )}

        {error ? (
          <p role="alert" className="text-xs text-red-400">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p role="status" className="text-xs text-emerald-400">
            {notice}
          </p>
        ) : null}
      </div>
    </div>
  );
}
