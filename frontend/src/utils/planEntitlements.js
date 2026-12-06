export const PLAN_ENTITLEMENTS = {
  free: {
    id: 'Free',
    name: 'Forever Free',
    priceRWF: 0,
    maxArchitectures: 1,
    maxBranches: 1,
    maxStaff: 0,
    maxProducts: 100,
    maxMonthlySales: 150,
    allowHybrid: false,
    allowWhatsappAutomation: false,
    allowGoogleDrive: false,
    allowGmailReports: false,
    allowMultiBranchTransfer: false,
    allowBranchFreeze: false,
    allowPublicDocLinks: false,
    allowAdvancedReports: false,
    allowRraTaxPack: false
  },
  bronze: {
    id: 'Bronze',
    name: 'Bronze Growth',
    priceRWF: 10000,
    maxArchitectures: 1,
    maxBranches: 1,
    maxStaff: 2,
    maxProducts: 1000,
    maxMonthlySales: null,
    allowHybrid: false,
    allowWhatsappAutomation: true,
    allowGoogleDrive: false,
    allowGmailReports: true,
    allowMultiBranchTransfer: false,
    allowBranchFreeze: false,
    allowPublicDocLinks: true,
    allowAdvancedReports: true,
    allowRraTaxPack: true
  },
  silver: {
    id: 'Silver',
    name: 'Silver Enterprise',
    priceRWF: 20000,
    maxArchitectures: 3,
    maxBranches: 5,
    maxStaff: 10,
    maxProducts: null,
    maxMonthlySales: null,
    allowHybrid: true,
    allowWhatsappAutomation: true,
    allowGoogleDrive: true,
    allowGmailReports: true,
    allowMultiBranchTransfer: true,
    allowBranchFreeze: true,
    allowPublicDocLinks: true,
    allowAdvancedReports: true,
    allowRraTaxPack: true
  },
  gold: {
    id: 'Gold',
    name: 'Gold Corporate',
    priceRWF: 35000,
    maxArchitectures: 6,
    maxBranches: null,
    maxStaff: null,
    maxProducts: null,
    maxMonthlySales: null,
    allowHybrid: true,
    allowWhatsappAutomation: true,
    allowGoogleDrive: true,
    allowGmailReports: true,
    allowMultiBranchTransfer: true,
    allowBranchFreeze: true,
    allowPublicDocLinks: true,
    allowAdvancedReports: true,
    allowRraTaxPack: true
  },
  platinum: {
    id: 'Platinum',
    name: 'Platinum Partner',
    priceRWF: 0,
    maxArchitectures: 6,
    maxBranches: null,
    maxStaff: null,
    maxProducts: null,
    maxMonthlySales: null,
    allowHybrid: true,
    allowWhatsappAutomation: true,
    allowGoogleDrive: true,
    allowGmailReports: true,
    allowMultiBranchTransfer: true,
    allowBranchFreeze: true,
    allowPublicDocLinks: true,
    allowAdvancedReports: true,
    allowRraTaxPack: true
  }
}

export function normalizePlanKey(raw) {
  const s = String(raw || 'free').trim().toLowerCase()
  for (const k of ['platinum', 'gold', 'silver', 'bronze', 'free']) {
    if (s.includes(k)) return k
  }
  return 'free'
}

export function getEffectivePlanForUser(user) {
  if (!user) return 'free'
  if (user.isSuperAdmin || String(user.email || '').toLowerCase() === 'mugishaleobeni0@gmail.com') {
    return 'gold'
  }
  return normalizePlanKey(user.effectivePlan || user.plan || user.planTier || 'free')
}

export function getPlanLimitsForUser(user) {
  const fallback = PLAN_ENTITLEMENTS[getEffectivePlanForUser(user)] || PLAN_ENTITLEMENTS.free
  if (user?.planLimits && typeof user.planLimits === 'object') {
    return { ...fallback, ...user.planLimits }
  }
  return fallback
}

export function getMaxArchitecturesForUser(user) {
  if (!user) return 1
  if (user.isSuperAdmin || String(user.email || '').toLowerCase() === 'mugishaleobeni0@gmail.com') {
    return 6
  }
  const limits = getPlanLimitsForUser(user)
  const raw = Number(limits?.maxArchitectures)
  if (Number.isFinite(raw) && raw >= 1) return Math.min(6, Math.floor(raw))
  const planKey = getEffectivePlanForUser(user)
  return PLAN_ENTITLEMENTS[planKey]?.maxArchitectures || 1
}

