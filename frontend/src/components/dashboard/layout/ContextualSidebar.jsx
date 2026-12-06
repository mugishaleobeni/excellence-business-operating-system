import React, { useMemo, useState } from 'react'
import {
  PanelLeftOpen,
  X,
  LayoutDashboard,
  Sun,
  Moon,
  LogOut,
  GitBranch,
  Lock
} from 'lucide-react'
import { useExbos } from '../../../context/ExbosContext'

export default function ContextualSidebar({
  sidebarCollapsed,
  setSidebarCollapsed,
  sidebarCompact,
  setSidebarCompact,
  mobileSidebarOpen,
  setMobileSidebarOpen,
  activeOwnerName,
  activeBusinessName,
  activeInitials,
  subPages = [],
  activePage,
  setActivePage,
  activeModule,
  currentArch = {},
  architectures = [],
  onSwitchArch = null,
  mainModules = [],
  pinnedModules = [],
  MODULE_ICONS = {},
  MODULE_SHORT_LABELS = {},
  handleModuleClick = () => {},
  theme,
  toggleTheme,
  onLogout
}) {
  const {
    user,
    branches = [],
    activeBranchId = 'main',
    activeBranch,
    enabledArchitectures = [],
    isBranchManager,
    pendingBranchSwitchId,
    cancelPendingBranchSwitch,
    confirmOwnerBranchSwitch,
    switchBranch
  } = useExbos()

  const enabledArchList = useMemo(
    () =>
      enabledArchitectures
        .map((id) => architectures.find((a) => a.id === id))
        .filter(Boolean),
    [enabledArchitectures, architectures]
  )

  const [ownerSecret, setOwnerSecret] = useState('')
  const [verifyingSwitch, setVerifyingSwitch] = useState(false)
  const [switchError, setSwitchError] = useState('')

  const visibleBranches = useMemo(() => {
    if (isBranchManager) {
      const targetId = user?.assignedBranchId || activeBranchId
      return branches.filter((b) => b.id === targetId && !b.isMain && b.id !== 'main')
    }
    return branches
  }, [branches, isBranchManager, user?.assignedBranchId, activeBranchId])
  const allModules = useMemo(() => {
    const combined = [...(mainModules || []), ...(pinnedModules || [])]
    const base =
      combined.length > 0
        ? combined
        : [
            'Overview',
            'Products',
            'Sales',
            'Purchases',
            'Customers',
            'Suppliers',
            'Expenses',
            'Reports',
            'Documents',
            'Integrations',
            'Settings'
          ]
    const withBranches =
      !isBranchManager && !base.includes('Branches')
        ? base.includes('Settings')
          ? [
              ...base.slice(0, base.indexOf('Settings')),
              'Branches',
              ...base.slice(base.indexOf('Settings'))
            ]
          : [...base, 'Branches']
        : isBranchManager
        ? base.filter((m) => m !== 'Branches')
        : base
    return withBranches.includes('Training') ? withBranches : [...withBranches, 'Training']
  }, [mainModules, pinnedModules, isBranchManager])

  if (sidebarCollapsed) return null

  return (
    <>
      {/* Mobile Backdrop Overlay: Tapping outside closes the drawer */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/75 backdrop-blur-sm z-40 lg:hidden transition-opacity"
          onClick={() => setMobileSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Secondary Module Sidebar"
        className={`dashboard-sidebar exbos-glass-sidebar ${
          sidebarCompact ? 'dashboard-sidebar-compact' : ''
        } ${
          mobileSidebarOpen
            ? 'flex fixed inset-y-0 left-0 z-50 w-72 sm:w-80 shadow-2xl rounded-r-3xl rounded-l-none pb-28'
            : 'hidden lg:flex'
        } flex-col justify-between p-4 sm:p-5 overflow-y-auto transition-all`}
      >
        {/* COMPACT ICON MODE (When minimized/compacted like icon bar on desktop) */}
        {sidebarCompact ? (
          <div className="sidebar-compact-content flex flex-col items-center justify-between h-full w-full py-1">
            <div className="flex flex-col items-center gap-4 w-full">
              {/* Top Window Dot to Expand Back */}
              <div className="flex items-center justify-center gap-1.5 pb-2 border-b border-white/10 w-full">
                <button
                  type="button"
                  onClick={() => setSidebarCollapsed(true)}
                  title="Fully Close Sidebar"
                  aria-label="Close Sidebar"
                  className="exbos-mac-dot bg-rose-500/90 hover:bg-rose-400"
                />
                <button
                  type="button"
                  onClick={() => setSidebarCompact(false)}
                  title="Maximize / Restore Sidebar"
                  aria-label="Maximize Sidebar"
                  className="exbos-mac-dot bg-emerald-500/90 hover:bg-emerald-400"
                />
              </div>

              {/* Profile Avatar Badge */}
              <div
                title={`${activeOwnerName} · ${activeBusinessName}`}
                className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#1045CA] to-[#071544] border border-white/30 text-white font-orbitron font-extrabold text-xs flex items-center justify-center shrink-0 shadow-sm"
              >
                {activeInitials}
              </div>

              {/* Numbered Subpage Icon Pills */}
              <div className="flex flex-col items-center gap-2 w-full pt-2">
                {subPages.map((p, idx) => {
                  const isCurrent = activePage === p
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setActivePage(p)}
                      title={p}
                      aria-label={p}
                      className={`w-10 h-10 rounded-xl flex items-center justify-center text-xs font-bold transition-all cursor-pointer border ${
                        isCurrent
                          ? 'exbos-glass-pill-active border-white/40 text-white'
                          : 'bg-white/5 border-white/10 text-slate-300 hover:bg-white/15 hover:text-white'
                      }`}
                    >
                      0{idx + 1}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* Bottom Restore / Expand Button */}
            <div className="pt-3 border-t border-white/10 w-full flex justify-center">
              <button
                type="button"
                onClick={() => setSidebarCompact(false)}
                title="Maximize / Expand Sidebar"
                className="w-10 h-10 rounded-xl bg-white/10 hover:bg-white/20 text-[#9EDCFF] flex items-center justify-center cursor-pointer border border-white/15"
              >
                <PanelLeftOpen className="w-4 h-4" />
              </button>
            </div>
          </div>
        ) : (
          /* FULLY EXPANDED SIDEBAR CONTENT */
          <div className="sidebar-expanded-content space-y-5">
            {/* Window Dots & Top Business Profile Header */}
            <div className="pb-3 border-b border-white/15 space-y-3">
              <div className="flex items-center justify-between">
                <div className="exbos-mac-dots">
                  <button
                    type="button"
                    onClick={() => setSidebarCollapsed(true)}
                    title="Close Sidebar Fully"
                    aria-label="Close Sidebar"
                    className="exbos-mac-dot bg-rose-500/90 hover:bg-rose-400"
                  />
                  <button
                    type="button"
                    onClick={() => setSidebarCompact(true)}
                    title="Minimize to Compact Icons"
                    aria-label="Minimize to Icons"
                    className="exbos-mac-dot bg-amber-500/90 hover:bg-amber-400"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSidebarCollapsed(false)
                      setSidebarCompact(false)
                    }}
                    title="Maximize"
                    aria-label="Maximize Sidebar"
                    className="exbos-mac-dot bg-emerald-500/90 hover:bg-emerald-400"
                  />
                </div>
                {mobileSidebarOpen && (
                  <button
                    type="button"
                    onClick={() => setMobileSidebarOpen(false)}
                    aria-label="Close navigation drawer"
                    className="lg:hidden p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white cursor-pointer border border-white/10 transition-all"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-[#1045CA] to-[#071544] border border-white/30 text-white font-orbitron font-extrabold text-xs flex items-center justify-center shrink-0 shadow-sm">
                  {activeInitials}
                </div>
                <div className="min-w-0 flex-1">
                  <strong className="block font-orbitron text-xs font-bold text-white truncate">
                    {activeOwnerName}
                  </strong>
                  <span className="block text-[11px] text-[#9EDCFF]/80 truncate">
                    {activeBusinessName}
                  </span>
                </div>
              </div>

              {/* Active Business Architecture Switcher (Multi-Architecture on Silver/Gold/Platinum) */}
              <div className="px-3 py-2 rounded-xl bg-white/10 border border-white/20 space-y-1.5">
                <div className="flex items-center justify-between gap-1.5">
                  <span className="block text-[9px] font-orbitron uppercase tracking-wider text-[#9EDCFF]/75">
                    Business Architecture
                  </span>
                  <div className="flex items-center gap-1.5">
                    {!isBranchManager && (
                      <button
                        type="button"
                        onClick={() => {
                          handleModuleClick && handleModuleClick('Settings')
                          setMobileSidebarOpen && setMobileSidebarOpen(false)
                        }}
                        className="text-[9px] font-bold text-[#9EDCFF] hover:text-white hover:underline cursor-pointer bg-transparent border-0 p-0"
                        title="Add or manage your business types in Settings"
                      >
                        {enabledArchList.length > 1 ? 'Manage' : '+ Add'}
                      </button>
                    )}
                    <span className="px-2 py-0.5 rounded-full bg-[#218DFF]/20 border border-[#218DFF]/40 text-[9px] font-bold text-[#9EDCFF] uppercase">
                      {isBranchManager ? 'Locked' : enabledArchList.length > 1 ? `${enabledArchList.length}` : 'Active'}
                    </span>
                  </div>
                </div>
                {!isBranchManager && enabledArchList.length > 1 ? (
                  <div className="space-y-1 max-h-28 overflow-y-auto pr-0.5">
                    {enabledArchList.map((arch) => {
                      const isSel = arch.id === currentArch.id
                      return (
                        <button
                          key={arch.id}
                          type="button"
                          onClick={() => {
                            if (!isSel && onSwitchArch) onSwitchArch(arch.id)
                            setMobileSidebarOpen && setMobileSidebarOpen(false)
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center justify-between gap-1.5 cursor-pointer transition-all ${
                            isSel
                              ? 'bg-[#218DFF]/25 border border-[#9EDCFF]/50 text-white'
                              : 'bg-transparent border border-transparent text-slate-300 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          <span className="truncate">
                            {arch.number} · {arch.name}
                          </span>
                          {isSel && (
                            <span className="text-[8px] font-orbitron uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 shrink-0">
                              Active
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <strong className="block text-xs font-bold text-white truncate">
                    {currentArch.number} · {currentArch.name}
                  </strong>
                )}
              </div>

              {/* Branch Navigation Switcher (Main HQ + Branches created in Settings) */}
              <div className="px-3 py-2 rounded-xl bg-white/5 border border-white/15 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-[9px] font-orbitron uppercase tracking-wider text-[#9EDCFF]/75 flex items-center gap-1">
                    <GitBranch className="w-3 h-3 text-[#218DFF]" />
                    <span>{isBranchManager ? 'Assigned Branch' : 'Branch'}</span>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {!isBranchManager && (
                      <button
                        type="button"
                        onClick={() => {
                          handleModuleClick && handleModuleClick('Branches')
                          setMobileSidebarOpen && setMobileSidebarOpen(false)
                        }}
                        className="text-[9px] font-bold text-[#9EDCFF] hover:text-white hover:underline cursor-pointer bg-transparent border-0 p-0"
                        title="Open Branches & Stock Transfers"
                      >
                        Manage
                      </button>
                    )}
                    <span className="text-[9px] font-mono text-slate-300">
                      {isBranchManager ? 'Locked' : Math.max(1, visibleBranches.length)}
                    </span>
                  </div>
                </div>
                {visibleBranches.length > 0 ? (
                  <div className="space-y-1 max-h-28 overflow-y-auto pr-0.5">
                    {visibleBranches.map((b) => {
                      const isSel = b.id === activeBranchId
                      const isMainLocked = Boolean(
                        b.isMain && activeBranchId !== 'main' && activeBranch?.requirePinForMainSwitch !== false
                      )
                      return (
                        <button
                          key={b.id}
                          type="button"
                          onClick={() => {
                            setSwitchError('')
                            setOwnerSecret('')
                            switchBranch && switchBranch(b.id)
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded-lg text-[11px] font-semibold flex items-center justify-between gap-1.5 cursor-pointer transition-all ${
                            isSel
                              ? 'bg-[#218DFF]/25 border border-[#9EDCFF]/50 text-white'
                              : 'bg-transparent border border-transparent text-slate-300 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          <span className="truncate">{b.name}</span>
                          <span className="flex items-center gap-1 shrink-0">
                            {b.status === 'Frozen' && (
                              <span className="text-[8px] font-orbitron uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/30">
                                Frozen
                              </span>
                            )}
                            {isBranchManager && (
                              <span className="text-[8px] font-orbitron uppercase px-1.5 py-0.5 rounded bg-[#218DFF]/20 text-[#9EDCFF] flex items-center gap-0.5">
                                <Lock className="w-2.5 h-2.5" />
                                <span>Branch</span>
                              </span>
                            )}
                            {b.isMain && (
                              <span className="text-[8px] font-orbitron uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 flex items-center gap-0.5 shrink-0">
                                {isMainLocked && <Lock className="w-2.5 h-2.5" />}
                                <span>HQ</span>
                              </span>
                            )}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                ) : (
                  <div className="text-[11px] font-semibold text-white truncate">
                    {activeBranch?.name || `${activeBusinessName} (Main HQ)`}
                  </div>
                )}
              </div>
            </div>

            {/* ALL BUSINESS NAVIGATION MODULES (MOBILE-ONLY: For mobile users opening drawer via "More") */}
            <div className="space-y-1 lg:hidden">
              <div className="text-[10px] font-orbitron uppercase tracking-widest text-[#9EDCFF]/75 px-2 pb-1 font-bold flex items-center justify-between">
                <span>Business Modules</span>
                <span className="text-[9px] text-slate-400 font-sans normal-case font-normal">
                  {allModules.length} Modules
                </span>
              </div>
              <div className="grid grid-cols-1 gap-1">
                {allModules.map((mod) => {
                  const Icon = MODULE_ICONS[mod] || LayoutDashboard
                  const isCurrentMod = activeModule === mod
                  const displayName =
                    mod === 'Documents'
                      ? 'Document Sharing'
                      : mod === 'Purchases'
                      ? 'Purchases'
                      : mod === 'Customers'
                      ? 'Customers'
                      : mod === 'Suppliers'
                      ? 'Suppliers'
                      : mod === 'Expenses'
                      ? 'Expenses'
                      : mod === 'Reports'
                      ? 'Reports'
                      : mod === 'Settings'
                      ? 'Settings'
                      : mod === 'Integrations'
                      ? 'Integrations'
                      : mod === 'Training'
                      ? 'Staff Training'
                      : mod
                  return (
                    <button
                      key={mod}
                      type="button"
                      onClick={() => {
                        if (handleModuleClick) {
                          handleModuleClick(mod)
                        }
                      }}
                      className={`w-full text-left px-3 py-2 rounded-xl text-xs flex items-center justify-between transition-all duration-150 cursor-pointer border ${
                        isCurrentMod
                          ? 'exbos-glass-pill-active border-white/30 text-white font-bold shadow-sm'
                          : 'bg-white/5 border-white/5 text-slate-300 hover:bg-white/10 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 truncate">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            isCurrentMod ? 'text-[#9EDCFF]' : 'text-slate-400'
                          }`}
                        />
                        <span className="truncate">{displayName}</span>
                      </div>
                      {isCurrentMod && (
                        <span className="w-1.5 h-1.5 rounded-full bg-[#218DFF] shadow-[0_0_8px_#218DFF] shrink-0" />
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            {/* SUBPAGES NAVIGATION GROUP */}
            <div className="space-y-1 pt-2 lg:pt-0 border-t border-white/10 lg:border-t-0">
              <div className="text-[10px] font-orbitron uppercase tracking-widest text-[#9EDCFF]/75 px-2 pb-1.5 font-bold">
                {activeModule === 'Documents' ? 'Documents & Sharing' : activeModule} Modules
              </div>
              {subPages.map((p, idx) => {
                const isCurrent = activePage === p
                const itemNumber = String(idx + 1).padStart(2, '0')
                const isAlert =
                  p.includes('Alert') ||
                  p.includes('Low Stock') ||
                  p.includes('Unpaid') ||
                  p.includes('Outstanding') ||
                  p.includes('Amounts Owed') ||
                  p.includes('Waste') ||
                  p.includes('Survival') ||
                  p.includes('Dead Stock') ||
                  p.includes('Upcoming')
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => {
                      setActivePage(p)
                      setMobileSidebarOpen(false)
                    }}
                    className={`w-full text-left px-3.5 py-2 rounded-xl text-xs flex items-center justify-between transition-all duration-150 active:scale-[0.99] cursor-pointer border ${
                      isCurrent
                        ? 'exbos-glass-pill-active border-white/30 text-white font-semibold'
                        : 'bg-transparent border-transparent text-slate-300 hover:bg-white/10 hover:text-white'
                    }`}
                  >
                    <span className="truncate flex items-center gap-2">
                      <span className="truncate">{p}</span>
                      {isAlert && (
                        <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse shrink-0" />
                      )}
                    </span>
                    <span
                      className={`text-[10px] font-mono tabular-nums font-bold px-2 py-0.5 rounded-full shrink-0 ${
                        isCurrent
                          ? 'bg-white/25 text-white'
                          : isAlert
                          ? 'bg-rose-500/20 text-rose-300 border border-rose-500/40'
                          : 'bg-white/10 text-[#9EDCFF]'
                      }`}
                    >
                      {itemNumber}
                    </span>
                  </button>
                )
              })}
            </div>

            {/* Bottom Sidebar Footer with Mobile Theme Switch & Logout */}
            <div className="pt-3 border-t border-white/15 space-y-3">
              <div className="flex items-center justify-between lg:hidden">
                {toggleTheme && (
                  <button
                    type="button"
                    onClick={toggleTheme}
                    className="px-3 py-1.5 rounded-xl bg-white/10 text-xs text-[#9EDCFF] flex items-center gap-1.5 border border-white/10 cursor-pointer"
                  >
                    {theme === 'dark' ? (
                      <Sun className="w-3.5 h-3.5" />
                    ) : (
                      <Moon className="w-3.5 h-3.5" />
                    )}
                    <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
                  </button>
                )}
                {onLogout && (
                  <button
                    type="button"
                    onClick={onLogout}
                    className="px-3 py-1.5 rounded-xl bg-rose-500/15 text-xs text-rose-300 flex items-center gap-1.5 border border-rose-500/30 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Logout</span>
                  </button>
                )}
              </div>
              <div className="text-[10px] text-center text-slate-400 font-bold">
                <span className="font-pylarix text-[#9EDCFF]">EXCELLENCE BOS</span>
              </div>
            </div>
          </div>
        )}
      </aside>

      {/* Main HQ Owner Security Gate Modal when switching from a sub-branch into Main HQ */}
      {pendingBranchSwitchId && (
        <div className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#218DFF]/50 bg-[#051238] p-6 shadow-2xl space-y-4 text-white">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-xl bg-[#218DFF]/20 border border-[#9EDCFF]/40 flex items-center justify-center text-[#9EDCFF]">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h4 className="font-orbitron text-sm sm:text-base font-bold text-white">
                    Main HQ Security Lock
                  </h4>
                  <p className="text-xs text-slate-300">
                    Sub-branches cannot directly enter Main HQ without Business Owner authorization.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSwitchError('')
                  setOwnerSecret('')
                  cancelPendingBranchSwitch && cancelPendingBranchSwitch()
                }}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault()
                setSwitchError('')
                setVerifyingSwitch(true)
                try {
                  const res = await confirmOwnerBranchSwitch(ownerSecret)
                  if (!res?.ok) {
                    setSwitchError(res?.error || 'Invalid Owner password or security PIN.')
                  } else {
                    setOwnerSecret('')
                  }
                } finally {
                  setVerifyingSwitch(false)
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Enter Owner Password or Branch Security PIN *
                </label>
                <input
                  type="password"
                  required
                  autoFocus
                  value={ownerSecret}
                  onChange={(e) => setOwnerSecret(e.target.value)}
                  placeholder="Owner password or 4-digit PIN"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 border border-[#218DFF]/50 text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#9EDCFF]"
                />
              </div>

              {switchError && (
                <div className="p-2.5 rounded-xl bg-rose-500/20 border border-rose-500/40 text-xs text-rose-200 font-semibold">
                  {switchError}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setSwitchError('')
                    setOwnerSecret('')
                    cancelPendingBranchSwitch && cancelPendingBranchSwitch()
                  }}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-slate-200 cursor-pointer"
                >
                  Stay in {activeBranch?.name || 'Sub-Branch'}
                </button>
                <button
                  type="submit"
                  disabled={verifyingSwitch || !ownerSecret.trim()}
                  className="btn-sapphire-clean px-4 py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  {verifyingSwitch ? 'Verifying...' : 'Unlock Main HQ'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  )
}
