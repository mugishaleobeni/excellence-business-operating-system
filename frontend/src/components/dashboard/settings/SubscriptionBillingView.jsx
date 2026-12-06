import React, { useState, useEffect, useCallback } from 'react'
import {
  CheckCircle2,
  ShieldCheck,
  Phone,
  ArrowRight,
  Lock,
  Clock,
  AlertTriangle,
  X,
  CreditCard
} from 'lucide-react'
import { useExbos } from '../../../context/ExbosContext'
import { apiClient } from '../../../utils/apiClient'
import {
  getEffectivePlanForUser,
  getPlanLimitsForUser,
  buildDisplayPlansFromLimits
} from '../../../utils/planEntitlements'

function UsageMeter({ label, used = 0, limit = null }) {
  const isUnlimited = limit === null || limit === undefined
  const pct = isUnlimited ? 15 : Math.min(100, Math.round((used / Math.max(1, limit)) * 100))
  const isNearLimit = !isUnlimited && pct >= 85
  return (
    <div className="p-3 rounded-xl bg-white/5 border border-white/10 space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-slate-300 font-semibold">{label}</span>
        <span className={`font-orbitron font-bold ${isNearLimit ? 'text-amber-300' : 'text-white'}`}>
          {used} / {isUnlimited ? '∞' : limit}
        </span>
      </div>
      <div className="w-full h-1.5 rounded-full bg-white/10 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all ${
            isNearLimit
              ? 'bg-gradient-to-r from-amber-400 to-rose-500'
              : 'bg-gradient-to-r from-[#218DFF] to-emerald-400'
          }`}
          style={{ width: `${Math.max(used > 0 ? 6 : 0, pct)}%` }}
        />
      </div>
    </div>
  )
}

export default function SubscriptionBillingView({
  user = {},
  currentArch = {},
  addToast
}) {
  const { updateUserProfile, setUser } = useExbos()
  const effPlanKey = getEffectivePlanForUser(user)
  const currentPlan = effPlanKey.charAt(0).toUpperCase() + effPlanKey.slice(1)
  const limits = getPlanLimitsForUser(user)
  const usage = user?.planUsage || {
    branchesUsed: 1,
    staffUsed: 0,
    productsUsed: 0,
    monthlySalesUsed: 0
  }

  const [upgradeModalPlan, setUpgradeModalPlan] = useState(null)
  const [selectedCardPlan, setSelectedCardPlan] = useState(null)
  const [copiedMoMo, setCopiedMoMo] = useState(false)
  const [paymentMethod, setPaymentMethod] = useState('MTN MoMo Business')
  const [paymentReference, setPaymentReference] = useState('')
  const [paymentMessageCopy, setPaymentMessageCopy] = useState('')
  const [paymentScreenshot, setPaymentScreenshot] = useState('')
  const [payerPhone, setPayerPhone] = useState(user?.phone || '')
  const [upgradeReferralCode, setUpgradeReferralCode] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [myRequests, setMyRequests] = useState([])
  const [liveLimitsMap, setLiveLimitsMap] = useState(null)
  const [referralSummary, setReferralSummary] = useState(null)
  const [copiedRefCode, setCopiedRefCode] = useState(false)

  const loadRequests = useCallback(async () => {
    const [reqRes, limRes, refRes] = await Promise.all([
      apiClient.getMySubscriptionRequests(),
      apiClient.superAdminGetPlanLimits(),
      apiClient.getMyReferralSummary()
    ])
    if (reqRes.ok && Array.isArray(reqRes.data?.data?.requests)) {
      setMyRequests(reqRes.data.data.requests)
    }
    if (limRes.ok && limRes.data?.data) {
      setLiveLimitsMap(limRes.data.data)
    }
    if (refRes.ok && refRes.data?.data) {
      setReferralSummary(refRes.data.data)
    }
  }, [])

  useEffect(() => {
    loadRequests()
  }, [loadRequests])

  const paidMonthsCompleted = Math.max(
    Number(user?.paidMonthsCount || 0),
    (myRequests || []).filter((r) => String(r?.status || '').toLowerCase() === 'approved').length
  )
  const liveDisplayPlans = buildDisplayPlansFromLimits(liveLimitsMap, [], paidMonthsCompleted)
  const plans = liveDisplayPlans.map((p) => ({
    id: p.tier,
    name: p.name,
    priceRWF: Number(p.priceRWF || 0).toLocaleString(),
    basePriceRWF: Number(p.basePriceRWF || p.priceRWF || 0).toLocaleString(),
    promoApplied: Boolean(p.promoApplied),
    promoMonths: Number(p.promoMonths || 0),
    promoMonthNumber: Number(p.promoMonthNumber || 0),
    promoDiscountPercent: Number(p.promoDiscountPercent || 0),
    period: Number(p.basePriceRWF ?? p.priceRWF ?? 0) === 0 ? 'Forever' : '/ month',
    description: p.description,
    features: p.features.filter((f) => f.included).slice(0, 6).map((f) => f.name),
    badge: p.badge
  }))

  const handleCopyPaymentNumber = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText('0781963981').catch(() => {})
    }
    setCopiedMoMo(true)
    addToast?.({
      type: 'success',
      title: 'Payment Number Copied',
      message: 'Official ExBOS payment number 0781 963 981 copied to clipboard.'
    })
    setTimeout(() => setCopiedMoMo(false), 3000)
  }

  const handleSelectPlan = async (planObj) => {
    setSelectedCardPlan(planObj)
    if (planObj.id === currentPlan) return
    if (planObj.id === 'Free') {
      if (updateUserProfile) {
        await updateUserProfile({ plan: 'Free', planTier: 'Free' })
      }
      addToast?.({
        type: 'info',
        title: 'Switched to Forever Free',
        message: 'Your account is now on the Forever Free tier. No existing data was deleted.'
      })
      return
    }
    // Paid plans require payment reference submission (verified by Super Admin)
    setUpgradeModalPlan(planObj)
  }

  const handleSubmitUpgradeRequest = async (e) => {
    e.preventDefault()
    if (!upgradeModalPlan || (!paymentReference.trim() && !paymentMessageCopy.trim() && !paymentScreenshot)) return
    setSubmitting(true)
    const res = await apiClient.requestSubscriptionUpgrade({
      plan: upgradeModalPlan.id,
      paymentMethod,
      paymentReference: paymentReference.trim() || paymentMessageCopy.trim().slice(0, 60) || 'Payment Proof Uploaded',
      paymentMessageCopy: paymentMessageCopy.trim(),
      paymentScreenshot,
      paidAt: new Date().toISOString(),
      payerPhone: payerPhone.trim(),
      ...(upgradeReferralCode.trim() ? { referralCode: upgradeReferralCode.trim() } : {})
    })
    setSubmitting(false)

    if (!res.ok) {
      addToast?.({
        type: 'error',
        title: 'Submission Failed',
        message: res.error || 'Could not submit upgrade request.'
      })
      return
    }

    const updatedUser = res.data?.data?.user || res.data?.user
    if (updatedUser && setUser) {
      setUser(updatedUser)
    }

    addToast?.({
      type: 'success',
      title: 'Instant 24h Paid Access Unlocked',
      message:
        res.data?.message ||
        `Instant 24-hour ${upgradeModalPlan.name} access is now active while our team verifies your payment.`
    })
    setUpgradeModalPlan(null)
    setPaymentReference('')
    setPaymentMessageCopy('')
    setPaymentScreenshot('')
    setUpgradeReferralCode('')
    loadRequests()
  }

  return (
    <div className="space-y-6">
      {/* Instant 24-Hour Provisional Paid Access Banner */}
      {user?.provisionalAccessActive && (
        <div className="p-4 rounded-2xl bg-emerald-500/15 border border-emerald-400/40 flex flex-wrap items-center justify-between gap-3 text-xs text-emerald-100">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
            <div>
              <strong className="text-emerald-200">
                Instant 24-Hour {user.provisionalPlanTier || currentPlan} Access Active · Payment Under Verification
              </strong>
              <p className="text-emerald-100/90 mt-0.5">
                We received your payment proof{user.paymentReference ? ` (Ref: ${user.paymentReference})` : ''}. Full{' '}
                <strong>{user.provisionalPlanTier || currentPlan}</strong> features are unlocked right now while our billing team confirms your 30-day subscription.
              </p>
            </div>
          </div>
          <a
            href="https://wa.me/250792946680"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/35 border border-emerald-400/40 text-[11px] font-bold text-emerald-100 no-underline shrink-0"
          >
            WhatsApp Support (+250 792 946 680)
          </a>
        </div>
      )}

      {/* Expired Subscription Renewal Notice */}
      {user?.subscriptionExpired && (
        <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center gap-3 text-xs text-amber-200">
          <AlertTriangle className="w-5 h-5 text-amber-300 shrink-0" />
          <div>
            <strong>Subscription Expired:</strong> Your paid plan expired and your workspace safely fell back to <strong>Forever Free</strong> with zero data loss. Renew below to restore full limits.
          </div>
        </div>
      )}

      {/* Active Subscription & Live Usage Banner */}
      <div className="exbos-glass-card p-6 relative overflow-hidden space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-white/10 pb-5">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-orbitron font-bold text-[10px] border border-emerald-500/30 uppercase">
                Active · {user?.billingType || 'Standard'}
              </span>
              <span className="text-xs text-slate-400">Business Type: {currentArch.name}</span>
              {user?.subscriptionExpiry && (
                <span className="text-xs text-[#9EDCFF]">
                  · Valid until {user.subscriptionExpiry}
                </span>
              )}
            </div>
            <h2 className="font-orbitron text-xl sm:text-2xl font-extrabold text-white">
              {currentPlan} Subscription Plan
            </h2>
            <p className="text-xs text-slate-300 mt-1">
              Pay via MTN MoMo Business, Airtel Money, or Bank Transfer. Instant activation upon Super Admin verification.
            </p>
          </div>

          <div className="text-left sm:text-right shrink-0">
            <span className="text-[10px] font-orbitron uppercase text-[#9EDCFF] block">
              Official Billing Helpline
            </span>
            <a
              href="https://wa.me/250781963981"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-emerald-400 font-mono text-sm font-bold hover:underline mt-0.5"
            >
              <Phone className="w-3.5 h-3.5" />
              <span>+250 781 963 981</span>
            </a>
          </div>
        </div>

        {/* Live Plan Usage Meters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <UsageMeter label="Branches" used={usage.branchesUsed ?? 1} limit={limits.maxBranches} />
          <UsageMeter label="Staff Logins" used={usage.staffUsed ?? 0} limit={limits.maxStaff} />
          <UsageMeter label="Catalog Items" used={usage.productsUsed ?? 0} limit={limits.maxProducts} />
          <UsageMeter label="Monthly Sales" used={usage.monthlySalesUsed ?? 0} limit={limits.maxMonthlySales} />
        </div>
      </div>

      {/* Official Payment Numbers Banner (Always visible + updates for selected plan) */}
      <div className="exbos-glass-card p-5 rounded-2xl border border-[#218DFF]/40 bg-gradient-to-r from-[#0A2786]/60 via-[#071544]/80 to-[#03091F]/90 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[10px] font-orbitron uppercase tracking-wider text-[#9EDCFF] font-bold block">
              {selectedCardPlan
                ? `Selected Plan: ${selectedCardPlan.name} (${selectedCardPlan.priceRWF} RWF ${selectedCardPlan.period})`
                : 'Official Payment & Instant Activation Numbers'}
            </span>
            <h3 className="font-orbitron text-sm sm:text-base font-extrabold text-white mt-0.5">
              MTN MoMo &amp; Airtel Money: <span className="text-emerald-300 font-mono">0781 963 981</span> (+250 781 963 981)
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyPaymentNumber}
              className="px-3.5 py-2 rounded-xl bg-[#218DFF] hover:bg-[#1a73e8] text-white text-xs font-bold cursor-pointer transition"
            >
              {copiedMoMo ? 'Number Copied (0781 963 981)' : 'Copy Number (0781 963 981)'}
            </button>
            <a
              href="tel:*182*1*1*0781963981%23"
              className="px-3.5 py-2 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-bold no-underline"
            >
              Dial MoMo
            </a>
            <a
              href="https://wa.me/250781963981"
              target="_blank"
              rel="noreferrer"
              className="px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-bold no-underline"
            >
              WhatsApp Proof
            </a>
          </div>
        </div>
      </div>

      {/* Pricing Tier Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
        {plans.map((p) => {
          const isCurrent = currentPlan.toLowerCase() === p.id.toLowerCase()
          const hasPending = myRequests.some(
            (r) => r.status === 'pending' && String(r.requestedPlan).toLowerCase() === p.id.toLowerCase()
          )
          return (
            <div
              key={p.id}
              className={`exbos-glass-card p-5 rounded-2xl flex flex-col justify-between transition-all ${
                isCurrent ? 'ring-2 ring-[#218DFF] bg-[#218DFF]/10' : 'hover:bg-white/[0.04]'
              }`}
            >
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-orbitron font-bold text-white uppercase">
                    {p.name}
                  </span>
                  <span
                    className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${
                      isCurrent
                        ? 'bg-[#218DFF] text-white'
                        : hasPending
                        ? 'bg-amber-500/25 text-amber-200'
                        : 'bg-white/10 text-slate-300'
                    }`}
                  >
                    {isCurrent ? 'Current' : hasPending ? 'Pending' : p.badge}
                  </span>
                </div>

                <div className="my-3">
                  {p.promoApplied && (
                    <div className="flex items-center flex-wrap gap-1.5 mb-1">
                      <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/35 uppercase">
                        {Math.round(p.promoDiscountPercent)}% OFF · Month {p.promoMonthNumber} of {p.promoMonths}
                      </span>
                      <span className="text-[11px] font-orbitron text-slate-400 line-through">
                        {p.basePriceRWF} RWF
                      </span>
                    </div>
                  )}
                  <span className="font-orbitron font-extrabold text-2xl text-white">
                    {p.priceRWF} RWF
                  </span>
                  <span className="text-xs text-slate-400 ml-1">{p.period}</span>
                  {p.promoApplied && (
                    <div className="text-[10px] text-emerald-300/90 mt-1 font-medium">
                      Discounted for your first {p.promoMonths} months, then {p.basePriceRWF} RWF/month
                    </div>
                  )}
                </div>

                <p className="text-[11px] text-slate-300 mb-4">{p.description}</p>

                <div className="space-y-2 border-t border-white/10 pt-3">
                  {p.features.map((f) => (
                    <div key={f} className="flex items-center gap-2 text-xs text-slate-300">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span>{f}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="pt-5 mt-4 border-t border-white/10">
                <button
                  type="button"
                  disabled={isCurrent}
                  onClick={() => handleSelectPlan(p)}
                  className={`w-full py-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 ${
                    isCurrent
                      ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 cursor-default'
                      : 'btn-sapphire-clean cursor-pointer'
                  }`}
                >
                  {isCurrent ? (
                    <>
                      <ShieldCheck className="w-4 h-4" />
                      <span>Current Plan</span>
                    </>
                  ) : hasPending ? (
                    <>
                      <Clock className="w-3.5 h-3.5" />
                      <span>Verification Pending</span>
                    </>
                  ) : (
                    <>
                      <span>{p.id === 'Free' ? 'Switch to Free' : `Upgrade to ${p.id}`}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </>
                  )}
                </button>
              </div>
            </div>
          )
        })}
      </div>

      {/* Recent Upgrade Requests */}
      {myRequests.length > 0 && (
        <div className="exbos-glass-card p-5 rounded-2xl space-y-3">
          <h3 className="font-orbitron text-sm font-bold text-white flex items-center gap-2">
            <CreditCard className="w-4 h-4 text-[#9EDCFF]" />
            <span>Your Subscription Upgrade Requests</span>
          </h3>
          <div className="space-y-2">
            {myRequests.map((req) => (
              <div
                key={req.id}
                className="p-3 rounded-xl bg-white/5 border border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs"
              >
                <div>
                  <span className="font-bold text-white">{req.requestedPlan} Plan</span>{' '}
                  <span className="text-slate-400">
                    ({Number(req.amountRWF || 0).toLocaleString()} RWF · {req.paymentMethod} · Ref:{' '}
                    <code className="text-[#9EDCFF]">{req.paymentReference}</code>)
                  </span>
                </div>
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                    req.status === 'approved'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : req.status === 'rejected'
                      ? 'bg-rose-500/20 text-rose-300'
                      : 'bg-amber-500/20 text-amber-200'
                  }`}
                >
                  {req.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Platinum / Diamond Referral OTP & Progress Tracker */}
      {referralSummary && referralSummary.active !== false && (
        <div className="exbos-glass-card p-5 sm:p-6 rounded-2xl border border-[#218DFF]/35 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#218DFF]/20 border border-[#9EDCFF]/35 text-[10px] font-orbitron uppercase tracking-wider text-[#9EDCFF]">
                {referralSummary.platinumUnlocked ? 'Platinum Partner Unlocked' : 'Platinum / Diamond Referral Program'}
              </div>
              <h4 className="font-orbitron text-base sm:text-lg font-extrabold text-white mt-1">
                Your Generated Referral OTP &amp; Progress
              </h4>
              <p className="text-xs text-slate-300 mt-0.5">
                Share your unique Referral OTP. When a business signs up with your code and completes a paid plan, your progress marks automatically toward{' '}
                <strong className="text-[#9EDCFF]">{referralSummary.rewardTitle}</strong>.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <div className="px-4 py-2 rounded-xl bg-[#03091F] border border-[#9EDCFF]/40 font-mono text-sm font-extrabold tracking-widest text-[#9EDCFF]">
                {referralSummary.referralCode || 'EXB-000000'}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (typeof navigator !== 'undefined' && navigator.clipboard && referralSummary.referralCode) {
                    navigator.clipboard.writeText(referralSummary.referralCode).catch(() => {})
                  }
                  setCopiedRefCode(true)
                  addToast?.({
                    type: 'success',
                    title: 'Referral OTP Copied',
                    message: `Copied ${referralSummary.referralCode} to clipboard.`
                  })
                  setTimeout(() => setCopiedRefCode(false), 2500)
                }}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
              >
                {copiedRefCode ? 'Copied' : 'Copy Code'}
              </button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(
                  `Join ExBOS (Excellence Business Operations System) using my Partner Referral OTP: ${referralSummary.referralCode}. Register here: ${referralSummary.shareUrl}`
                )}`}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-bold no-underline"
              >
                Share on WhatsApp
              </a>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300 font-semibold">
                Verified Paid Referrals:{' '}
                <strong className="text-white font-orbitron">
                  {referralSummary.verifiedCount} / {referralSummary.requiredReferrals}
                </strong>
                {referralSummary.pendingCount > 0 && (
                  <span className="text-amber-300 ml-2">
                    ({referralSummary.pendingCount} pending payment)
                  </span>
                )}
              </span>
              <span className="font-orbitron font-bold text-[#9EDCFF]">
                {referralSummary.progressPercent}%
              </span>
            </div>
            <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  referralSummary.platinumUnlocked
                    ? 'bg-gradient-to-r from-emerald-400 to-cyan-300'
                    : 'bg-gradient-to-r from-[#218DFF] to-[#9EDCFF]'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, Number(referralSummary.progressPercent || 0)))}%` }}
              />
            </div>
            <div className="text-[11px] text-slate-300">
              {referralSummary.platinumUnlocked ? (
                <span className="text-emerald-300 font-semibold">
                  Target reached! You unlocked {referralSummary.rewardTitle}
                  {referralSummary.rewardDelivered ? ' (Reward Delivered).' : '.'}
                </span>
              ) : (
                <span>
                  {referralSummary.remainingCount} more verified paid business
                  {referralSummary.remainingCount === 1 ? '' : 'es'} needed to unlock Platinum status.
                </span>
              )}
            </div>
          </div>

          {Array.isArray(referralSummary.referrals) && referralSummary.referrals.length > 0 && (
            <div className="overflow-x-auto border-t border-white/10 pt-3">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="text-[10px] uppercase tracking-wider text-slate-400 border-b border-white/10">
                    <th className="py-2 pr-3">Invited Business</th>
                    <th className="py-2 pr-3">Plan</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Date</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {referralSummary.referrals.map((ref) => (
                    <tr key={ref.id || ref.referredEmail}>
                      <td className="py-2 pr-3 font-semibold text-white">
                        {ref.referredBusinessName || ref.referredEmail}
                      </td>
                      <td className="py-2 pr-3 text-slate-300">
                        {ref.paidPlan || ref.requestedPlan || 'Free'}
                      </td>
                      <td className="py-2 pr-3">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            ref.status === 'verified_paid'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/35'
                              : 'bg-amber-500/20 text-amber-200 border border-amber-400/35'
                          }`}
                        >
                          {ref.status === 'verified_paid' ? 'Verified Paid (+1)' : 'Pending Payment'}
                        </span>
                      </td>
                      <td className="py-2 text-slate-400">
                        {String(ref.creditedAt || ref.createdAt || '').slice(0, 10)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Rwanda Payment & Upgrade Verification Modal */}
      {upgradeModalPlan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md">
          <div className="relative w-full max-w-md bg-[#071544] border border-[#9EDCFF]/30 rounded-3xl p-6 text-white shadow-2xl space-y-4">
            <button
              type="button"
              onClick={() => setUpgradeModalPlan(null)}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>

              <div>
                <span className="inline-flex items-center gap-1 text-[10px] font-orbitron uppercase text-[#9EDCFF] font-bold">
                  <Lock className="w-3 h-3" /> Verified Plan Upgrade
                </span>
                <h3 className="font-orbitron font-bold text-lg mt-1">
                  Upgrade to {upgradeModalPlan.name} ({upgradeModalPlan.priceRWF} RWF)
                </h3>
                <div className="mt-2.5 p-3.5 rounded-2xl bg-[#03091F]/90 border border-[#218DFF]/40 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-[#9EDCFF]">Official Payment Number:</span>
                    <span className="font-mono text-sm font-extrabold text-emerald-300">0781 963 981</span>
                  </div>
                  <div className="text-[11px] text-slate-300">
                    Send <strong>{upgradeModalPlan.priceRWF} RWF</strong> to <strong>+250 781 963 981</strong> (MTN MoMo / Airtel Money), then enter your transaction reference ID below.
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={handleCopyPaymentNumber}
                      className="px-3 py-1.5 rounded-lg bg-[#218DFF]/25 hover:bg-[#218DFF]/40 border border-[#9EDCFF]/40 text-white text-[11px] font-bold cursor-pointer"
                    >
                      {copiedMoMo ? 'Copied 0781 963 981' : 'Copy 0781 963 981'}
                    </button>
                    <a
                      href="tel:*182*1*1*0781963981%23"
                      className="px-3 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[11px] font-bold no-underline"
                    >
                      Dial *182*1*1*0781963981#
                    </a>
                  </div>
                </div>
              </div>

            <form onSubmit={handleSubmitUpgradeRequest} className="space-y-3.5 text-xs">
              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
                  Payment Channel
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#03091F] border border-white/15 text-white outline-none"
                >
                  <option value="MTN MoMo Business">MTN MoMo Business (+250 781 963 981)</option>
                  <option value="Airtel Money">Airtel Money Rwanda</option>
                  <option value="Bank of Kigali Transfer">Bank of Kigali (BK) Transfer</option>
                </select>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-bold uppercase text-slate-300">
                    Payment Confirmation Message Copy (SMS / Reference) *
                  </label>
                  <button
                    type="button"
                    onClick={async () => {
                      try {
                        const clip = await navigator.clipboard.readText()
                        if (clip && clip.trim()) {
                          setPaymentMessageCopy(clip.trim())
                          if (!paymentReference.trim()) setPaymentReference(clip.trim().slice(0, 60))
                        }
                      } catch {}
                    }}
                    className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-[10px] font-bold text-[#9EDCFF] cursor-pointer"
                  >
                    Paste SMS
                  </button>
                </div>
                <textarea
                  rows={3}
                  value={paymentMessageCopy}
                  onChange={(e) => {
                    setPaymentMessageCopy(e.target.value)
                    if (!paymentReference.trim()) setPaymentReference(e.target.value.slice(0, 60))
                  }}
                  placeholder="Paste your MTN MoMo or Airtel Money confirmation SMS message copy here..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white outline-none focus:border-[#218DFF]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
                  Or Upload Payment Message Screenshot (Optional)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    const reader = new FileReader()
                    reader.onload = () => {
                      setPaymentScreenshot(String(reader.result || ''))
                      if (!paymentReference.trim()) setPaymentReference('Screenshot Uploaded')
                    }
                    reader.readAsDataURL(file)
                  }}
                  className="w-full px-3 py-2 rounded-xl bg-white/5 border border-white/15 text-slate-200 text-xs file:mr-2 file:py-1 file:px-2.5 file:rounded-lg file:border-0 file:text-[11px] file:font-bold file:bg-[#218DFF] file:text-white cursor-pointer"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
                  Phone Number Used to Pay
                </label>
                <input
                  type="text"
                  value={payerPhone}
                  onChange={(e) => setPayerPhone(e.target.value)}
                  placeholder="+250 788 000 000"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white outline-none focus:border-[#218DFF]"
                />
              </div>

              {!referralSummary?.referralCredited && (
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-300 mb-1">
                    Partner Referral Code / OTP (Optional)
                  </label>
                  <input
                    type="text"
                    value={upgradeReferralCode}
                    onChange={(e) => setUpgradeReferralCode(e.target.value.toUpperCase())}
                    placeholder="e.g. EXB-482917 (if invited by an ExBOS business)"
                    className="w-full px-3.5 py-2.5 rounded-xl bg-white/5 border border-white/15 text-white font-mono outline-none focus:border-[#218DFF]"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2.5 pt-3 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setUpgradeModalPlan(null)}
                  className="px-4 py-2 rounded-xl bg-white/10 text-slate-300 hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="btn-sapphire-clean px-5 py-2 font-bold cursor-pointer disabled:opacity-60"
                >
                  {submitting ? 'Submitting...' : 'Submit for Activation'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
