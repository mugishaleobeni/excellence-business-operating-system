import React, { useState, useEffect, useCallback, useRef } from 'react'
import {
  Database,
  Download,
  Upload,
  RotateCcw,
  Trash2,
  ShieldCheck,
  RefreshCw,
  HardDrive
} from 'lucide-react'
import { apiClient } from '../../../utils/apiClient'
import { useExbos } from '../../../context/ExbosContext'

function formatBytes(bytes) {
  const n = Number(bytes || 0)
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / (1024 * 1024)).toFixed(2)} MB`
}

export default function DataBackupCard({ addToast }) {
  const { isBranchManager } = useExbos()
  const [backups, setBackups] = useState([])
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [restoringId, setRestoringId] = useState('')
  const [confirmRestore, setConfirmRestore] = useState(null)
  const fileInputRef = useRef(null)

  const loadBackups = useCallback(async () => {
    if (isBranchManager) return
    setLoading(true)
    const res = await apiClient.listBackups()
    if (res?.ok && Array.isArray(res.data?.data?.backups)) {
      setBackups(res.data.data.backups)
    }
    setLoading(false)
  }, [isBranchManager])

  useEffect(() => {
    loadBackups()
  }, [loadBackups])

  if (isBranchManager) return null

  const triggerJsonDownload = (filename, payloadObj) => {
    const blob = new Blob([JSON.stringify(payloadObj, null, 2)], {
      type: 'application/json;charset=utf-8'
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename || `exbos-backup-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1500)
  }

  const handleCreateBackup = async (andDownload = false) => {
    setCreating(true)
    const res = await apiClient.createBackup('')
    setCreating(false)
    if (!res?.ok) {
      addToast?.({
        type: 'error',
        title: 'Backup Failed',
        message: res?.error || 'Could not save backup right now.'
      })
      return
    }
    const created = res.data?.data
    addToast?.({
      type: 'success',
      title: 'Backup Saved',
      message: 'A full copy of your business data was saved safely.'
    })
    await loadBackups()
    if (andDownload && created?.id) {
      await handleDownloadBackup(created.id)
    }
  }

  const handleDownloadBackup = async (backupId) => {
    const res = await apiClient.downloadBackup(backupId)
    if (!res?.ok || !res.data?.data?.payload) {
      addToast?.({
        type: 'error',
        title: 'Download Failed',
        message: res?.error || 'Could not download backup file.'
      })
      return
    }
    triggerJsonDownload(res.data.data.filename, res.data.data.payload)
    addToast?.({
      type: 'success',
      title: 'Backup Downloaded',
      message: 'Keep this .json file safe on your phone, computer, or Google Drive.'
    })
  }

  const handleConfirmRestore = async () => {
    if (!confirmRestore) return
    const target = confirmRestore
    setConfirmRestore(null)
    setRestoringId(target.type === 'cloud' ? target.id : 'file')

    const res =
      target.type === 'cloud'
        ? await apiClient.restoreBackup(target.id)
        : await apiClient.restoreBackupFile(target.payload)

    setRestoringId('')
    if (!res?.ok) {
      addToast?.({
        type: 'error',
        title: 'Restore Failed',
        message: res?.error || 'Could not restore your business data.'
      })
      return
    }

    addToast?.({
      type: 'success',
      title: 'Data Restored Successfully',
      message:
        res.data?.message ||
        'Your business records were restored. Reloading workspace with your recovered data...'
    })
    setTimeout(() => {
      if (typeof window !== 'undefined') window.location.reload()
    }, 1200)
  }

  const handleFileChosen = (e) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'))
        if (!parsed?.data?.workspaces) {
          addToast?.({
            type: 'error',
            title: 'Invalid Backup File',
            message: 'Please choose a valid ExBOS .json backup file.'
          })
          return
        }
        setConfirmRestore({
          type: 'file',
          label: file.name,
          payload: parsed
        })
      } catch {
        addToast?.({
          type: 'error',
          title: 'Could Not Read File',
          message: 'That file is not a valid JSON backup.'
        })
      }
    }
    reader.readAsText(file)
  }

  const handleDeleteBackup = async (backupId) => {
    const res = await apiClient.deleteBackup(backupId)
    if (res?.ok) {
      setBackups((prev) => prev.filter((b) => b.id !== backupId))
      addToast?.({ type: 'info', title: 'Backup Removed', message: 'Old backup deleted.' })
    }
  }

  return (
    <div className="exbos-glass-card p-6 sm:p-8 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <span className="inline-flex items-center gap-1.5 text-xs font-orbitron uppercase font-bold text-emerald-300">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Free Data Protection · Auto Daily Backups</span>
          </span>
          <h3 className="font-orbitron text-lg sm:text-xl font-extrabold text-white mt-1">
            Data Backup &amp; 1-Click Restore
          </h3>
          <p className="text-xs text-slate-300 mt-0.5 max-w-2xl">
            ExBOS automatically saves a daily copy of your products, sales, expenses, branches, and bills. You can also download a backup file anytime to keep on your phone, computer, or Google Drive.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={creating}
            onClick={() => handleCreateBackup(false)}
            className="btn-sapphire-clean px-4 py-2 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Database className="w-3.5 h-3.5" />
            <span>{creating ? 'Saving...' : 'Back Up Now'}</span>
          </button>
          <button
            type="button"
            disabled={creating}
            onClick={() => handleCreateBackup(true)}
            className="px-3.5 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Download Backup (.json)</span>
          </button>
          <button
            type="button"
            disabled={Boolean(restoringId)}
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>Restore From File</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleFileChosen}
            className="hidden"
          />
        </div>
      </div>

      {/* Saved Cloud Backups List */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between text-xs">
          <span className="font-orbitron uppercase tracking-wider text-[#9EDCFF] font-bold flex items-center gap-1.5">
            <HardDrive className="w-3.5 h-3.5" />
            <span>Saved Cloud Backups ({backups.length} / 15)</span>
          </span>
          <button
            type="button"
            onClick={loadBackups}
            className="text-[11px] text-slate-300 hover:text-white flex items-center gap-1 cursor-pointer bg-transparent border-0"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {loading && backups.length === 0 ? (
          <div className="text-xs text-slate-400 py-4">Loading your saved backups...</div>
        ) : backups.length === 0 ? (
          <div className="text-xs text-slate-400 py-4">
            No backups yet. Click &ldquo;Back Up Now&rdquo; to save your first backup.
          </div>
        ) : (
          <div className="space-y-2">
            {backups.map((b) => {
              const counts = b.recordCounts || {}
              return (
                <div
                  key={b.id}
                  className="p-3.5 rounded-xl bg-[#03091F]/70 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-white">{b.label}</strong>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          b.source === 'auto_daily'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : b.source === 'pre_restore_safety'
                            ? 'bg-amber-500/20 text-amber-200'
                            : 'bg-[#218DFF]/20 text-[#9EDCFF]'
                        }`}
                      >
                        {b.source === 'auto_daily'
                          ? 'Auto Daily'
                          : b.source === 'pre_restore_safety'
                          ? 'Safety Copy'
                          : 'Manual'}
                      </span>
                      <span className="text-[11px] text-slate-400 font-mono">
                        {formatBytes(b.sizeBytes)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {String(b.createdAt || '').slice(0, 16).replace('T', ' ')} ·{' '}
                      {counts.products ?? 0} Products · {counts.sales ?? 0} Sales ·{' '}
                      {counts.branches ?? 0} Branches
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleDownloadBackup(b.id)}
                      className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <Download className="w-3 h-3" />
                      <span>Download</span>
                    </button>
                    <button
                      type="button"
                      disabled={restoringId === b.id}
                      onClick={() =>
                        setConfirmRestore({ type: 'cloud', id: b.id, label: b.label })
                      }
                      className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>{restoringId === b.id ? 'Restoring...' : 'Restore'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteBackup(b.id)}
                      className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 cursor-pointer"
                      title="Delete Backup"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {/* Restore Confirmation Dialog */}
      {confirmRestore && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-md"
          onClick={() => setConfirmRestore(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl bg-[#071544] border border-amber-400/40 p-6 text-white space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h4 className="font-orbitron text-base font-extrabold text-amber-200">
              Restore Business Data?
            </h4>
            <p className="text-xs text-slate-200 leading-relaxed">
              You are about to restore your business from{' '}
              <strong className="text-white">{confirmRestore.label}</strong>. Before changing anything, ExBOS will automatically save a safety copy of your current data so nothing is ever lost.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmRestore(null)}
                className="px-4 py-2 rounded-xl bg-white/10 text-slate-200 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmRestore}
                className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer"
              >
                Yes, Restore Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
