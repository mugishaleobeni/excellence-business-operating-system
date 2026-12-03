import React, { useState, useMemo } from 'react'
import { Search, Plus } from 'lucide-react'
import { formatRWF } from '../../../utils/currencyWords'

function parseExecutionTimestamp(raw) {
  if (!raw) return null
  if (raw instanceof Date) return Number.isNaN(raw.getTime()) ? null : { date: raw, hasTime: true }
  if (typeof raw === 'number') {
    const d = new Date(raw)
    return Number.isNaN(d.getTime()) ? null : { date: d, hasTime: true }
  }
  const str = String(raw).trim()
  if (!str) return null

  // Date-only format: YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [y, m, d] = str.split('-').map(Number)
    const parsed = new Date(y, m - 1, d)
    return Number.isNaN(parsed.getTime()) ? null : { date: parsed, hasTime: false }
  }

  // Legacy UTC string without timezone suffix: "YYYY-MM-DD HH:mm" or "YYYY-MM-DD HH:mm:ss"
  if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2})?$/.test(str)) {
    const isoUtc = `${str.replace(' ', 'T')}Z`
    const parsed = new Date(isoUtc)
    return Number.isNaN(parsed.getTime()) ? null : { date: parsed, hasTime: true }
  }

  const parsed = new Date(str)
  if (Number.isNaN(parsed.getTime())) return null
  return { date: parsed, hasTime: true }
}

function getExecutionDateInfo(row) {
  // Prefer timezone-aware backend/ISO timestamps first so local date & time are always exact
  const candidates = [
    row?.timestamp,
    row?.created_at,
    row?.createdAt,
    row?.updated_at,
    row?.updatedAt,
    row?.date
  ]
  for (const candidate of candidates) {
    const info = parseExecutionTimestamp(candidate)
    if (info) return info
  }
  return null
}

function formatExecutionDateTime(row) {
  const info = getExecutionDateInfo(row)
  if (!info) return '—'
  const { date, hasTime } = info
  try {
    const datePart = date.toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric'
    })
    if (!hasTime) return datePart
    const timePart = date.toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit'
    })
    return `${datePart}, ${timePart}`
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ')
  }
}

