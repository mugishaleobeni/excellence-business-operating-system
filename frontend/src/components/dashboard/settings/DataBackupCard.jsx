import React, { useState, useEffect, useCallback } from 'react'
import { Trash2, RotateCcw, RefreshCw, ShieldCheck } from 'lucide-react'
import { apiClient } from '../../../utils/apiClient'
import { useExbos } from '../../../context/ExbosContext'

export default function DataBackupCard({ addToast }) {
  const { isBranchManager } = useExbos()
  const [items, setItems] = useState([])
  const [filter, setFilter] = useState('all')
  const [loading, setLoading] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [confirmEmpty, setConfirmEmpty] = useState(false)

  const loadTrash = useCallback(async () => {
    if (isBranchManager) return
    setLoading(true)
    const res = await apiClient.listTrashItems(filter === 'all' ? '' : filter)
    if (res?.ok && Array.isArray(res.data?.data?.items)) {
      setItems(res.data.data.items)
    }
    setLoading(false)
  }, [isBranchManager, filter])

  useEffect(() => {
    loadTrash()
  }, [loadTrash])

  if (isBranchManager) return null

  const handleUndoRestore = async (item) => {
    setBusyId(item.id)
    const res = await apiClient.restoreTrashItem(item.id)
    setBusyId('')
    if (!res?.ok) {
      addToast?.({
        type: 'error',
        title: 'Could Not Undo',
        message: res?.error || 'Please try again.'
      })
      return
    }
    setItems((prev) => prev.filter((x) => x.id !== item.id))
    addToast?.({
      type: 'success',
      title: item.actionType === 'deleted' ? 'Item Brought Back' : 'Change Undone',
      message: res.data?.message || `'${item.title}' is back in your business.`
    })
    setTimeout(() => {
      if (typeof window !== 'undefined') window.location.reload()
    }, 900)
  }

  const handleRemoveForever = async (itemId) => {
    setBusyId(itemId)
    const res = await apiClient.deleteTrashItemForever(itemId)
    setBusyId('')
    if (res?.ok) {
      setItems((prev) => prev.filter((x) => x.id !== itemId))
      addToast?.({
        type: 'info',
        title: 'Removed Forever',
        message: 'Item removed from Trash.'
      })
    }
  }

  const handleEmptyTrash = async () => {
    setConfirmEmpty(false)
    setBusyId('empty')
    const res = await apiClient.emptyTrash()
    setBusyId('')
    if (res?.ok) {
      setItems([])
      addToast?.({
        type: 'info',
        title: 'Trash Emptied',
        message: 'All items in Trash were removed.'
      })
    }
  }

  return (
    <div className="exbos-glass-card p-6 sm:p-8 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-orbitron uppercase font-bold text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Safe Data Protection · 1-Click Undo</span>
          </span>
          <h3 className="font-orbitron text-lg sm:text-xl font-extrabold text-white mt-1">
            Trash &amp; Undo (Bring Back Deleted Items)
          </h3>
          <p className="text-xs text-slate-300 mt-0.5 max-w-2xl">
            Deleted a product, sale, expense, or bill by mistake? Changed something you want back? Everything you delete or edit stays here so you can undo it in one click.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadTrash}
            className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          {items.length > 0 && (
            <button
              type="button"
              disabled={busyId === 'empty'}
              onClick={() => setConfirmEmpty(true)}
              className="px-3 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-rose-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Empty Trash</span>
            </button>
          )}
        </div>
      </div>

      {/* Simple Filter Pills */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {[
          { id: 'all', label: 'All Saved Actions' },
          { id: 'deleted', label: 'Deleted Items' },
          { id: 'edited', label: 'Recent Changes (Undo Edit)' }
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`px-3.5 py-1.5 rounded-xl font-bold transition cursor-pointer ${
              filter === tab.id
                ? 'bg-[#218DFF] text-white'
                : 'bg-white/10 text-slate-300 hover:text-white'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Trash Items List */}
      {loading && items.length === 0 ? (
        <div className="text-xs text-slate-400 py-6">Loading Trash...</div>
      ) : items.length === 0 ? (
        <div className="p-6 rounded-2xl bg-[#03091F]/60 border border-white/10 text-center space-y-1">
          <p className="text-sm font-bold text-white">Your Trash is empty</p>
          <p className="text-xs text-slate-400">
            Whenever you delete or edit a product, sale, expense, or monthly bill, it will appear here so you can undo it anytime.
          </p>
        </div>
      ) : (
        <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
          {items.map((item) => (
            <div
              key={item.id}
              className="p-3.5 rounded-xl bg-[#03091F]/75 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
            >
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-white text-sm">{item.title}</strong>
                  <span className="px-2 py-0.5 rounded-full bg-[#218DFF]/20 text-[#9EDCFF] text-[10px] font-bold">
                    {item.moduleLabel || item.moduleName}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      item.actionType === 'deleted'
                        ? 'bg-rose-500/20 text-rose-300'
                        : 'bg-amber-500/20 text-amber-200'
                    }`}
                  >
                    {item.actionType === 'deleted' ? 'Deleted' : 'Changed'}
                  </span>
                  {Number(item.amountRWF || 0) > 0 && (
                    <span className="font-orbitron text-[11px] text-emerald-300 font-bold">
                      {Number(item.amountRWF).toLocaleString()} RWF
                    </span>
                  )}
                </div>
                <div className="text-[11px] text-slate-400">
                  {String(item.createdAt || '').slice(0, 16).replace('T', ' ')}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => handleUndoRestore(item)}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>
                    {busyId === item.id
                      ? 'Working...'
                      : item.actionType === 'deleted'
                      ? 'Restore Item'
                      : 'Undo Change'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => handleRemoveForever(item.id)}
                  className="p-2 rounded-xl bg-white/5 hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 cursor-pointer"
                  title="Remove Forever"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Simple Empty Trash Confirmation */}
      {confirmEmpty && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md"
          onClick={() => setConfirmEmpty(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-[#071544] border border-rose-400/40 p-6 text-white space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="font-orbitron text-base font-extrabold text-rose-200">
              Empty Trash Forever?
            </h4>
            <p className="text-xs text-slate-200 leading-relaxed">
              This will permanently remove all {items.length} item(s) in Trash. You will not be able to undo them after this.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmEmpty(false)}
                className="px-4 py-2 rounded-xl bg-white/10 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleEmptyTrash}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-400 text-white text-xs font-bold cursor-pointer"
              >
                Yes, Empty Trash
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
