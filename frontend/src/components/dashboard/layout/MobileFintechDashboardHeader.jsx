import React, { useState, useMemo, useEffect } from 'react'
import {
  Bell,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Sliders,
  CheckCircle2,
  TrendingUp,
  Package,
  ShoppingCart,
  CreditCard,
  Building2,
  Wallet,
  BarChart3,
  User as UserIcon,
  LogOut,
  X,
  Pause,
  Minus,
  Check,
  Users,
  Truck,
  FileText,
  Settings,
  AlertCircle,
  GitBranch,
  Layers
} from 'lucide-react'
import { OPTIMIZED_IMAGES } from '../../../assets/optimized/imageManifest'
const exbosLogo = OPTIMIZED_IMAGES.exbosLogo.small
import { formatRWF } from '../../../utils/currencyWords'
import AnimatedNumber from '../../common/AnimatedNumber'
import { useExbos } from '../../../context/ExbosContext'
import { OVERVIEW_PERIOD_OPTIONS } from '../hooks/useLiveDashboardData'
import TradeSelectionModal from '../make-and-sell/modals/TradeSelectionModal'
import { TRADE_PRESETS } from '../make-and-sell/data/tradePresets'

export default function MobileFintechDashboardHeader({
  user,
  currentArch = {},
  liveDashboardData = {},
  hideFinancials = false,
  setHideFinancials = () => {},
  navigateToModulePage = () => {},
  handleModuleClick = () => {},
  notifOpen = false,
  setNotifOpen = () => {},
  activeBusinessAlerts = [],
  onOpenCustomize = () => {},
  onLogout = () => {},
  overviewPeriod = 'This month',
  setOverviewPeriod = () => {},
  overviewCustomStart = '',
  setOverviewCustomStart = () => {},
  overviewCustomEnd = '',
  setOverviewCustomEnd = () => {}
}) {
  const [selectedMetric, setSelectedMetric] = useState('netProfit')
  const [userDropdownOpen, setUserDropdownOpen] = useState(false)
  const [craftModalOpen, setCraftModalOpen] = useState(false)
  const { makeSellTrade, applyMakeSellTrade } = useExbos?.() || {}
  const currentCraft = TRADE_PRESETS[makeSellTrade] || TRADE_PRESETS.tailoring
  const [userStatus, setUserStatus] = useState(() => {
    try {
      return localStorage.getItem('exbos_user_status') || 'Online'
    } catch {
      return 'Online'
    }
  })

  const userName = user?.name || 'Mugisha Leobeni'
  // Get first name for "Hi, Leobeni" greeting
  const firstName = userName.split(' ').filter(Boolean)[1] || userName.split(' ').filter(Boolean)[0] || 'Leobeni'
  const userInitials = userName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('') || 'LM'

  const metricsTabs = [
    {
      id: 'netProfit',
      label: 'My Profit',
      shortLabel: 'Profit',
      helper: 'Your Profit Left After Buying Cost & Expenses',
      amount: liveDashboardData.netProfit ?? 0
    },
    {
      id: 'revenue',
      label: 'Total Sales',
      shortLabel: 'Sales',
      helper: 'All Money Earned from Customer Sales',
      amount: liveDashboardData.totalSales ?? 0
    },
    {
      id: 'expenses',
      label: 'Expenses',
      shortLabel: 'Expenses',
      helper: 'Money Spent on Bills, Salaries & Daily Costs',
      amount: liveDashboardData.totalExpenses ?? 0
    },
    {
      id: 'stock',
      label: 'Stock Value',
      shortLabel: 'Stock',
      helper: 'Value of Unsold Products Sitting in Stock',
      amount: liveDashboardData.stockValue ?? 0
    }
  ]

  const activeMetricObj =
    metricsTabs.find((m) => m.id === selectedMetric) || metricsTabs[0]

  const handleSelectStatus = (status) => {
    setUserStatus(status)
    try {
      localStorage.setItem('exbos_user_status', status)
    } catch (e) {}
  }

  const archId = currentArch?.id || 'buy-and-sell'

  const resolveProductTarget = () => {
    if (archId === 'make-and-sell') return { mod: 'Stock', page: 'Finished Goods', label: 'New Product' }
    if (archId === 'hybrid') return { mod: 'Products & Stock', page: 'All Products', label: 'New Product' }
    if (archId === 'services') return { mod: 'Services', page: 'Service Catalogue', label: 'New Service' }
    if (archId === 'agriculture') return { mod: 'Livestock', page: 'Animal Register', label: 'New Animal' }
    if (archId === 'food-and-hospitality') return { mod: 'Restaurant & Bar', page: 'Menu Items', label: 'New Menu Item' }
    return { mod: 'Products', page: 'All Products', label: 'New Product' }
  }

  const resolveSaleTarget = () => {
    if (archId === 'services') return { mod: 'Jobs & Bookings', page: 'All Jobs', label: 'New Job' }
    if (archId === 'agriculture') return { mod: 'Sales', page: 'Farm Sales', label: 'New Sale' }
    if (archId === 'food-and-hospitality') return { mod: 'Restaurant & Bar', page: 'Orders & Kitchen Queue', label: 'New Order' }
    return { mod: 'Sales', page: 'All Sales', label: 'New Sale' }
  }

  const prodTarget = resolveProductTarget()
  const saleTarget = resolveSaleTarget()

  const allQuickLinks = useMemo(
    () => [
      {
        id: 'sale',
        label: saleTarget.label,
        icon: ShoppingCart,
        action: () => navigateToModulePage(saleTarget.mod, saleTarget.page, { action: 'create' })
      },
      {
        id: 'product',
        label: prodTarget.label,
        icon: Package,
        action: () => navigateToModulePage(prodTarget.mod, prodTarget.page, { action: 'create' })
      },
      {
        id: 'purchase',
        label: 'New Purchase',
        icon: CreditCard,
        action: () =>
          navigateToModulePage(
            'Purchases',
            archId === 'agriculture' ? 'Feed & Input Orders' : 'All Purchases',
            { action: 'create' }
          )
      },
      {
        id: 'expense',
        label: 'New Expense',
        icon: Wallet,
        action: () => navigateToModulePage('Expenses', 'All Expenses', { action: 'create' })
      },
      {
        id: 'where-money',
        label: 'Where Is Money',
        icon: Building2,
        action: () => navigateToModulePage('Overview', 'Where Is My Money')
      },
      {
        id: 'reports',
        label: 'Profit & Loss',
        icon: BarChart3,
        action: () => navigateToModulePage('Reports', 'Profit & Loss')
      },
      {
        id: 'customers',
        label: 'Customers',
        icon: Users,
        action: () => navigateToModulePage('Customers', 'Customer Directory')
      },
      {
        id: 'unpaid',
        label: 'Unpaid Debts',
        icon: AlertCircle,
        action: () => navigateToModulePage('Customers', 'Unpaid Balances')
      },
      {
        id: 'suppliers',
        label: 'Suppliers',
        icon: Truck,
        action: () => navigateToModulePage('Suppliers', 'All Suppliers')
      },
      {
        id: 'stock',
        label: 'Live Stock',
        icon: Layers,
        action: () => navigateToModulePage(prodTarget.mod, prodTarget.page)
      },
      {
        id: 'documents',
        label: 'Invoices & Docs',
        icon: FileText,
        action: () => navigateToModulePage('Documents', 'Invoices')
      },
      {
        id: 'branches',
        label: 'Branches',
        icon: GitBranch,
        action: () => navigateToModulePage('Settings', 'Branches & Locations')
      },
      {
        id: 'settings',
        label: 'Settings',
        icon: Settings,
        action: () => navigateToModulePage('Settings', 'Business Profile')
      }
    ],
    [archId, prodTarget.label, prodTarget.mod, prodTarget.page, saleTarget.label, saleTarget.mod, saleTarget.page, navigateToModulePage]
  )

  const DEFAULT_QUICK_LINK_IDS = ['sale', 'product', 'purchase', 'expense', 'where-money', 'reports']
  const quickLinksStorageKey = `exbos_mobile_quick_links_${archId}`

  const [quickLinkCustomizeOpen, setQuickLinkCustomizeOpen] = useState(false)
  const [selectedQuickLinkIds, setSelectedQuickLinkIds] = useState(() => {
    try {
      const saved = localStorage.getItem(quickLinksStorageKey)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) return parsed
      }
    } catch (e) {}
    return DEFAULT_QUICK_LINK_IDS
  })

  // Keep selected quick links synced if architecture switches
  useEffect(() => {
    try {
      const saved = localStorage.getItem(quickLinksStorageKey)
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) {
          setSelectedQuickLinkIds(parsed)
          return
        }
      }
    } catch (e) {}
    setSelectedQuickLinkIds(DEFAULT_QUICK_LINK_IDS)
  }, [quickLinksStorageKey])

  const saveQuickLinkIds = (nextIds) => {
    setSelectedQuickLinkIds(nextIds)
    try {
      localStorage.setItem(quickLinksStorageKey, JSON.stringify(nextIds))
    } catch (e) {}
  }

  const toggleQuickLink = (id) => {
    if (selectedQuickLinkIds.includes(id)) {
      if (selectedQuickLinkIds.length <= 1) return // Keep at least 1 shortcut visible
      saveQuickLinkIds(selectedQuickLinkIds.filter((item) => item !== id))
    } else {
      saveQuickLinkIds([...selectedQuickLinkIds, id])
    }
  }

  const quickLinks = useMemo(() => {
    const picked = allQuickLinks.filter((item) => selectedQuickLinkIds.includes(item.id))
    return picked.length > 0 ? picked : allQuickLinks.slice(0, 6)
  }, [allQuickLinks, selectedQuickLinkIds])

  return (
    <div className="lg:hidden flex flex-col gap-4">
      {/* 1. Mobile Top Header (Matching Image 1 Top Bar) */}
      <div className="flex items-center justify-between pt-1">
        {/* Left: Avatar + "Hi, Leobeni" with Dropdown Trigger */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setUserDropdownOpen(!userDropdownOpen)}
            className="flex items-center gap-2.5 text-left cursor-pointer group"
          >
            <div className="w-10 h-10 rounded-full bg-gradient-to-br from-[#1045CA] to-[#071544] border-2 border-[#218DFF]/40 text-white font-orbitron font-extrabold text-xs flex items-center justify-center shadow-lg group-active:scale-95 transition-transform">
              {userInitials}
            </div>
            <div>
              <div className="flex items-center gap-1">
                <span className="text-sm font-bold text-white tracking-tight">
                  Hi, {firstName}
                </span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-slate-300 transition-transform ${
                    userDropdownOpen ? 'rotate-180 text-[#218DFF]' : ''
                  }`}
                />
              </div>
              <span className="text-[10px] text-[#9EDCFF] font-medium block">
                {currentArch?.name || 'Buy & Sell'}
              </span>
            </div>
          </button>

          {/* User Status / Account Dropdown Popover */}
          {userDropdownOpen && (
            <div className="absolute top-full left-0 mt-2 w-72 rounded-3xl bg-[#071544]/98 border border-[#218DFF]/40 shadow-2xl p-4 text-white z-50 backdrop-blur-2xl space-y-3 animate-in fade-in zoom-in-95 duration-150">
              <div className="flex items-center justify-between pb-2 border-b border-white/10">
                <span className="text-[10px] font-orbitron uppercase text-[#9EDCFF] font-bold">
                  Status &amp; Profile
                </span>
                <button
                  type="button"
                  onClick={() => setUserDropdownOpen(false)}
                  className="p-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { key: 'Online', color: 'text-emerald-400', bg: 'bg-emerald-500/20' },
                  { key: 'Idle', color: 'text-amber-400', bg: 'bg-amber-500/20' },
                  { key: 'Do Not Disturb', color: 'text-rose-400', bg: 'bg-rose-500/20' },
                  { key: 'Invisible', color: 'text-slate-400', bg: 'bg-slate-500/20' }
                ].map((st) => (
                  <button
                    key={st.key}
                    type="button"
                    onClick={() => {
                      handleSelectStatus(st.key)
                      setUserDropdownOpen(false)
                    }}
                    className={`p-2 rounded-xl border text-xs flex items-center justify-between cursor-pointer ${
                      userStatus === st.key
                        ? 'bg-[#163065] border-[#218DFF] text-white font-bold'
                        : 'bg-white/5 border-white/10 text-slate-300'
                    }`}
                  >
                    <span className="truncate">{st.key}</span>
                    {userStatus === st.key && (
                      <Check className="w-3 h-3 text-[#218DFF]" />
                    )}
                  </button>
                ))}
              </div>

              <div className="pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => {
                    setUserDropdownOpen(false)
                    if (onLogout) onLogout()
                  }}
                  className="w-full py-2 px-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right: Notification Bell + ExBOS Brand Logo (Matching Image 1) */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              setNotifOpen(!notifOpen)
            }}
            className="w-10 h-10 rounded-2xl bg-white/10 border border-white/20 text-[#9EDCFF] hover:text-white flex items-center justify-center relative cursor-pointer active:scale-95 transition-all shadow-md"
            title="Notifications"
            aria-label="Open notifications"
          >
            <Bell className="w-4 h-4 text-white" />
            {activeBusinessAlerts.length > 0 ? (
              <span className="min-w-[16px] h-[16px] px-1 rounded-full bg-amber-400 text-slate-950 font-orbitron font-black text-[9px] flex items-center justify-center absolute -top-1 -right-1 ring-2 ring-[#071544] shadow">
                {activeBusinessAlerts.length}
              </span>
            ) : (
              <span className="w-2.5 h-2.5 rounded-full absolute top-2 right-2 ring-2 ring-[#071544] bg-emerald-400/90 shadow-sm" />
            )}
          </button>

          <div className="h-10 px-2.5 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center shadow-md">
            <img
              src={exbosLogo}
              alt="ExBOS"
              className="h-6 w-auto object-contain"
            />
          </div>
        </div>
      </div>

      {/* 2. Hero Account Card (Matching Image 1 & 2 in Liquid Sapphire) */}
      <div className="rounded-3xl p-5 sm:p-6 bg-gradient-to-b from-[#0F285D]/95 via-[#0B1E48]/95 to-[#071536] border border-[#218DFF]/35 shadow-2xl relative overflow-hidden space-y-4">
        {/* Glow corner ambient */}
        <div className="absolute top-0 right-0 w-36 h-36 bg-[#218DFF]/15 rounded-full blur-3xl pointer-events-none" />

        {/* Card Header: Business Account Type */}
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <span className="text-xs sm:text-sm font-bold text-white block truncate">
              {user?.businessName || currentArch?.name || 'Operating Account'}
            </span>
            {user?.businessName && currentArch?.name && (
              <span className="text-[11px] text-slate-300 block mt-0.5 truncate">
                {currentArch.name}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {currentArch?.id === 'make-and-sell' && (
              <button
                type="button"
                onClick={() => setCraftModalOpen(true)}
                className="px-2.5 py-1 rounded-full bg-[#218DFF]/20 hover:bg-[#218DFF]/30 border border-[#218DFF]/40 text-[10px] font-bold text-[#9EDCFF] flex items-center gap-1 cursor-pointer transition-all active:scale-95"
                title="Change Workshop Craft & Preset"
              >
                <span className="truncate max-w-[110px]">{currentCraft.name}</span>
                <ChevronDown className="w-3 h-3 text-[#9EDCFF] shrink-0" />
              </button>
            )}
            <span className="px-2.5 py-1 rounded-full bg-[#132A58] border border-[#234C9A]/60 text-[10px] font-orbitron uppercase text-[#9EDCFF] font-bold shrink-0">
              Active
            </span>
          </div>
        </div>

        {/* 7-Option Period Pill Bar (Today | This week | This month | 3 months | 6 months | 12 months | Custom) */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-[#03091E]/90 border border-white/10">
            {OVERVIEW_PERIOD_OPTIONS.map((periodOpt) => {
              const isPeriodActive = overviewPeriod === periodOpt
              return (
                <button
                  key={periodOpt}
                  type="button"
                  onClick={() => setOverviewPeriod(periodOpt)}
                  className={`flex-1 min-w-[70px] py-1.5 px-2 rounded-xl text-[10px] font-bold transition-all cursor-pointer text-center whitespace-nowrap ${
                    isPeriodActive
                      ? 'bg-white/15 text-white border border-white/25 shadow-sm'
                      : 'text-slate-400 hover:text-white border border-transparent'
                  }`}
                >
                  {periodOpt}
                </button>
              )
            })}
          </div>

          {overviewPeriod === 'Custom' && (
            <div className="grid grid-cols-2 gap-2 p-2.5 rounded-2xl bg-[#03091E]/90 border border-[#218DFF]/30 text-[11px]">
              <div>
                <label className="text-[10px] text-slate-400 font-bold block mb-1">From Date</label>
                <input
                  type="date"
                  value={overviewCustomStart}
                  onChange={(e) => setOverviewCustomStart(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-[#071536] border border-white/15 text-white text-[11px] font-mono"
                />
              </div>
              <div>
                <label className="text-[10px] text-slate-400 font-bold block mb-1">To Date</label>
                <input
                  type="date"
                  value={overviewCustomEnd}
                  onChange={(e) => setOverviewCustomEnd(e.target.value)}
                  className="w-full px-2.5 py-1.5 rounded-xl bg-[#071536] border border-white/15 text-white text-[11px] font-mono"
                />
              </div>
            </div>
          )}
        </div>

        {/* Segmented Control Pill (Profit | Sales | Expenses | Stock) */}
        <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl bg-[#040C26]/80 border border-white/10">
          {metricsTabs.map((tab) => {
            const isTabActive = tab.id === selectedMetric
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSelectedMetric(tab.id)}
                className={`py-1.5 px-0.5 text-[10px] sm:text-[11px] font-bold rounded-xl transition-all cursor-pointer text-center truncate ${
                  isTabActive
                    ? 'bg-[#218DFF] text-white shadow-md'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                <span className="hidden sm:inline">{tab.label}</span>
                <span className="sm:hidden">{tab.shortLabel || tab.label}</span>
              </button>
            )
          })}
        </div>

        {/* Inner Balance Pill with Plain-Language Meaning + Amber Eye Toggle */}
        <div className="rounded-2xl px-3.5 py-3 sm:px-4 sm:py-3.5 bg-[#071536]/85 border border-white/15 flex items-center justify-between gap-3 shadow-inner">
          <div className="min-w-0 flex-1 overflow-hidden space-y-1">
            <span className="text-[10px] sm:text-[11px] font-semibold text-[#9EDCFF] block truncate">
              <span>{overviewPeriod}</span>
              <span> · </span>
              <span>{activeMetricObj.helper}</span>
            </span>
            <div className="flex items-baseline gap-2">
              <span className="text-[11px] sm:text-xs font-bold font-orbitron text-[#9EDCFF] uppercase tracking-wider shrink-0">
                RWF
              </span>
              <div className="font-orbitron text-lg sm:text-xl md:text-2xl font-extrabold text-white tracking-tight truncate whitespace-nowrap leading-none">
                {hideFinancials ? (
                  <span className="font-mono tracking-wider text-base sm:text-lg text-slate-300 select-none">
                    ••••••
                  </span>
                ) : (
                  <AnimatedNumber value={Number(activeMetricObj.amount || 0).toLocaleString()} />
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setHideFinancials(!hideFinancials)}
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0 cursor-pointer active:scale-95 transition-all"
            title={hideFinancials ? 'Show financial balances' : 'Hide financial balances'}
            aria-label={hideFinancials ? 'Show financial balances' : 'Hide financial balances'}
          >
            {hideFinancials ? (
              <EyeOff className="w-4 h-4 text-amber-400" />
            ) : (
              <Eye className="w-4 h-4 text-amber-400" />
            )}
          </button>
        </div>

        {/* Carousel Pagination Dots (Matching Image 2) */}
        <div className="flex items-center justify-center gap-1.5 pt-1">
          {metricsTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSelectedMetric(tab.id)}
              className={`h-1.5 rounded-full transition-all cursor-pointer ${
                tab.id === selectedMetric
                  ? 'w-6 bg-[#218DFF]'
                  : 'w-1.5 bg-white/20 hover:bg-white/40'
              }`}
              title={tab.label}
            />
          ))}
        </div>
      </div>

      {/* 3. QUICK LINKS Card (Matching Image 1 Exactly) */}
      <div className="rounded-3xl p-5 bg-[#071536]/90 border border-white/10 shadow-xl space-y-3.5">
        <div className="flex items-center justify-between">
          <span className="text-xs font-orbitron uppercase tracking-widest text-[#9EDCFF] font-bold">
            QUICK LINKS
          </span>
          <button
            type="button"
            onClick={() => setQuickLinkCustomizeOpen(true)}
            className="px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 border border-[#218DFF]/40 text-[#9EDCFF] hover:text-white text-xs font-bold cursor-pointer transition-all flex items-center gap-1.5"
          >
            <Sliders className="w-3 h-3 text-[#218DFF]" />
            <span>Customize</span>
          </button>
        </div>

        {/* Dynamic Grid of Customized Quick Action Buttons */}
        <div className="grid grid-cols-3 gap-2.5">
          {quickLinks.map((item) => {
            const Icon = item.icon
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.action}
                className="flex flex-col items-center justify-center p-3 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 hover:border-[#218DFF]/50 transition-all cursor-pointer group active:scale-95"
              >
                <div className="w-10 h-10 rounded-xl bg-[#163065] border border-[#234C9A]/70 text-[#218DFF] group-hover:text-white group-hover:scale-105 flex items-center justify-center shadow-inner transition-all mb-1.5">
                  <Icon className="w-5 h-5" />
                </div>
                <span className="text-[11px] font-bold text-white text-center line-clamp-1">
                  {item.label}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      {/* Mobile Quick Links Customizer Modal */}
      {quickLinkCustomizeOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#020617]/80 backdrop-blur-xl flex items-end sm:items-center justify-center p-3 sm:p-4"
          onClick={() => setQuickLinkCustomizeOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-gradient-to-b from-[#0B215E] via-[#071644] to-[#040C26] border-2 border-[#218DFF]/40 shadow-2xl p-5 space-y-4 max-h-[82vh] flex flex-col"
          >
            <div className="flex items-center justify-between border-b border-white/15 pb-3 shrink-0">
              <div>
                <h3 className="font-orbitron text-sm font-extrabold text-white tracking-tight">
                  Customize Quick Links
                </h3>
                <p className="text-[11px] text-[#9EDCFF]/80 mt-0.5">
                  Tap shortcuts to add or remove from your Quick Links ({selectedQuickLinkIds.length} active)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickLinkCustomizeOpen(false)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-slate-300 hover:text-white cursor-pointer border border-white/15"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => saveQuickLinkIds(allQuickLinks.map((q) => q.id))}
                className="flex-1 py-1.5 px-3 rounded-xl bg-[#218DFF]/20 hover:bg-[#218DFF]/30 border border-[#218DFF]/40 text-[11px] font-bold text-[#9EDCFF] cursor-pointer"
              >
                Select All ({allQuickLinks.length})
              </button>
              <button
                type="button"
                onClick={() => saveQuickLinkIds(DEFAULT_QUICK_LINK_IDS)}
                className="flex-1 py-1.5 px-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-bold text-slate-300 cursor-pointer"
              >
                Reset Defaults (6)
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 overflow-y-auto pr-1 flex-1">
              {allQuickLinks.map((item) => {
                const Icon = item.icon
                const active = selectedQuickLinkIds.includes(item.id)
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => toggleQuickLink(item.id)}
                    className={`p-3 rounded-2xl border flex items-center justify-between gap-2 text-left transition-all cursor-pointer active:scale-95 ${
                      active
                        ? 'bg-[#218DFF]/25 border-[#218DFF] text-white shadow-[0_4px_14px_rgba(33,141,255,0.2)]'
                        : 'bg-white/5 border-white/10 text-slate-400 hover:bg-white/10'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#9EDCFF]' : 'text-slate-400'}`} />
                      <span className="text-xs font-bold truncate">{item.label}</span>
                    </div>
                    <div
                      className={`w-4 h-4 rounded-full flex items-center justify-center shrink-0 border ${
                        active ? 'bg-[#218DFF] border-[#9EDCFF] text-white' : 'border-white/25'
                      }`}
                    >
                      {active && <Check className="w-2.5 h-2.5" />}
                    </div>
                  </button>
                )
              })}
            </div>

            <div className="pt-2 border-t border-white/10 flex items-center justify-between gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setQuickLinkCustomizeOpen(false)
                  if (onOpenCustomize) onOpenCustomize()
                }}
                className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-[11px] font-bold text-[#9EDCFF] cursor-pointer"
              >
                Overview Cards...
              </button>
              <button
                type="button"
                onClick={() => setQuickLinkCustomizeOpen(false)}
                className="px-5 py-2 rounded-xl bg-[#218DFF] hover:bg-[#1a7ae0] text-xs font-bold text-white cursor-pointer shadow-lg"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Workshop Craft Selection Modal for Mobile */}
      {currentArch?.id === 'make-and-sell' && (
        <TradeSelectionModal
          isOpen={craftModalOpen}
          onClose={() => setCraftModalOpen(false)}
          currentTradeId={makeSellTrade}
          onSelectTrade={(newTradeId) => {
            if (applyMakeSellTrade) applyMakeSellTrade(newTradeId)
            setCraftModalOpen(false)
          }}
          isFirstTimePrompt={false}
        />
      )}
    </div>
  )
}