export default function RecentActivityTable({
  archTransactions = [],
  hideFinancials = false,
  onOpenWorkflowModal = () => {}
}) {
  const [activeTab, setActiveTab] = useState('workflows')
  const [searchQuery, setSearchQuery] = useState('')

  const filteredTransactions = useMemo(() => {
    const list = (Array.isArray(archTransactions) ? archTransactions : []).filter((tx) => {
      if (!searchQuery.trim()) return true
      const q = searchQuery.toLowerCase()
      const formattedDt = formatExecutionDateTime(tx).toLowerCase()
      return (
        (tx.title && String(tx.title).toLowerCase().includes(q)) ||
        (tx.category && String(tx.category?.name || tx.category).toLowerCase().includes(q)) ||
        (tx.account && String(tx.account).toLowerCase().includes(q)) ||
        formattedDt.includes(q)
      )
    })

    return [...list].sort((a, b) => {
      const ta = getExecutionDateInfo(a)?.date?.getTime() || 0
      const tb = getExecutionDateInfo(b)?.date?.getTime() || 0
      return tb - ta
    })
  }, [archTransactions, searchQuery])

  return (
    <div className="exbos-glass-card p-3 sm:p-6 space-y-3.5 sm:space-y-5 overflow-hidden">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 pb-3 sm:pb-4 border-b border-white/10">
        <div className="flex items-center justify-between sm:justify-start gap-3 sm:gap-6 min-w-0 overflow-x-auto no-scrollbar">
          <h3 className="font-orbitron text-sm sm:text-lg font-bold text-white shrink-0">
            Executions
          </h3>
          <div className="flex items-center gap-2.5 sm:gap-4 text-[11px] sm:text-xs font-semibold shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('workflows')}
              className={`pb-1 cursor-pointer bg-transparent border-0 transition-colors whitespace-nowrap ${
                activeTab === 'workflows'
                  ? 'text-white border-b-2 border-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Workflows
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('permissions')}
              className={`pb-1 cursor-pointer bg-transparent border-0 transition-colors whitespace-nowrap ${
                activeTab === 'permissions'
                  ? 'text-white border-b-2 border-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Permissions
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('logs')}
              className={`pb-1 cursor-pointer bg-transparent border-0 transition-colors whitespace-nowrap ${
                activeTab === 'logs'
                  ? 'text-white border-b-2 border-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Logs
            </button>
          </div>
        </div>

        <div className="relative w-full sm:w-auto">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search executions..."
            className="pl-8 pr-3 py-1.5 rounded-xl bg-white/10 border border-white/20 text-xs text-white placeholder-slate-400 focus:bg-white/20 focus:outline-none w-full sm:w-48 transition-all"
          />
        </div>
      </div>

      {/* Clean Frosted List / Live Workflow Canvas */}
      <div className="space-y-2 sm:space-y-3">
        {filteredTransactions.length === 0 ? (
          <div className="p-8 rounded-2xl bg-white/5 border border-white/10 text-center space-y-2">
            <button
              type="button"
              onClick={onOpenWorkflowModal}
              className="w-12 h-12 mx-auto rounded-2xl bg-white/10 hover:bg-white/20 flex items-center justify-center text-[#9EDCFF] cursor-pointer border border-white/15 transition-all"
            >
              <Plus className="w-6 h-6" />
            </button>
            <h4 className="text-sm font-bold text-white font-orbitron">
              No Workflows Executed Yet
            </h4>
            <p className="text-xs text-slate-400 max-w-sm mx-auto">
              Your production workspace is clean and ready. Click &quot;New Workflow / Transaction&quot; above to record your first sale, expense, or stock movement.
            </p>
          </div>
        ) : (
          filteredTransactions.slice(0, 6).map((row, idx) => {
            const isInflow = row.type === 'in' || row.type === 'INFLOW'
            const categoryLabel =
              (typeof row.category === 'object' ? row.category?.name : row.category) ||
              row.sourceModule ||
              'Transaction'
            const accountLabel = row.account || row.paymentMethod || 'Cash'
            const dateTimeLabel = formatExecutionDateTime(row)

            return (
              <div
                key={row.id || idx}
                className="p-2.5 sm:p-4 rounded-2xl bg-white/5 hover:bg-white/10 border border-white/10 flex items-center justify-between gap-2 sm:gap-4 transition-all min-w-0 overflow-hidden"
              >
                <div className="flex items-center gap-2 sm:gap-3 min-w-0 flex-1 overflow-hidden">
                  <div
                    className={`w-7 h-7 sm:w-9 sm:h-9 rounded-xl flex items-center justify-center font-bold text-[11px] sm:text-xs shrink-0 ${
                      isInflow
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    0{idx + 1}
                  </div>
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <strong className="block text-xs sm:text-sm font-semibold text-white truncate">
                      {row.title}
                    </strong>
                    <span className="text-[10px] sm:text-xs text-slate-400 block truncate">
                      {dateTimeLabel} · {categoryLabel} · via {accountLabel}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row items-end sm:items-center gap-1 sm:gap-3 shrink-0 text-right">
                  <span
                    className={`font-orbitron text-xs sm:text-sm font-bold whitespace-nowrap ${
                      isInflow ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    {isInflow ? '+' : '-'}
                    {formatRWF(row.amountRWF, hideFinancials)}
                  </span>
                  <span className="px-2 py-0.5 sm:px-3 sm:py-1 rounded-full bg-white/10 border border-white/15 text-[9px] sm:text-xs text-[#9EDCFF] font-medium shrink-0 whitespace-nowrap inline-flex items-center justify-center">
                    {row.status || 'Posted'}
                  </span>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}

