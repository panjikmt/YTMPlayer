import crypto from 'node:crypto';
import type {
  BillingEntitlement,
  BillingStatusResponse,
  ProPlanId,
} from '../shared/types';
import {
  findPlanById,
  findPlanBySku,
  GOOGLE_PLAY_BILLING_METHOD,
  PRO_PLANS,
} from '../utils/monetization';

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
}

const RUNTIME_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  const configured = process.env.BILLING_SIGNING_SECRET?.trim();
  return configured && configured.length >= 16 ? configured : RUNTIME_FALLBACK_SECRET;
}

function getPackageName(): string | null {
  const pkg = process.env.GOOGLE_PLAY_PACKAGE_NAME?.trim();
  return pkg || null;
}

function getSha256Fingerprints(): string[] {
  const raw = process.env.GOOGLE_PLAY_SHA256_CERT_FINGERPRINTS?.trim();
  if (!raw) return [];
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function parseServiceAccount(): ServiceAccountCreds | null {
  const raw = process.env.GOOGLE_PLAY_SERVICE_ACCOUNT_JSON?.trim();
  if (!raw) return null;
  try {
    const decoded = raw.startsWith('{')
      ? raw
      : Buffer.from(raw, 'base64').toString('utf8');
    const parsed = JSON.parse(decoded) as Partial<ServiceAccountCreds>;
    if (parsed.client_email && parsed.private_key) {
      return {
        client_email: parsed.client_email,
        private_key: parsed.private_key.replace(/\\n/g, '\n'),
      };
    }
  } catch {
    // invalid service account json
  }
  return null;
}

export function isGooglePlayConfigured(): boolean {
  return Boolean(getPackageName() && parseServiceAccount());
}

export function getBillingStatus(): BillingStatusResponse {
  const googlePlayConfigured = isGooglePlayConfigured();
  const packageName = getPackageName();
  const fingerprints = getSha256Fingerprints();
  const previewExplicit = process.env.ALLOW_BILLING_PREVIEW?.trim().toLowerCase();
  const previewBillingAvailable =
    previewExplicit === 'false' ? false : !googlePlayConfigured || previewExplicit === 'true';

  return {
    googlePlayConfigured,
    packageName,
    hasAssetLinks: Boolean(packageName && fingerprints.length > 0),
    previewBillingAvailable,
    billingMethod: GOOGLE_PLAY_BILLING_METHOD,
    plans: PRO_PLANS,
  };
}

export function buildDigitalAssetLinks(): Array<{
  relation: string[];
  target: {
    namespace: string;
    package_name: string;
    sha256_cert_fingerprints: string[];
  };
}> {
  const packageName = getPackageName();
  const fingerprints = getSha256Fingerprints();
  if (!packageName || fingerprints.length === 0) {
    return [];
  }
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: packageName,
        sha256_cert_fingerprints: fingerprints,
      },
    },
  ];
}

interface TokenClaims {
  userId: string;
  planId: ProPlanId;
  sku: string;
  source: 'google_play' | 'preview_sandbox';
  activatedAt: number;
  expiresAt: number | null;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
}

function base64UrlDecode(input: string): string {
  const padded = input.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((input.length + 3) % 4);
  return Buffer.from(padded, 'base64').toString('utf8');
}

export function signEntitlementToken(claims: TokenClaims): string {
  const payload = base64UrlEncode(JSON.stringify(claims));
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');
  return `${payload}.${sig}`;
}

