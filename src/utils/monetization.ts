import type { BillingEntitlement, ProPlan, ProPlanId } from '../shared/types';

export const GOOGLE_PLAY_BILLING_METHOD = 'https://play.google.com/billing';

export const PRO_PLANS: ProPlan[] = [
  {
    id: 'monthly',
    sku: 'ytm_pro_monthly',
    name: 'YTM Pro Monthly',
    billingType: 'subs',
    intervalLabel: 'per month',
    fallbackPriceText: 'Rp 29.000',
    currencyCode: 'IDR',
    amountValue: '29000',
  },
  {
    id: 'yearly',
    sku: 'ytm_pro_yearly',
    name: 'YTM Pro Yearly',
    billingType: 'subs',
    intervalLabel: 'per year',
    fallbackPriceText: 'Rp 249.000',
    currencyCode: 'IDR',
    amountValue: '249000',
    badge: 'Save 28%',
  },
  {
    id: 'lifetime',
    sku: 'ytm_pro_lifetime',
    name: 'YTM Pro Lifetime',
    billingType: 'inapp',
    intervalLabel: 'one-time',
    fallbackPriceText: 'Rp 499.000',
    currencyCode: 'IDR',
    amountValue: '499000',
  },
];

export type MonetizedFeature = 'history' | 'discover_personalization' | 'save_playlist';

export const MONETIZED_FEATURE_COPY: Record<
  MonetizedFeature,
  { title: string; description: string }
> = {
  history: {
    title: 'Save Play & Search History',
    description:
      'Keep your full listening timeline and recent searches synced per user session with YTM Pro.',
  },
  discover_personalization: {
    title: 'Personalized Discover Mixes',
    description:
      'Unlock Discover recommendations powered directly by your play history and search taste.',
  },
  save_playlist: {
    title: 'Save & Manage Playlists',
    description:
      'Create custom playlists and save auto-read YouTube playlists or queues to your Library anytime.',
  },
};

export function findPlanById(planId: ProPlanId): ProPlan {
  return PRO_PLANS.find((p) => p.id === planId) || PRO_PLANS[0];
}

export function findPlanBySku(sku: string): ProPlan | undefined {
  return PRO_PLANS.find((p) => p.sku === sku);
}

export function hasProEntitlement(
  entitlement: BillingEntitlement | null | undefined,
  now = Date.now()
): boolean {
  if (!entitlement || !entitlement.active || !entitlement.token) return false;
  if (entitlement.expiresAt !== null && entitlement.expiresAt <= now) {
    return false;
  }
  return true;
}

export function shouldRecordHistory(isPro: boolean): boolean {
  return Boolean(isPro);
}

export function canSavePlaylist(isPro: boolean): boolean {
  return Boolean(isPro);
}

export function canUsePersonalizedDiscover(isPro: boolean): boolean {
  return Boolean(isPro);
}
