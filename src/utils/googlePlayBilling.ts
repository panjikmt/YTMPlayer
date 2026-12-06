import type { BillingEntitlement, BillingStatusResponse, ProPlan, ProPlanId } from '../shared/types';
import { GOOGLE_PLAY_BILLING_METHOD, PRO_PLANS } from './monetization';

interface DigitalGoodsItemDetails {
  itemId: string;
  title?: string;
  price?: {
    currency: string;
    value: string;
  };
  description?: string;
}

interface DigitalGoodsPurchaseDetails {
  itemId: string;
  purchaseToken: string;
}

interface DigitalGoodsService {
  getDetails: (itemIds: string[]) => Promise<DigitalGoodsItemDetails[]>;
  listPurchases?: () => Promise<DigitalGoodsPurchaseDetails[]>;
}

declare global {
  interface Window {
    getDigitalGoodsService?: (serviceProvider: string) => Promise<DigitalGoodsService>;
  }
}

export async function getGooglePlayService(): Promise<DigitalGoodsService | null> {
  if (typeof window === 'undefined' || typeof window.getDigitalGoodsService !== 'function') {
    return null;
  }
  try {
    return await window.getDigitalGoodsService(GOOGLE_PLAY_BILLING_METHOD);
  } catch {
    return null;
  }
}

export async function fetchLocalizedPlayPlans(basePlans: ProPlan[] = PRO_PLANS): Promise<{
  plans: ProPlan[];
  digitalGoodsAvailable: boolean;
}> {
  const service = await getGooglePlayService();
  if (!service) {
    return { plans: basePlans, digitalGoodsAvailable: false };
  }

  try {
    const details = await service.getDetails(basePlans.map((p) => p.sku));
    const map = new Map(details.map((d) => [d.itemId, d]));
    const localized = basePlans.map((plan) => {
      const match = map.get(plan.sku);
      if (!match?.price) return plan;
      let formatted = `${match.price.currency} ${match.price.value}`;
      try {
        formatted = new Intl.NumberFormat(undefined, {
          style: 'currency',
          currency: match.price.currency,
        }).format(Number(match.price.value));
      } catch {
        // use raw currency + value
      }
      return {
        ...plan,
        fallbackPriceText: formatted,
        currencyCode: match.price.currency,
        amountValue: match.price.value,
      };
    });
    return { plans: localized, digitalGoodsAvailable: true };
  } catch {
    return { plans: basePlans, digitalGoodsAvailable: true };
  }
}

export async function fetchBillingStatus(): Promise<BillingStatusResponse> {
  const res = await fetch('/api/billing/status');
  if (!res.ok) {
    throw new Error('Failed to load billing configuration');
  }
  return (await res.json()) as BillingStatusResponse;
}

export async function purchaseViaGooglePlay(
  userId: string,
  plan: ProPlan
): Promise<BillingEntitlement> {
  const methodData = [
    {
      supportedMethods: GOOGLE_PLAY_BILLING_METHOD,
      data: { sku: plan.sku },
    },
  ];
  const details = {
    total: {
      label: plan.name,
      amount: {
        currency: plan.currencyCode,
        value: plan.amountValue,
      },
    },
  };

  if (typeof window === 'undefined' || typeof window.PaymentRequest !== 'function') {
    throw new Error('Payment Request API is not available in this browser');
  }

  const request = new PaymentRequest(methodData, details);
  const canPay = await request.canMakePayment().catch(() => false);
  if (!canPay) {
    throw new Error(
      'Google Play Billing is only active inside an Android Trusted Web Activity installed from Google Play.'
    );
  }

  const response = await request.show();
  const payload = response.details as { purchaseToken?: string } | undefined;
  const purchaseToken = payload?.purchaseToken;

  if (!purchaseToken) {
    await response.complete('fail');
    throw new Error('Google Play did not return a purchaseToken');
  }

  const verifyRes = await fetch('/api/billing/verify-play-purchase', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, sku: plan.sku, purchaseToken }),
  });
  const data = (await verifyRes.json()) as { entitlement?: BillingEntitlement; error?: string };

  if (!verifyRes.ok || !data.entitlement) {
    await response.complete('fail');
    throw new Error(data.error || 'Server verification of Google Play purchase failed');
  }

  await response.complete('success');
  return data.entitlement;
}

export async function restoreGooglePlayPurchases(
  userId: string
): Promise<BillingEntitlement | null> {
  const service = await getGooglePlayService();
  if (!service?.listPurchases) {
    return null;
  }
  const purchases = await service.listPurchases();
  for (const purchase of purchases) {
    if (!purchase.purchaseToken || !purchase.itemId) continue;
    const res = await fetch('/api/billing/verify-play-purchase', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId,
        sku: purchase.itemId,
        purchaseToken: purchase.purchaseToken,
      }),
    });
    if (res.ok) {
      const data = (await res.json()) as { entitlement?: BillingEntitlement };
      if (data.entitlement) return data.entitlement;
    }
  }
  return null;
}

export async function activatePreviewEntitlement(
  userId: string,
  planId: ProPlanId
): Promise<BillingEntitlement> {
  const res = await fetch('/api/billing/preview-activate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ userId, planId }),
  });
  const data = (await res.json()) as { entitlement?: BillingEntitlement; error?: string };
  if (!res.ok || !data.entitlement) {
    throw new Error(data.error || 'Could not activate preview subscription');
  }
  return data.entitlement;
}
