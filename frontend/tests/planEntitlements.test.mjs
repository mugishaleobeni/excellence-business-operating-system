import test from 'node:test'
import assert from 'node:assert/strict'

import {
  PLAN_ENTITLEMENTS,
  normalizePlanKey,
  getEffectivePlanForUser,
  getPlanLimitsForUser,
  getMaxArchitecturesForUser,
  getEnabledArchitecturesForUser,
  canUseFeature,
  computeEffectivePlanPrice,
  buildDisplayPlansFromLimits
} from '../src/utils/planEntitlements.js'

test('normalizePlanKey & getEffectivePlanForUser resolve all tiers and Super Admin bypass', () => {
  assert.equal(normalizePlanKey('Forever Free'), 'free')
  assert.equal(normalizePlanKey('Bronze Growth'), 'bronze')
  assert.equal(normalizePlanKey('Silver Enterprise'), 'silver')
  assert.equal(normalizePlanKey('GOLD Corporate'), 'gold')
  assert.equal(normalizePlanKey('Platinum Partner'), 'platinum')
  assert.equal(normalizePlanKey(''), 'free')
  assert.equal(normalizePlanKey(null), 'free')

  assert.equal(getEffectivePlanForUser(null), 'free')
  assert.equal(getEffectivePlanForUser({ email: 'a@b.rw', plan: 'Silver' }), 'silver')
  assert.equal(getEffectivePlanForUser({ email: 'a@b.rw', planTier: 'Bronze' }), 'bronze')
  assert.equal(getEffectivePlanForUser({ email: 'a@b.rw', plan: 'Free', effectivePlan: 'Gold' }), 'gold')
  assert.equal(getEffectivePlanForUser({ email: 'a@b.rw', plan: 'Free', isSuperAdmin: true }), 'gold')
  assert.equal(getEffectivePlanForUser({ email: 'mugishaleobeni0@gmail.com', plan: 'Free' }), 'gold')
})

test('getPlanLimitsForUser & canUseFeature enforce tier gates and live planLimits overrides', () => {
  const freeUser = { email: 'free@shop.rw', plan: 'Free' }
  const bronzeUser = { email: 'bronze@shop.rw', plan: 'Bronze' }
  const silverUser = { email: 'silver@shop.rw', plan: 'Silver' }
  const customOverrideUser = {
    email: 'vip@shop.rw',
    plan: 'Free',
    planLimits: { ...PLAN_ENTITLEMENTS.free, allowWhatsappAutomation: true }
  }

  assert.equal(canUseFeature(freeUser, 'allowWhatsappAutomation'), false)
  assert.equal(canUseFeature(freeUser, 'allowRraTaxPack'), false)
  assert.equal(canUseFeature(freeUser, 'allowHybrid'), false)

  assert.equal(canUseFeature(bronzeUser, 'allowWhatsappAutomation'), true)
  assert.equal(canUseFeature(bronzeUser, 'allowRraTaxPack'), true)
  assert.equal(canUseFeature(bronzeUser, 'allowHybrid'), false)
  assert.equal(canUseFeature(bronzeUser, 'allowMultiBranchTransfer'), false)

  assert.equal(canUseFeature(silverUser, 'allowHybrid'), true)
  assert.equal(canUseFeature(silverUser, 'allowMultiBranchTransfer'), true)
  assert.equal(canUseFeature(silverUser, 'allowGoogleDrive'), true)

  assert.equal(getPlanLimitsForUser(customOverrideUser).allowWhatsappAutomation, true)
  assert.equal(canUseFeature(customOverrideUser, 'allowWhatsappAutomation'), true)
})

