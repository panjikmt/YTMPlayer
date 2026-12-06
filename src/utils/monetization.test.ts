import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canSavePlaylist,
  canUsePersonalizedDiscover,
  findPlanById,
  findPlanBySku,
  hasProEntitlement,
  PRO_PLANS,
  shouldRecordHistory,
} from './monetization';
import {
  buildDigitalAssetLinks,
  createEntitlementObject,
  verifyEntitlementToken,
} from '../server/googlePlayBilling';

test('PRO_PLANS defines monthly, yearly, and lifetime Google Play SKUs', () => {
  assert.equal(PRO_PLANS.length, 3);
  assert.equal(findPlanBySku('ytm_pro_monthly')?.id, 'monthly');
  assert.equal(findPlanBySku('ytm_pro_yearly')?.billingType, 'subs');
  assert.equal(findPlanBySku('ytm_pro_lifetime')?.billingType, 'inapp');
  assert.equal(findPlanById('yearly').sku, 'ytm_pro_yearly');
});

test('hasProEntitlement validates active flag, signed token presence, and expiration', () => {
  const now = 1_700_000_000_000;
  assert.equal(hasProEntitlement(null, now), false);
  assert.equal(
    hasProEntitlement(
      {
        active: true,
        planId: 'monthly',
        sku: 'ytm_pro_monthly',
        source: 'google_play',
        token: '',
        activatedAt: now - 1000,
        expiresAt: now + 100000,
      },
      now
    ),
    false
  );
  assert.equal(
    hasProEntitlement(
      {
        active: true,
        planId: 'monthly',
        sku: 'ytm_pro_monthly',
        source: 'google_play',
        token: 'sig.token',
        activatedAt: now - 50000,
        expiresAt: now - 1,
      },
      now
    ),
    false
  );
  assert.equal(
    hasProEntitlement(
      {
        active: true,
        planId: 'lifetime',
        sku: 'ytm_pro_lifetime',
        source: 'google_play',
        token: 'sig.token',
        activatedAt: now - 50000,
        expiresAt: null,
      },
      now
    ),
    true
  );
});

test('monetization feature gates lock history, personalized Discover, and playlist saving on free tier', () => {
  assert.equal(shouldRecordHistory(false), false);
  assert.equal(canSavePlaylist(false), false);
  assert.equal(canUsePersonalizedDiscover(false), false);

  assert.equal(shouldRecordHistory(true), true);
  assert.equal(canSavePlaylist(true), true);
  assert.equal(canUsePersonalizedDiscover(true), true);
});

test('server entitlement tokens verify authentic claims and reject tampered or expired tokens', () => {
  const ent = createEntitlementObject({
    userId: 'user_abc',
    planId: 'yearly',
    sku: 'ytm_pro_yearly',
    source: 'preview_sandbox',
    expiresAt: Date.now() + 60_000,
  });

  const valid = verifyEntitlementToken(ent.token);
  assert.ok(valid);
  assert.equal(valid.userId, 'user_abc');
  assert.equal(valid.sku, 'ytm_pro_yearly');

  const tampered = `${ent.token.slice(0, -3)}xxx`;
  assert.equal(verifyEntitlementToken(tampered), null);

  const expired = createEntitlementObject({
    userId: 'user_abc',
    planId: 'monthly',
    sku: 'ytm_pro_monthly',
    source: 'google_play',
    expiresAt: Date.now() - 1000,
  });
  assert.equal(verifyEntitlementToken(expired.token), null);
  assert.deepEqual(buildDigitalAssetLinks(), []);
});