export function getEnabledArchitecturesForUser(user) {
  const primary = String(user?.architectureId || 'buy-and-sell').trim()
  const result = []
  const raw = Array.isArray(user?.enabledArchitectures) ? user.enabledArchitectures : []
  for (const a of raw) {
    const s = String(a || '').trim()
    if (s && !result.includes(s)) result.push(s)
  }
  if (primary && !result.includes(primary)) {
    result.unshift(primary)
  }
  return result.length > 0 ? result : ['buy-and-sell']
}

export function canUseFeature(user, featureKey) {
  const limits = getPlanLimitsForUser(user)
  return Boolean(limits?.[featureKey])
}

export function computeEffectivePlanPrice(cfg = {}, paidMonthsCompleted = 0) {
  const basePrice = Math.max(0, Number(cfg?.priceRWF || 0))
  const promoEnabled = Boolean(cfg?.introPromoEnabled)
  const promoMonths = Math.max(0, Math.floor(Number(cfg?.introPromoMonths || 0)))
  const discountPct = Math.min(95, Math.max(0, Number(cfg?.introPromoDiscountPercent || 0)))
  const rawCustom = cfg?.introPromoPriceRWF
  const hasCustom =
    rawCustom !== null &&
    rawCustom !== undefined &&
    String(rawCustom).trim() !== '' &&
    !Number.isNaN(Number(rawCustom)) &&
    Number(rawCustom) >= 0 &&
    Number(rawCustom) < basePrice

  const completed = Math.max(0, Math.floor(Number(paidMonthsCompleted || 0)))
  const monthsRemaining = promoEnabled ? Math.max(0, promoMonths - completed) : 0
  const eligible = basePrice > 0 && promoEnabled && promoMonths > 0 && completed < promoMonths

  let effectivePrice = Math.round(basePrice)
  let effectivePct = 0
  let promoApplied = false

  if (eligible) {
    if (hasCustom) {
      effectivePrice = Math.round(Number(rawCustom))
      effectivePct = basePrice > 0 ? Math.round(((basePrice - effectivePrice) / basePrice) * 1000) / 10 : 0
    } else if (discountPct > 0) {
      effectivePrice = Math.round(basePrice * (1 - discountPct / 100))
      effectivePct = discountPct
    }
    promoApplied = effectivePrice < basePrice
  }

  return {
    basePriceRWF: Math.round(basePrice),
    effectivePriceRWF: effectivePrice,
    promoApplied,
    promoEnabled: promoEnabled && promoMonths > 0 && (hasCustom || discountPct > 0),
    promoMonths,
    promoMonthNumber: promoApplied ? completed + 1 : 0,
    promoMonthsRemaining: promoApplied ? monthsRemaining : 0,
    promoDiscountPercent: promoApplied ? effectivePct : discountPct,
    promoSavingsRWF: Math.max(0, Math.round(basePrice) - effectivePrice)
  }
}

/**
 * Convert live MongoDB plan_limits (edited by Super Admin) into rich display plan objects
 * consumed by both the Landing Page PricingSection and Dashboard SubscriptionBillingView.
 */