export function verifyEntitlementToken(token: string | undefined | null): TokenClaims | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payload)
    .digest('base64')
    .replace(/=/g, '')
    .replace(/\+/g, '-')
    .replace(/\//g, '_');

  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const claims = JSON.parse(base64UrlDecode(payload)) as TokenClaims;
    if (!claims.userId || !claims.sku || !claims.planId) return null;
    if (claims.expiresAt !== null && claims.expiresAt <= Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}

export function createEntitlementObject(params: {
  userId: string;
  planId: ProPlanId;
  sku: string;
  source: 'google_play' | 'preview_sandbox';
  purchaseToken?: string;
  expiresAt: number | null;
}): BillingEntitlement {
  const activatedAt = Date.now();
  const token = signEntitlementToken({
    userId: params.userId,
    planId: params.planId,
    sku: params.sku,
    source: params.source,
    activatedAt,
    expiresAt: params.expiresAt,
  });

  return {
    active: true,
    planId: params.planId,
    sku: params.sku,
    source: params.source,
    purchaseToken: params.purchaseToken,
    token,
    activatedAt,
    expiresAt: params.expiresAt,
  };
}

let cachedAccessToken: { token: string; expiresAt: number } | null = null;

async function getGooglePlayAccessToken(creds: ServiceAccountCreds): Promise<string> {
  if (cachedAccessToken && cachedAccessToken.expiresAt > Date.now() + 60_000) {
    return cachedAccessToken.token;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: creds.client_email,
      scope: 'https://www.googleapis.com/auth/androidpublisher',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const signInput = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signInput);
  const signature = base64UrlEncode(signer.sign(creds.private_key));
  const assertion = `${signInput}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    const errText = await tokenRes.text().catch(() => '');
    throw new Error(`Google OAuth2 token exchange failed (${tokenRes.status}): ${errText}`);
  }

  const data = (await tokenRes.json()) as { access_token: string; expires_in?: number };
  cachedAccessToken = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3500) * 1000,
  };
  return data.access_token;
}

export async function verifyGooglePlayPurchase(params: {
  userId: string;
  sku: string;
  purchaseToken: string;
}): Promise<BillingEntitlement> {
  const plan = findPlanBySku(params.sku);
  if (!plan) {
    throw new Error(`Unknown Google Play SKU: ${params.sku}`);
  }
  const packageName = getPackageName();
  const creds = parseServiceAccount();
  if (!packageName || !creds) {
    throw new Error(
      'Google Play Developer API is not configured on the server. Set GOOGLE_PLAY_PACKAGE_NAME and GOOGLE_PLAY_SERVICE_ACCOUNT_JSON.'
    );
  }

  const accessToken = await getGooglePlayAccessToken(creds);
  const encodedPkg = encodeURIComponent(packageName);
  const encodedSku = encodeURIComponent(plan.sku);
  const encodedToken = encodeURIComponent(params.purchaseToken);

  if (plan.billingType === 'subs') {
    const url = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodedPkg}/purchases/subscriptionsv2/tokens/${encodedToken}`;
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) {
      const msg = await res.text().catch(() => '');
      throw new Error(`Google Play subscription verification failed (${res.status}): ${msg}`);
    }
    const subData = (await res.json()) as {
      subscriptionState?: string;
      acknowledgementState?: string;
      lineItems?: Array<{ expiryTime?: string; productId?: string }>;
    };

    const allowedStates = new Set([
      'SUBSCRIPTION_STATE_ACTIVE',
      'SUBSCRIPTION_STATE_IN_GRACE_PERIOD',
    ]);
    if (!subData.subscriptionState || !allowedStates.has(subData.subscriptionState)) {
      throw new Error(`Subscription is not active (${subData.subscriptionState || 'unknown'})`);
    }

    // Acknowledge subscription if Google Play has not acknowledged it yet
    if (subData.acknowledgementState === 'ACKNOWLEDGEMENT_STATE_PENDING') {
      const ackUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodedPkg}/purchases/subscriptions/${encodedSku}/tokens/${encodedToken}:acknowledge`;
      await fetch(ackUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({}),
      }).catch(() => {});
    }

    const expiryIso = subData.lineItems?.[0]?.expiryTime;
    const expiresAt = expiryIso ? Date.parse(expiryIso) : Date.now() + 31 * 86_400_000;

    return createEntitlementObject({
      userId: params.userId,
      planId: plan.id,
      sku: plan.sku,
      source: 'google_play',
      purchaseToken: params.purchaseToken,
      expiresAt: Number.isFinite(expiresAt) ? expiresAt : Date.now() + 31 * 86_400_000,
    });
  }

  // One-time in-app product (lifetime)
  const prodUrl = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${encodedPkg}/purchases/products/${encodedSku}/tokens/${encodedToken}`;
  const prodRes = await fetch(prodUrl, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!prodRes.ok) {
    const msg = await prodRes.text().catch(() => '');
    throw new Error(`Google Play product verification failed (${prodRes.status}): ${msg}`);
  }
  const prodData = (await prodRes.json()) as {
    purchaseState?: number; // 0 = Purchased, 1 = Canceled, 2 = Pending
    acknowledgementState?: number; // 0 = Yet to be acknowledged
  };
  if (prodData.purchaseState !== 0) {
    throw new Error('Google Play purchase is pending or canceled');
  }
  if (prodData.acknowledgementState === 0) {
    const ackUrl = `${prodUrl}:acknowledge`;
    await fetch(ackUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({}),
    }).catch(() => {});
  }

  return createEntitlementObject({
    userId: params.userId,
    planId: plan.id,
    sku: plan.sku,
    source: 'google_play',
    purchaseToken: params.purchaseToken,
    expiresAt: null,
  });
}

export function createPreviewEntitlement(userId: string, planId: ProPlanId): BillingEntitlement {
  const status = getBillingStatus();
  if (!status.previewBillingAvailable) {
    throw new Error('Preview billing is disabled in this environment');
  }
  const plan = findPlanById(planId);
  const durationMs =
    plan.id === 'monthly'
      ? 30 * 86_400_000
      : plan.id === 'yearly'
        ? 365 * 86_400_000
        : null;

  return createEntitlementObject({
    userId,
    planId: plan.id,
    sku: plan.sku,
    source: 'preview_sandbox',
    expiresAt: durationMs === null ? null : Date.now() + durationMs,
  });
}