test('computeEffectivePlanPrice applies intro promo for months 1..N, custom promo price, and month N+1 reset', () => {
  const bronzePromo = {
    priceRWF: 10000,
    introPromoEnabled: true,
    introPromoMonths: 3,
    introPromoDiscountPercent: 50
  }

  // Month 1 (0 completed) -> 50% OFF = 5,000 RWF
  const m1 = computeEffectivePlanPrice(bronzePromo, 0)
  assert.equal(m1.basePriceRWF, 10000)
  assert.equal(m1.effectivePriceRWF, 5000)
  assert.equal(m1.promoApplied, true)
  assert.equal(m1.promoMonthNumber, 1)
  assert.equal(m1.promoMonthsRemaining, 3)
  assert.equal(m1.promoSavingsRWF, 5000)

  // Month 3 (2 completed) -> still 50% OFF, 1 month remaining
  const m3 = computeEffectivePlanPrice(bronzePromo, 2)
  assert.equal(m3.effectivePriceRWF, 5000)
  assert.equal(m3.promoApplied, true)
  assert.equal(m3.promoMonthNumber, 3)
  assert.equal(m3.promoMonthsRemaining, 1)

  // Month 4 (3 completed) -> automatically returns to full 10,000 RWF
  const m4 = computeEffectivePlanPrice(bronzePromo, 3)
  assert.equal(m4.effectivePriceRWF, 10000)
  assert.equal(m4.promoApplied, false)
  assert.equal(m4.promoMonthNumber, 0)
  assert.equal(m4.promoMonthsRemaining, 0)
  assert.equal(m4.promoSavingsRWF, 0)

  // Explicit custom promo price overrides percentage
  const customPromo = {
    priceRWF: 20000,
    introPromoEnabled: true,
    introPromoMonths: 2,
    introPromoDiscountPercent: 50,
    introPromoPriceRWF: 12000
  }
  const mc = computeEffectivePlanPrice(customPromo, 0)
  assert.equal(mc.effectivePriceRWF, 12000)
  assert.equal(mc.promoDiscountPercent, 40)
  assert.equal(mc.promoSavingsRWF, 8000)

  // Free plan or disabled promo never applies discount
  const freeRes = computeEffectivePlanPrice({ priceRWF: 0, introPromoEnabled: true, introPromoMonths: 3, introPromoDiscountPercent: 50 }, 0)
  assert.equal(freeRes.effectivePriceRWF, 0)
  assert.equal(freeRes.promoApplied, false)
})

test('buildDisplayPlansFromLimits formats 4 live pricing cards with accurate limits and promo discounts', () => {
  const liveLimits = {
    free: { ...PLAN_ENTITLEMENTS.free },
    bronze: { ...PLAN_ENTITLEMENTS.bronze, priceRWF: 10000, introPromoEnabled: true, introPromoMonths: 3, introPromoDiscountPercent: 50 },
    silver: { ...PLAN_ENTITLEMENTS.silver, priceRWF: 20000, introPromoEnabled: true, introPromoMonths: 3, introPromoDiscountPercent: 50 },
    gold: { ...PLAN_ENTITLEMENTS.gold, priceRWF: 35000, introPromoEnabled: false, introPromoMonths: 0, introPromoDiscountPercent: 0 }
  }

  const plans = buildDisplayPlansFromLimits(liveLimits, [], 0)
  assert.equal(plans.length, 4)
  assert.deepEqual(plans.map((p) => p.id), ['free', 'bronze', 'silver', 'gold'])

  const [freePlan, bronzePlan, silverPlan, goldPlan] = plans
  assert.equal(freePlan.billingPeriod, 'Forever')
  assert.equal(freePlan.limits.users, '1 Owner')
  assert.equal(freePlan.limits.products, '100')

  assert.equal(bronzePlan.basePriceRWF, 10000)
  assert.equal(bronzePlan.priceRWF, 5000)
  assert.equal(bronzePlan.promoApplied, true)
  assert.equal(bronzePlan.limits.users, '1 + 2')

  assert.equal(silverPlan.recommended, true)
  assert.equal(silverPlan.priceRWF, 10000)
  assert.equal(silverPlan.limits.branches, '5')
  assert.equal(silverPlan.limits.products, 'Unlimited')

  assert.equal(goldPlan.priceRWF, 35000)
  assert.equal(goldPlan.promoApplied, false)
  assert.equal(goldPlan.limits.branches, 'Unlimited')
  assert.equal(goldPlan.limits.users, 'Unlimited')
})

test('getMaxArchitecturesForUser & getEnabledArchitecturesForUser enforce multi-architecture tier limits', () => {
  assert.equal(getMaxArchitecturesForUser({ plan: 'Free' }), 1)
  assert.equal(getMaxArchitecturesForUser({ plan: 'Bronze' }), 1)
  assert.equal(getMaxArchitecturesForUser({ plan: 'Silver' }), 3)
  assert.equal(getMaxArchitecturesForUser({ plan: 'Gold' }), 6)
  assert.equal(getMaxArchitecturesForUser({ plan: 'Platinum' }), 6)
  assert.equal(getMaxArchitecturesForUser({ plan: 'Free', isSuperAdmin: true }), 6)

  assert.deepEqual(
    getEnabledArchitecturesForUser({ architectureId: 'buy-and-sell' }),
    ['buy-and-sell']
  )
  assert.deepEqual(
    getEnabledArchitecturesForUser({
      architectureId: 'buy-and-sell',
      enabledArchitectures: ['services', 'buy-and-sell', 'services']
    }),
    ['services', 'buy-and-sell']
  )
})