export function buildDisplayPlansFromLimits(liveLimitsMap, fallbackPlans = [], paidMonthsCompleted = 0) {
  const source = liveLimitsMap && typeof liveLimitsMap === 'object' ? liveLimitsMap : PLAN_ENTITLEMENTS
  const tiers = [
    { key: 'free', id: 'free', tier: 'Free', badge: 'Starter', billingPeriod: 'Forever', recommended: false },
    { key: 'bronze', id: 'bronze', tier: 'Bronze', badge: 'Popular', billingPeriod: 'month', recommended: false },
    { key: 'silver', id: 'silver', tier: 'Silver', badge: 'Most Popular', billingPeriod: 'month', recommended: true },
    { key: 'gold', id: 'gold', tier: 'Gold', badge: 'Full Power', billingPeriod: 'month', recommended: false }
  ]

  return tiers.map((meta) => {
    const cfg = source[meta.key] || PLAN_ENTITLEMENTS[meta.key]
    const fb =
      (fallbackPlans || []).find(
        (p) =>
          String(p.id || '').toLowerCase() === meta.key ||
          String(p.tier || '').toLowerCase() === meta.key
      ) || {}

    const branchesLabel =
      cfg.maxBranches === null || cfg.maxBranches === undefined
        ? 'Unlimited'
        : `${cfg.maxBranches}`
    const productsLabel =
      cfg.maxProducts === null || cfg.maxProducts === undefined
        ? 'Unlimited'
        : `${Number(cfg.maxProducts).toLocaleString()}`
    const usersLabel =
      cfg.maxStaff === null || cfg.maxStaff === undefined
        ? 'Unlimited'
        : Number(cfg.maxStaff) === 0
        ? '1 Owner'
        : `1 + ${cfg.maxStaff}`
    const salesLabel =
      cfg.maxMonthlySales === null || cfg.maxMonthlySales === undefined
        ? 'Unlimited Monthly Sales & Transactions'
        : `Up to ${Number(cfg.maxMonthlySales).toLocaleString()} Sales / Month`

    const features = [
      {
        name:
          cfg.maxBranches === null || cfg.maxBranches === undefined
            ? 'Unlimited Branches & HQ Comparison'
            : Number(cfg.maxBranches) === 1
            ? '1 Branch Location (Main HQ)'
            : `Up to ${cfg.maxBranches} Branches`,
        included: true
      },
      {
        name:
          cfg.maxStaff === null || cfg.maxStaff === undefined
            ? 'Unlimited Staff Logins & Permissions'
            : Number(cfg.maxStaff) === 0
            ? 'Owner Login Only'
            : `Up to ${cfg.maxStaff} Staff Logins & Roles`,
        included: true
      },
      {
        name:
          cfg.maxProducts === null || cfg.maxProducts === undefined
            ? 'Unlimited Products / Catalog Items'
            : `Up to ${Number(cfg.maxProducts).toLocaleString()} Catalog Items`,
        included: true
      },
      { name: salesLabel, included: true },
      { name: 'Full 8-Bucket Where Is My Money', included: Boolean(cfg.allowFullMoneyBuckets) },
      { name: 'WhatsApp Receipts & Automation', included: Boolean(cfg.allowWhatsappAutomation) },
      { name: 'Public Invoice & Receipt Links (/d/:id)', included: Boolean(cfg.allowPublicDocLinks) },
      { name: 'Gmail Financial Reports', included: Boolean(cfg.allowGmailReports) },
      { name: 'Google Drive Export Vault', included: Boolean(cfg.allowGoogleDrive) },
      { name: 'Hybrid Multi-Activity Architecture', included: Boolean(cfg.allowHybrid) },
      { name: 'Inter-Branch Stock Transfers', included: Boolean(cfg.allowMultiBranchTransfer) },
      { name: 'Branch Freeze & Owner Lock', included: Boolean(cfg.allowBranchFreeze) },
      { name: 'Full P&L & Branch Analytics', included: Boolean(cfg.allowAdvancedReports) },
      { name: 'RRA Tax-Ready Export Pack (VAT & EBM)', included: Boolean(cfg.allowRraTaxPack) },
      { name: '2-Step Email Verification & Audit Log', included: Boolean(cfg.allowTwoFactorSecurity) },
      { name: `Support: ${cfg.supportSla || 'Standard Support'}`, included: true }
    ]

    const basePriceNum = Number(cfg.priceRWF ?? fb.priceRWF ?? 0)
    const pricingMeta = computeEffectivePlanPrice(
      { ...cfg, priceRWF: basePriceNum },
      paidMonthsCompleted
    )

    return {
      ...fb,
      id: meta.id,
      tier: meta.tier,
      name: cfg.name || fb.name || meta.tier,
      priceRWF: pricingMeta.effectivePriceRWF,
      basePriceRWF: pricingMeta.basePriceRWF,
      effectivePriceRWF: pricingMeta.effectivePriceRWF,
      promoApplied: pricingMeta.promoApplied,
      promoMonths: pricingMeta.promoMonths,
      promoMonthNumber: pricingMeta.promoMonthNumber,
      promoMonthsRemaining: pricingMeta.promoMonthsRemaining,
      promoDiscountPercent: pricingMeta.promoDiscountPercent,
      promoSavingsRWF: pricingMeta.promoSavingsRWF,
      billingPeriod: basePriceNum === 0 ? 'Forever' : meta.billingPeriod,
      badge: fb.badge || meta.badge,
      recommended: meta.recommended,
      description: cfg.targetBusiness || fb.description || '',
      limits: {
        users: usersLabel,
        products: productsLabel,
        branches: branchesLabel
      },
      features
    }
  })
}


