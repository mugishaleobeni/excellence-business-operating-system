import React, { useMemo, useState } from 'react'
import {
  Layers,
  Plus,
  Trash2,
  ArrowRight,
  Lock,
  AlertTriangle,
  CheckCircle2,
  Crown,
  RefreshCw,
  X
} from 'lucide-react'
import { useExbos } from '../../../context/ExbosContext'
import {
  getEffectivePlanForUser,
  getMaxArchitecturesForUser
} from '../../../utils/planEntitlements'

export default function BusinessTypesManagerCard({
  activeArchId,
  onSwitchArchitecture,
  onOpenSubscription,
  addToast
}) {
  const {
    user,
    architectures = [],
    enabledArchitectures = [],
    addBusinessArchitecture,
    replaceBusinessArchitecture,
    deleteBusinessArchitecture
  } = useExbos()

  const [showAddPicker, setShowAddPicker] = useState(false)
  const [busy, setBusy] = useState(false)
  // Modal state for 'delete' (remove extra arch) or 'replace' (delete existing & switch to new arch)
  const [confirmModal, setConfirmModal] = useState(null)
  const [confirmText, setConfirmText] = useState('')
  const [replaceTargetArchId, setReplaceTargetArchId] = useState('')

  const isBranchManager = useMemo(() => {
    const r = String(user?.role || '').trim().toLowerCase()
    return r === 'branch manager' || (Boolean(user?.assignedBranchId) && user?.assignedBranchId !== 'main')
  }, [user])

  const planKey = getEffectivePlanForUser(user)
  const planLabel = planKey.charAt(0).toUpperCase() + planKey.slice(1)
  const maxArchitectures = getMaxArchitecturesForUser(user)
  const canAddMore = enabledArchitectures.length < maxArchitectures
  const isSingleArchPlan = maxArchitectures <= 1

  const availableToAdd = useMemo(
    () => architectures.filter((a) => !enabledArchitectures.includes(a.id)),
    [architectures, enabledArchitectures]
  )

  const enabledArchObjects = useMemo(
    () =>
      enabledArchitectures
        .map((id) => architectures.find((a) => a.id === id))
        .filter(Boolean),
    [architectures, enabledArchitectures]
  )

  if (isBranchManager) {
    return null
  }

  const handleAddClick = () => {
    if (!canAddMore) {
      setShowAddPicker(true)
      return
    }
    setShowAddPicker((prev) => !prev)
  }

  const handleConfirmAdd = async (archId) => {
    setBusy(true)
    try {
      const res = await addBusinessArchitecture(archId)
      if (!res.ok) {
        addToast &&
          addToast({
            type: 'warning',
            title: 'Plan Limit',
            message: res.error || 'Could not add another business type.'
          })
        return
      }
      const addedObj = architectures.find((a) => a.id === archId)
      setShowAddPicker(false)
      addToast &&
        addToast({
          type: 'success',
          title: 'Business Type Added',
          message: `${addedObj?.name || archId} is now active on your ExBOS account.`
        })
      if (onSwitchArchitecture) {
        onSwitchArchitecture(archId)
      }
    } finally {
      setBusy(false)
    }
  }

  const openReplaceModal = (deleteArchId) => {
    const candidates = architectures.filter((a) => a.id !== deleteArchId && !enabledArchitectures.includes(a.id))
    const fallbackCandidates = architectures.filter((a) => a.id !== deleteArchId)
    const firstTarget = (candidates[0] || fallbackCandidates[0])?.id || ''
    setReplaceTargetArchId(firstTarget)
    setConfirmText('')
    setConfirmModal({ mode: 'replace', deleteArchId })
  }

  const openDeleteModal = (deleteArchId) => {
    setConfirmText('')
    setConfirmModal({ mode: 'delete', deleteArchId })
  }

  const handleConfirmModalSubmit = async (e) => {
    e.preventDefault()
    if (!confirmModal) return
    if (confirmText.trim().toUpperCase() !== 'DELETE') {
      addToast &&
        addToast({
          type: 'warning',
          title: 'Confirmation Required',
          message: 'Please type DELETE to confirm.'
        })
      return
    }

    setBusy(true)
    try {
      if (confirmModal.mode === 'replace') {
        if (!replaceTargetArchId) return
        const res = await replaceBusinessArchitecture(
          confirmModal.deleteArchId,
          replaceTargetArchId,
          'DELETE'
        )
        if (!res.ok) {
          addToast &&
            addToast({
              type: 'error',
              title: 'Switch Failed',
              message: res.error || 'Could not replace business type.'
            })
          return
        }
        const nextArch = res.data?.activeArchitectureId || replaceTargetArchId
        const nextObj = architectures.find((a) => a.id === nextArch)
        setConfirmModal(null)
        setShowAddPicker(false)
        addToast &&
          addToast({
            type: 'success',
            title: 'Business Type Switched',
            message: `Previous business type deleted. Now operating in ${nextObj?.name || nextArch}.`
          })
        if (onSwitchArchitecture) {
          onSwitchArchitecture(nextArch)
        }
      } else {
        const res = await deleteBusinessArchitecture(confirmModal.deleteArchId, 'DELETE')
        if (!res.ok) {
          addToast &&
            addToast({
              type: 'error',
              title: 'Delete Failed',
              message: res.error || 'Could not delete business type.'
            })
          return
        }
        const nextArch = res.data?.activeArchitectureId || enabledArchitectures.find((a) => a !== confirmModal.deleteArchId)
        setConfirmModal(null)
        addToast &&
          addToast({
            type: 'info',
            title: 'Business Type Deleted',
            message: 'The selected business type and its workspace records have been removed.'
          })
        if (confirmModal.deleteArchId === activeArchId && nextArch && onSwitchArchitecture) {
          onSwitchArchitecture(nextArch)
        }
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="exbos-glass-card p-6 sm:p-8 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/10 pb-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-orbitron uppercase font-bold text-[#218DFF]">
            <Layers className="w-3.5 h-3.5" />
            <span>Business Types · Multi-Architecture</span>
          </span>
          <h3 className="font-orbitron text-lg sm:text-xl font-extrabold text-white mt-1">
            Your Active Business Types
          </h3>
          <p className="text-xs text-slate-300 mt-0.5 max-w-2xl">
            {isSingleArchPlan
              ? `Your ${planLabel} plan supports 1 active business type at a time. Upgrade to Silver, Gold, or Platinum to run multiple business types side-by-side — or delete your current business type to switch to another.`
              : `Your ${planLabel} plan allows up to ${maxArchitectures} active business types under one login. Each business type has its own isolated stock, sales, and financial ledger.`}
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <span className="px-3 py-1.5 rounded-xl bg-white/5 border border-white/15 text-[11px] font-mono text-[#9EDCFF]">
            {enabledArchitectures.length} / {maxArchitectures} Active ({planLabel})
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={handleAddClick}
            className={`px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
              canAddMore
                ? 'bg-[#218DFF] hover:bg-[#1a7ae6] text-white shadow-lg shadow-[#218DFF]/25'
                : 'bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200'
            }`}
          >
            {canAddMore ? <Plus className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
            <span>Add Another Type of Business</span>
          </button>
        </div>
      </div>

      {/* Add Another Type of Business Panel (Allowed on Silver/Gold/Platinum; Upgrade or Delete & Switch on Free/Bronze) */}
      {showAddPicker && (
        <div className="p-4 sm:p-5 rounded-2xl bg-white/[0.04] border border-white/15 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold text-white">
              {canAddMore
                ? 'Select Another Type of Business to Add'
                : `Upgrade Required to Keep Multiple Business Types (${planLabel} Plan)`}
            </h4>
            <button
              type="button"
              onClick={() => setShowAddPicker(false)}
              className="p-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {canAddMore ? (
            availableToAdd.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {availableToAdd.map((arch) => (
                  <button
                    key={arch.id}
                    type="button"
                    disabled={busy}
                    onClick={() => handleConfirmAdd(arch.id)}
                    className="text-left p-4 rounded-xl bg-white/5 hover:bg-[#218DFF]/20 border border-white/10 hover:border-[#218DFF]/60 transition-all cursor-pointer group flex flex-col justify-between gap-2"
                  >
                    <div>
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-orbitron uppercase tracking-wider text-[#9EDCFF]">
                          Type {arch.number}
                        </span>
                        <Plus className="w-3.5 h-3.5 text-[#218DFF] group-hover:scale-110 transition-transform" />
                      </div>
                      <div className="text-sm font-bold text-white mt-1">{arch.name}</div>
                      <p className="text-[11px] text-slate-300 mt-1 line-clamp-2">
                        {arch.tagline || arch.description}
                      </p>
                    </div>
                    <span className="text-[11px] font-bold text-[#9EDCFF] flex items-center gap-1">
                      <span>Add &amp; Open</span>
                      <ArrowRight className="w-3 h-3" />
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-xs text-emerald-300">
                All 6 ExBOS business types are already active on your account.
              </p>
            )
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-slate-300 leading-relaxed">
                {isSingleArchPlan
                  ? `Adding another business type while keeping your current one is available on Silver (up to 3 types), Gold (all 6 types), and Platinum (all 6 types). On ${planLabel}, you can either upgrade your subscription or delete your existing business type to switch cleanly into a new one.`
                  : `You have reached the ${maxArchitectures} business type limit for your ${planLabel} plan. Upgrade to Gold for all 6 business types, or delete one of your existing business types first.`}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                {onOpenSubscription && (
                  <button
                    type="button"
                    onClick={() => {
                      setShowAddPicker(false)
                      onOpenSubscription()
                    }}
                    className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer transition-all"
                  >
                    <Crown className="w-3.5 h-3.5" />
                    <span>Upgrade Subscription</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => openReplaceModal(activeArchId || enabledArchitectures[0])}
                  className="px-4 py-2 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 border border-rose-400/40 text-rose-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Delete Existing &amp; Switch to Another Type</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Active Business Types Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {enabledArchObjects.map((arch) => {
          const isCurrent = arch.id === activeArchId
          return (
            <div
              key={arch.id}
              className={`p-4 rounded-2xl border transition-all flex flex-col justify-between gap-3 ${
                isCurrent
                  ? 'bg-[#218DFF]/15 border-[#218DFF]/60 shadow-lg shadow-[#218DFF]/10'
                  : 'bg-white/[0.03] border-white/10'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-orbitron uppercase tracking-wider text-[#9EDCFF]">
                    Business Type {arch.number}
                  </span>
                  {isCurrent ? (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/40 text-[10px] font-bold text-emerald-300">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Active Now</span>
                    </span>
                  ) : (
                    <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] font-semibold text-slate-300">
                      Ready
                    </span>
                  )}
                </div>
                <div className="text-sm font-bold text-white mt-1.5">{arch.name}</div>
                <p className="text-[11px] text-slate-300 mt-1 line-clamp-2">
                  {arch.tagline || arch.description}
                </p>
              </div>

              <div className="flex items-center justify-between gap-2 pt-3 border-t border-white/10">
                {!isCurrent ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onSwitchArchitecture && onSwitchArchitecture(arch.id)}
                    className="px-3 py-1.5 rounded-xl bg-[#218DFF]/25 hover:bg-[#218DFF]/40 border border-[#218DFF]/50 text-xs font-bold text-white flex items-center gap-1 cursor-pointer transition-all"
                  >
                    <span>Switch to This Business</span>
                    <ArrowRight className="w-3 h-3" />
                  </button>
                ) : (
                  <span className="text-[11px] font-semibold text-emerald-300">
                    Currently Open
                  </span>
                )}

                {enabledArchObjects.length > 1 ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openDeleteModal(arch.id)}
                    className="px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/30 text-[11px] font-bold text-rose-300 flex items-center gap-1 cursor-pointer transition-all"
                    title="Delete this business type"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Delete</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openReplaceModal(arch.id)}
                    className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-rose-500/20 border border-white/15 hover:border-rose-400/40 text-[11px] font-bold text-slate-200 hover:text-rose-200 flex items-center gap-1 cursor-pointer transition-all"
                    title="Delete existing business type and switch to another"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Delete &amp; Switch</span>
                  </button>
                )}
              </div>
            </div>
          )
        })}
      </div>

      {/* Explicit Confirmation Modal for Delete / Delete & Switch */}
      {confirmModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={handleConfirmModalSubmit}
            className="w-full max-w-md rounded-2xl bg-[#0B1739] border border-white/20 p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-rose-500/20 border border-rose-400/40 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5 text-rose-300" />
                </div>
                <div>
                  <h4 className="font-orbitron text-sm font-extrabold text-white">
                    {confirmModal.mode === 'replace'
                      ? 'Delete Existing & Switch Business Type'
                      : 'Delete Business Type Permanently'}
                  </h4>
                  <p className="text-[11px] text-rose-200/90 mt-0.5">
                    This permanently removes all records for{' '}
                    <strong>
                      {architectures.find((a) => a.id === confirmModal.deleteArchId)?.name ||
                        confirmModal.deleteArchId}
                    </strong>
                    .
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="p-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {confirmModal.mode === 'replace' && (
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-[#9EDCFF]">
                  Choose New Business Type to Open After Deletion
                </label>
                <select
                  value={replaceTargetArchId}
                  onChange={(e) => setReplaceTargetArchId(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-[#071029] border border-white/20 text-sm text-white outline-none focus:border-[#218DFF]"
                >
                  {architectures
                    .filter((a) => a.id !== confirmModal.deleteArchId)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.number} · {a.name}
                      </option>
                    ))}
                </select>
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-200">
                Type <span className="font-mono text-rose-300">DELETE</span> to confirm
              </label>
              <input
                type="text"
                value={confirmText}
                onChange={(e) => setConfirmText(e.target.value)}
                placeholder="Type DELETE"
                className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/20 text-sm text-white outline-none focus:border-rose-400"
                autoFocus
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => setConfirmModal(null)}
                className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-xs font-bold text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy || confirmText.trim().toUpperCase() !== 'DELETE'}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-xs font-extrabold text-white cursor-pointer transition-all"
              >
                {busy
                  ? 'Processing...'
                  : confirmModal.mode === 'replace'
                  ? 'Delete & Switch Business Type'
                  : 'Delete Permanently'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

