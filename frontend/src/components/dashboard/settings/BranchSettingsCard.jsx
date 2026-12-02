import React, { useState, useMemo, useEffect } from 'react'
import {
  GitBranch,
  Plus,
  Trash2,
  ArrowUpRight,
  MapPin,
  Pencil,
  UserPlus,
  UserCog,
  UserX,
  UserCheck,
  Copy,
  Check,
  X,
  KeyRound,
  Lock,
  Shield,
  Package
} from 'lucide-react'
import { useExbos } from '../../../context/ExbosContext'
import { exbosApi } from '../../../utils/apiClient'
import CustomSelect from '../../common/CustomSelect'
import BranchIntelligenceInspectorPanel from './BranchIntelligenceInspectorPanel'

export default function BranchSettingsCard({ activeArchId = 'buy-and-sell', currentArch = {}, activePage = 'All Branches' }) {
  const {
    branches = [],
    activeBranchId = 'main',
    activeBranch,
    isBranchManager,
    allWorkspaces = {},
    createBranch,
    updateBranch,
    assignBranchManager,
    updateBranchManager,
    setBranchManagerStatus,
    deleteBranchManager,
    createBranchManagerInvite,
    transferBranchStock,
    deleteBranch,
    switchBranch,
    addToast
  } = useExbos()

  const [branchName, setBranchName] = useState('')
  const [branchLocation, setBranchLocation] = useState('')
  const [creating, setCreating] = useState(false)
  const [activeManagementTab, setActiveManagementTab] = useState(
    activePage === 'Branch Intelligence' ? 'intelligence' : 'manage'
  ) // 'manage' | 'intelligence'

  useEffect(() => {
    if (activePage === 'Branch Intelligence') {
      setActiveManagementTab('intelligence')
    } else if (activePage === 'All Branches' || activePage === 'Stock Transfers' || activePage === 'Branch Permissions') {
      setActiveManagementTab('manage')
    }
  }, [activePage])

  // Edit branch state
  const [editingBranchId, setEditingBranchId] = useState(null)
  const [editName, setEditName] = useState('')
  const [editLocation, setEditLocation] = useState('')
  const [savingEdit, setSavingEdit] = useState(false)

  // Assign manager state
  const [managerBranch, setManagerBranch] = useState(null)
  const [managerName, setManagerName] = useState('')
  const [managerEmail, setManagerEmail] = useState('')
  const [managerPhone, setManagerPhone] = useState('')
  const [managerPassword, setManagerPassword] = useState('')
  const [assigning, setAssigning] = useState(false)
  const [generatedLink, setGeneratedLink] = useState('')
  const [copiedLink, setCopiedLink] = useState(false)

  // Edit / Manage existing branch manager state
  const [editManagerBranch, setEditManagerBranch] = useState(null)
  const [editMgrName, setEditMgrName] = useState('')
  const [editMgrEmail, setEditMgrEmail] = useState('')
  const [editMgrPhone, setEditMgrPhone] = useState('')
  const [editMgrPassword, setEditMgrPassword] = useState('')
  const [savingManagerEdit, setSavingManagerEdit] = useState(false)
  const [managerActionBusyId, setManagerActionBusyId] = useState(null)
  const [confirmRemoveMgrBranchId, setConfirmRemoveMgrBranchId] = useState(null)

  // Branch Security & Permissions state
  const [securityBranch, setSecurityBranch] = useState(null)
  const [secStatus, setSecStatus] = useState('Active')
  const [secRequirePin, setSecRequirePin] = useState(true)
  const [secOwnerPin, setSecOwnerPin] = useState('')
  const [secPerms, setSecPerms] = useState({
    canDeleteRecords: false,
    canEditPrices: false,
    canViewProfitReports: false,
    canAddInventory: true,
    canEditProducts: false,
    canDeleteProducts: false,
    canRecordExpenses: true,
    canManagePayrollAndFixedCosts: false,
    maxExpenseLimitRWF: 0
  })
  const [savingSecurity, setSavingSecurity] = useState(false)

  // Inter-Branch Stock Transfer state (Main HQ -> Sub-Branch)
  const [transferBranch, setTransferBranch] = useState(null)
  const [transferProductId, setTransferProductId] = useState('')
  const [transferQty, setTransferQty] = useState('1')
  const [transferCart, setTransferCart] = useState([])
  const [transferNotes, setTransferNotes] = useState('')
  const [transferHistory, setTransferHistory] = useState([])
  const [loadingTransfers, setLoadingTransfers] = useState(false)
  const [transferring, setTransferring] = useState(false)

  const mainHqProducts = useMemo(() => {
    const ws = allWorkspaces?.[activeArchId] || {}
    const prods = Array.isArray(ws.records?.Products) ? ws.records.Products : []
    const inv = Array.isArray(ws.records?.Inventory) ? ws.records.Inventory : []
    const combined = [...prods, ...inv]
    const seen = new Set()
    const out = []
    combined.forEach((p) => {
      if ((p.branchId || 'main') !== 'main') return
      const key = p.id || (p.title || p.name || '').toLowerCase()
      if (!key || seen.has(key)) return
      seen.add(key)
      const q = Number(p.quantity ?? p.stock ?? p.currentStock ?? 0)
      if (q > 0) out.push(p)
    })
    return out
  }, [allWorkspaces, activeArchId])

  const openSecurityPanel = (b) => {
    setSecurityBranch(b)
    setSecStatus(b.status || 'Active')
    setSecRequirePin(b.requirePinForMainSwitch !== false)
    setSecOwnerPin('')
    setSecPerms({
      canDeleteRecords: Boolean(b.permissions?.canDeleteRecords),
      canEditPrices: Boolean(b.permissions?.canEditPrices),
      canViewProfitReports: Boolean(b.permissions?.canViewProfitReports),
      canAddInventory: b.permissions?.canAddInventory !== false,
      canEditProducts: Boolean(b.permissions?.canEditProducts),
      canDeleteProducts: Boolean(b.permissions?.canDeleteProducts),
      canRecordExpenses: b.permissions?.canRecordExpenses !== false,
      canManagePayrollAndFixedCosts: Boolean(b.permissions?.canManagePayrollAndFixedCosts),
      maxExpenseLimitRWF: Number(b.permissions?.maxExpenseLimitRWF || 0)
    })
  }

  const applyPermissionPreset = (presetKey) => {
    if (presetKey === 'sales-only') {
      setSecPerms((p) => ({
        ...p,
        canAddInventory: false,
        canEditProducts: false,
        canDeleteProducts: false,
        canEditPrices: false,
        canDeleteRecords: false,
        canViewProfitReports: false,
        canRecordExpenses: false,
        canManagePayrollAndFixedCosts: false
      }))
    } else if (presetKey === 'standard') {
      setSecPerms((p) => ({
        ...p,
        canAddInventory: true,
        canEditProducts: false,
        canDeleteProducts: false,
        canEditPrices: false,
        canDeleteRecords: false,
        canViewProfitReports: false,
        canRecordExpenses: true,
        canManagePayrollAndFixedCosts: false
      }))
    } else if (presetKey === 'supervisor') {
      setSecPerms((p) => ({
        ...p,
        canAddInventory: true,
        canEditProducts: true,
        canDeleteProducts: true,
        canEditPrices: true,
        canDeleteRecords: true,
        canViewProfitReports: true,
        canRecordExpenses: true,
        canManagePayrollAndFixedCosts: false
      }))
    }
  }

  const handleSaveSecurity = async (e) => {
    e.preventDefault()
    if (!securityBranch) return
    setSavingSecurity(true)
    try {
      const payload = {
        status: secStatus,
        requirePinForMainSwitch: secRequirePin,
        permissions: secPerms
      }
      if (secOwnerPin.trim()) {
        payload.ownerPin = secOwnerPin.trim()
      }
      const res = await updateBranch(securityBranch.id, payload)
      if (res?.ok) {
        setSecurityBranch(null)
        addToast &&
          addToast({
            type: 'success',
            title: 'Branch Security Updated',
            message: `Permissions & Main HQ lock updated for "${securityBranch.name}".`
          })
      } else {
        addToast &&
          addToast({
            type: 'error',
            title: 'Update Failed',
            message: res?.error || 'Could not update branch security settings.'
          })
      }
    } finally {
      setSavingSecurity(false)
    }
  }

  const openTransferPanel = async (b) => {
    setTransferBranch(b)
    setTransferProductId(mainHqProducts[0]?.id || '')
    setTransferQty('1')
    setTransferCart([])
    setTransferNotes('')
    setTransferHistory([])
    setLoadingTransfers(true)
    try {
      const res = await exbosApi.getBranchTransfers(b.id)
      const list = res?.data?.data?.transfers || res?.data?.transfers || []
      setTransferHistory(Array.isArray(list) ? list : [])
    } catch {
      setTransferHistory([])
    } finally {
      setLoadingTransfers(false)
    }
  }

  const handleAddTransferItem = () => {
    if (!transferProductId) return
    const qtyNum = Number(transferQty) || 0
    if (qtyNum <= 0) return
    const prod = mainHqProducts.find((p) => p.id === transferProductId)
    if (!prod) return
    const maxAvail = Number(prod.quantity ?? prod.stock ?? prod.currentStock ?? 0)
    setTransferCart((prev) => {
      const existing = prev.find((it) => it.productId === transferProductId)
      if (existing) {
        const nextQ = Math.min(maxAvail, existing.quantity + qtyNum)
        return prev.map((it) => (it.productId === transferProductId ? { ...it, quantity: nextQ } : it))
      }
      return [
        ...prev,
        {
          productId: transferProductId,
          title: prod.title || prod.name || 'Product',
          quantity: Math.min(maxAvail, qtyNum),
          maxAvail
        }
      ]
    })
    setTransferQty('1')
  }

  const handleTransferStock = async (e) => {
    e.preventDefault()
    if (!transferBranch) return
    const payloadItems =
      transferCart.length > 0
        ? transferCart.map((it) => ({ productId: it.productId, quantity: it.quantity }))
        : transferProductId
        ? [{ productId: transferProductId, quantity: Number(transferQty) || 1 }]
        : []
    if (payloadItems.length === 0) return
    setTransferring(true)
    try {
      const res = await transferBranchStock(transferBranch.id, {
        items: payloadItems,
        productId: payloadItems[0].productId,
        quantity: payloadItems[0].quantity,
        notes: transferNotes.trim(),
        architectureId: activeArchId
      })
      if (res?.ok) {
        setTransferCart([])
        setTransferNotes('')
        setTransferBranch(null)
        addToast &&
          addToast({
            type: 'success',
            title: 'Stock Dispatched from Main HQ',
            message: res.message || `Stock transferred to ${transferBranch.name}.`
          })
      } else {
        addToast &&
          addToast({
            type: 'error',
            title: 'Stock Transfer Failed',
            message: res?.error || 'Could not transfer stock.'
          })
      }
    } finally {
      setTransferring(false)
    }
  }

  const handleCreate = async (e) => {
    e.preventDefault()
    if (!branchName.trim()) return
    setCreating(true)
    try {
      const res = await createBranch({
        name: branchName.trim(),
        location: branchLocation.trim() || 'Rwanda',
        architectureId: activeArchId
      })
      if (res?.ok && res?.branch) {
        setBranchName('')
        setBranchLocation('')
        addToast &&
          addToast({
            type: 'success',
            title: 'Branch Created',
            message: `"${res.branch.name}" added to your navigation (${currentArch.name || activeArchId}).`
          })
      } else {
        addToast &&
          addToast({
            type: 'error',
            title: 'Branch Creation Failed',
            message: res?.error || 'Could not create branch.'
          })
      }
    } finally {
      setCreating(false)
    }
  }

  const startEdit = (b) => {
    setEditingBranchId(b.id)
    setEditName(b.name || '')
    setEditLocation(b.location || '')
  }

  const handleSaveEdit = async (e) => {
    e.preventDefault()
    if (!editingBranchId || !editName.trim()) return
    setSavingEdit(true)
    try {
      const res = await updateBranch(editingBranchId, {
        name: editName.trim(),
        location: editLocation.trim() || 'Rwanda'
      })
      if (res?.ok) {
        setEditingBranchId(null)
        addToast &&
          addToast({
            type: 'success',
            title: 'Branch Updated',
            message: `Updated "${res.branch?.name || editName.trim()}".`
          })
      } else {
        addToast &&
          addToast({
            type: 'error',
            title: 'Update Failed',
            message: res?.error || 'Could not update branch.'
          })
      }
    } finally {
      setSavingEdit(false)
    }
  }

  const handleDelete = async (b) => {
    const res = await deleteBranch(b.id)
    if (res?.ok) {
      addToast &&
        addToast({
          type: 'success',
          title: 'Branch Deleted',
          message: `"${b.name}" was removed.`
        })
    } else {
      addToast &&
        addToast({
          type: 'error',
          title: 'Delete Failed',
          message: res?.error || 'Could not delete branch.'
        })
    }
  }

  const openAssignManager = (b) => {
    setEditManagerBranch(null)
    setManagerBranch(b)
    setManagerName(b.manager?.name && b.manager.name !== 'Pending Branch Manager' ? b.manager.name : '')
    setManagerEmail(b.manager?.email || '')
    setManagerPhone(b.manager?.phone || '')
    setManagerPassword('')
    setGeneratedLink(b.manager?.status === 'Pending Setup' ? b.manager?.inviteLink || '' : '')
    setCopiedLink(false)
  }

  const openEditManager = (b) => {
    setManagerBranch(null)
    setConfirmRemoveMgrBranchId(null)
    setEditManagerBranch(b)
    setEditMgrName(b.manager?.name && b.manager.name !== 'Pending Branch Manager' ? b.manager.name : '')
    setEditMgrEmail(b.manager?.email || '')
    setEditMgrPhone(b.manager?.phone || '')
    setEditMgrPassword('')
  }

  const handleSaveManagerEdit = async (e) => {
    e.preventDefault()
    if (!editManagerBranch || !editMgrName.trim()) return
    setSavingManagerEdit(true)
    try {
      const payload = {
        name: editMgrName.trim(),
        email: editMgrEmail.trim(),
        phone: editMgrPhone.trim()
      }
      if (editMgrPassword.trim()) {
        payload.password = editMgrPassword.trim()
      }
      const res = await updateBranchManager(editManagerBranch.id, payload)
      if (res?.ok) {
        setEditManagerBranch(null)
        setEditMgrPassword('')
        addToast &&
          addToast({
            type: 'success',
            title: 'Branch Manager Updated',
            message: res.message || `Updated manager details for ${editManagerBranch.name}.`
          })
      } else {
        addToast &&
          addToast({
            type: 'error',
            title: 'Update Failed',
            message: res?.error || 'Could not update branch manager details.'
          })
      }
    } finally {
      setSavingManagerEdit(false)
    }
  }

  const handleToggleManagerStatus = async (b) => {
    const isCurrentlyDeactivated =
      String(b.manager?.status || '').toLowerCase() === 'deactivated' ||
      String(b.manager?.accountStatus || '').toLowerCase() === 'suspended'
    const nextStatus = isCurrentlyDeactivated ? 'Active' : 'Deactivated'
    setManagerActionBusyId(b.id)
    try {
      const res = await setBranchManagerStatus(
        b.id,
        nextStatus,
        nextStatus === 'Deactivated' ? 'Access cut off by Business Owner from Branch Management.' : ''
      )
      if (res?.ok) {
        addToast &&
          addToast({
            type: 'success',
            title: nextStatus === 'Active' ? 'Branch Manager Activated' : 'Branch Manager Deactivated',
            message:
              res.message ||
              (nextStatus === 'Active'
                ? `${b.manager?.name || 'Branch Manager'} can now log in and use ExBOS again.`
                : `${b.manager?.name || 'Branch Manager'} has been cut off from Web and WhatsApp POS immediately.`)
          })
      } else {
        addToast &&
          addToast({
            type: 'error',
            title: 'Action Failed',
            message: res?.error || 'Could not change branch manager status.'
          })
      }
    } finally {
      setManagerActionBusyId(null)
    }
  }

  const handleRemoveManager = async (b) => {
    setManagerActionBusyId(b.id)
    try {
      const res = await deleteBranchManager(b.id)
      if (res?.ok) {
        setConfirmRemoveMgrBranchId(null)
        if (editManagerBranch?.id === b.id) setEditManagerBranch(null)
        addToast &&
          addToast({
            type: 'success',
            title: 'Branch Manager Removed',
            message:
              res.message ||
              `${b.manager?.name || 'Branch Manager'} was removed from ${b.name}. You can now assign a new manager.`
          })
      } else {
        addToast &&
          addToast({
            type: 'error',
            title: 'Remove Failed',
            message: res?.error || 'Could not remove branch manager.'
          })
      }
    } finally {
      setManagerActionBusyId(null)
    }
  }

  const handleAssignManager = async (e) => {
    e.preventDefault()
    if (!managerBranch) return
    setAssigning(true)
    try {
      const res = await createBranchManagerInvite(managerBranch.id, {
        name: managerName.trim(),
        email: managerEmail.trim(),
        phone: managerPhone.trim()
      })
      if (res?.ok) {
        setGeneratedLink(res.inviteLink || '')
        addToast &&
          addToast({
            type: 'success',
            title: 'Manager Setup Link Generated',
            message: `Share this secure link with your branch manager for ${managerBranch.name}. They will enter their own email and password.`
          })
      } else {
        addToast &&
          addToast({
            type: 'error',
            title: 'Link Generation Failed',
            message: res?.error || 'Could not generate branch manager setup link.'
          })
      }
    } finally {
      setAssigning(false)
    }
  }

  const handleCopyLink = () => {
    if (!generatedLink) return
    navigator.clipboard?.writeText(generatedLink)
    setCopiedLink(true)
    setTimeout(() => setCopiedLink(false), 2000)
  }

  if (isBranchManager) {
    return (
      <div className="rounded-2xl border border-[#218DFF]/30 bg-[#051238]/90 p-6 sm:p-7 space-y-4 shadow-xl">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#218DFF]/20 border border-[#9EDCFF]/30 flex items-center justify-center text-[#9EDCFF]">
              <Lock className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-orbitron text-sm sm:text-base font-bold text-white">
                Assigned Branch Security Profile — {activeBranch?.name || 'Sub-Branch'}
              </h3>
              <p className="text-xs text-slate-300">
                Your session is locked to this branch. Main HQ access and branch management are restricted to the Business Owner.
              </p>
            </div>
          </div>
          <span className="text-[11px] font-mono font-bold px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300">
            {activeBranch?.status || 'Active'}
          </span>
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-[#218DFF]/30 bg-[#051238]/90 p-4 sm:p-7 space-y-4 sm:space-y-5 shadow-xl">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/10 pb-3 sm:pb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl bg-[#218DFF]/20 border border-[#9EDCFF]/30 flex items-center justify-center text-[#9EDCFF] shrink-0">
            <GitBranch className="w-4 h-4" />
          </div>
          <div>
            <h3 className="font-orbitron text-xs sm:text-base font-bold text-white">
              Branches, Security &amp; Multi-Location Control
            </h3>
            <p className="hidden sm:block text-xs text-slate-300">
              Create isolated branches (defaulting to <strong>{currentArch.name || activeArchId}</strong>), lock Main HQ access, configure permissions, and transfer stock from HQ.
            </p>
          </div>
        </div>
        <span className="text-[10px] sm:text-[11px] font-mono font-bold px-2.5 py-1 rounded-full bg-[#218DFF]/20 border border-[#9EDCFF]/30 text-[#9EDCFF]">
          {Math.max(1, branches.length)} Active Branch{branches.length === 1 ? '' : 'es'}
        </span>
      </div>

      {/* Sub-Navigation Tabs inside Branch Management */}
      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-1.5 sm:gap-2 p-1.5 rounded-2xl bg-[#040D29]/90 border border-white/10">
        <button
          type="button"
          onClick={() => setActiveManagementTab('manage')}
          className={`px-2.5 sm:px-4 py-2 rounded-xl text-[11px] sm:text-xs font-bold cursor-pointer transition-all text-center ${
            activeManagementTab === 'manage'
              ? 'bg-[#218DFF] text-white shadow-md'
              : 'text-slate-300 hover:text-white hover:bg-white/5'
          }`}
        >
          1. Manage Branches, Managers &amp; Stock Dispatch
        </button>
        <button
          type="button"
          onClick={() => setActiveManagementTab('intelligence')}
          className={`px-2.5 sm:px-4 py-2 rounded-xl text-[11px] sm:text-xs font-bold cursor-pointer transition-all text-center ${
            activeManagementTab === 'intelligence'
              ? 'bg-emerald-500 text-slate-950 font-extrabold shadow-md'
              : 'text-[#9EDCFF] hover:text-white hover:bg-white/5'
          }`}
        >
          2. Branch Stock, Profit &amp; Activity Inspector
        </button>
      </div>

      {activeManagementTab === 'intelligence' ? (
        <BranchIntelligenceInspectorPanel
          activeArchId={activeArchId}
          onQuickDispatchToBranch={(branchObj) => {
            setActiveManagementTab('manage')
            openTransferPanel(branchObj)
          }}
        />
      ) : (
        <>
      {/* Create New Branch Form */}
      <form onSubmit={handleCreate} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1">
            Branch Name *
          </label>
          <input
            type="text"
            required
            value={branchName}
            onChange={(e) => setBranchName(e.target.value)}
            placeholder="e.g. Musanze Branch"
            className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#218DFF]"
          />
        </div>
        <div>
          <label className="block text-xs font-semibold text-slate-300 mb-1">
            Location
          </label>
          <input
            type="text"
            value={branchLocation}
            onChange={(e) => setBranchLocation(e.target.value)}
            placeholder="e.g. Musanze, Northern"
            className="w-full px-3.5 py-2.5 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#218DFF]"
          />
        </div>
        <button
          type="submit"
          disabled={creating || !branchName.trim()}
          className="btn-sapphire-clean px-4 py-2.5 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-4 h-4 text-[#9EDCFF]" />
          <span>{creating ? 'Creating...' : '+ Create Branch'}</span>
        </button>
      </form>

      {/* Branches List */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {branches.map((b) => {
          const isCurrent = b.id === activeBranchId
          const isEditing = editingBranchId === b.id
          return (
            <div
              key={b.id}
              className={`p-4 rounded-xl border flex flex-col gap-3 ${
                isCurrent
                  ? 'bg-[#218DFF]/15 border-[#9EDCFF]/50'
                  : 'bg-white/[0.04] border-white/10'
              }`}
            >
              {isEditing ? (
                <form onSubmit={handleSaveEdit} className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      placeholder="Branch name"
                      className="w-full px-3 py-2 rounded-lg bg-white/10 border border-white/20 text-xs text-white focus:outline-none focus:border-[#218DFF]"
                    />
                    <input
                      type="text"
                      value={editLocation}
                      onChange={(e) => setEditLocation(e.target.value)}
                      placeholder="Location"
                      className="w-full px-3 py-2 rounded-lg bg-white/10 border border-white/20 text-xs text-white focus:outline-none focus:border-[#218DFF]"
                    />
                  </div>
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingBranchId(null)}
                      className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs text-slate-300 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingEdit}
                      className="px-3 py-1 rounded-lg bg-[#218DFF] hover:bg-[#1a75d8] text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                    >
                      {savingEdit ? 'Saving...' : 'Save'}
                    </button>
                  </div>
                </form>
              ) : (
                <div className="flex flex-col gap-3">
                  {/* 1. Top Header: Full Branch Name, Location & Primary Switch/Active Button */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <strong className="text-sm sm:text-base font-bold text-white break-words">
                          {b.name}
                        </strong>
                        {b.isMain && (
                          <span className="text-[9px] font-orbitron uppercase px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 shrink-0">
                            Main HQ
                          </span>
                        )}
                        {b.status === 'Frozen' && (
                          <span className="text-[9px] font-orbitron uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-400/30 shrink-0">
                            Frozen
                          </span>
                        )}
                      </div>

                      <div className="text-[11px] text-slate-300 flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-[#218DFF] shrink-0" />
                        <span className="truncate">{b.location || 'Rwanda'}</span>
                      </div>

                      {!b.isMain && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {b.requirePinForMainSwitch !== false && (
                            <span className="text-[9px] font-orbitron uppercase px-1.5 py-0.5 rounded bg-[#218DFF]/20 text-[#9EDCFF] border border-[#218DFF]/30 inline-flex items-center gap-1 whitespace-nowrap">
                              <Lock className="w-2.5 h-2.5 shrink-0" />
                              <span>HQ Locked</span>
                            </span>
                          )}
                          {b.permissions?.canAddInventory === false &&
                            b.permissions?.canEditProducts === false &&
                            b.permissions?.canDeleteProducts === false && (
                              <span className="text-[9px] font-orbitron uppercase px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-200 border border-amber-400/35 whitespace-nowrap">
                                Sales-Only
                              </span>
                            )}
                          {b.permissions?.canDeleteRecords === false && (
                            <span className="text-[9px] font-orbitron uppercase px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-300 border border-rose-400/30 whitespace-nowrap">
                              No Delete
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => switchBranch && switchBranch(b.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1 cursor-pointer shrink-0 ${
                        isCurrent
                          ? 'bg-[#218DFF] text-white shadow-[0_0_12px_rgba(33,141,255,0.4)]'
                          : 'bg-white/10 hover:bg-white/20 text-[#9EDCFF] border border-white/10'
                      }`}
                    >
                      {b.isMain && activeBranchId !== 'main' && activeBranch?.requirePinForMainSwitch !== false && (
                        <Lock className="w-3 h-3" />
                      )}
                      <span>{isCurrent ? 'Active' : 'Switch'}</span>
                      {!isCurrent && <ArrowUpRight className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  {/* 2. Branch Action Toolbar (Never squeezes branch name or overlaps manager badge) */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-white/10">
                    <button
                      type="button"
                      onClick={() => openSecurityPanel(b)}
                      title="Branch Security, HQ Lock & Manager Action Permissions"
                      className="px-2.5 py-1.5 rounded-lg bg-[#218DFF]/20 hover:bg-[#218DFF]/35 text-[#9EDCFF] text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Shield className="w-3.5 h-3.5 shrink-0" />
                      <span>Permissions</span>
                    </button>
                    {!b.isMain && (
                      <button
                        type="button"
                        onClick={() => openTransferPanel(b)}
                        title="Transfer Stock from Main HQ to this Branch"
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-300 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Package className="w-3.5 h-3.5 shrink-0" />
                        <span>Dispatch Stock</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openAssignManager(b)}
                      title="Assign Branch Manager & Login Link"
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 text-emerald-300 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5 shrink-0" />
                      <span>Assign Manager</span>
                    </button>
                    <div className="flex items-center gap-1.5 ml-auto">
                      <button
                        type="button"
                        onClick={() => startEdit(b)}
                        title="Edit Branch"
                        className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {!b.isMain && (
                        <button
                          type="button"
                          onClick={() => handleDelete(b)}
                          title="Delete Branch"
                          className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* 3. Assigned Manager Info & Lifecycle Controls Box */}
                  {(b.manager?.email || b.manager?.name || b.manager?.status === 'Pending Setup') && (() => {
                    const isDeactivated =
                      String(b.manager?.status || '').toLowerCase() === 'deactivated' ||
                      String(b.manager?.accountStatus || '').toLowerCase() === 'suspended'
                    const isPending = b.manager?.status === 'Pending Setup'
                    const isBusy = managerActionBusyId === b.id
                    return (
                      <div className="p-3 rounded-xl bg-[#040D29]/85 border border-white/10 space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-white break-words">
                              {b.manager.name || 'Invited Manager'}
                            </div>
                            <div className="text-[11px] text-slate-300 break-all">
                              {b.manager.email ? b.manager.email : ''}
                              {b.manager.email && b.manager.phone ? ' · ' : ''}
                              {b.manager.phone ? <span className="font-mono text-[#9EDCFF]">{b.manager.phone}</span> : ''}
                            </div>
                          </div>
                          {isDeactivated ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-200 text-[10px] font-bold whitespace-nowrap shrink-0">
                              Deactivated / Cut Off
                            </span>
                          ) : isPending ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/35 text-amber-200 text-[10px] font-bold whitespace-nowrap shrink-0">
                              Pending Manager Setup
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-[10px] font-bold whitespace-nowrap shrink-0">
                              Active Manager
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-white/10">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openEditManager(b)}
                            className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                          >
                            <UserCog className="w-3 h-3 text-[#9EDCFF] shrink-0" />
                            <span>Edit Manager</span>
                          </button>

                          {!isPending && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleToggleManagerStatus(b)}
                              className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                                isDeactivated
                                  ? 'bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/30'
                                  : 'bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-400/30'
                              }`}
                            >
                              {isDeactivated ? (
                                <>
                                  <UserCheck className="w-3 h-3 shrink-0" />
                                  <span>{isBusy ? 'Activating...' : 'Activate'}</span>
                                </>
                              ) : (
                                <>
                                  <UserX className="w-3 h-3 shrink-0" />
                                  <span>{isBusy ? 'Deactivating...' : 'Deactivate'}</span>
                                </>
                              )}
                            </button>
                          )}

                          {confirmRemoveMgrBranchId === b.id ? (
                            <div className="flex flex-wrap items-center gap-1 bg-rose-500/15 border border-rose-400/40 rounded-lg px-2 py-0.5">
                              <span className="text-[10px] text-rose-200 font-semibold">Remove permanently?</span>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handleRemoveManager(b)}
                                className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                              >
                                {isBusy ? '...' : 'Yes'}
                              </button>
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => setConfirmRemoveMgrBranchId(null)}
                                className="px-1.5 py-0.5 rounded bg-white/10 hover:bg-white/20 text-slate-200 text-[10px] cursor-pointer"
                              >
                                No
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmRemoveMgrBranchId(b.id)}
                              className="px-2.5 py-1 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-200 border border-rose-400/25 text-[10px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 whitespace-nowrap"
                            >
                              <Trash2 className="w-3 h-3 shrink-0" />
                              <span>Delete Manager</span>
                            </button>
                          )}
                        </div>
                      </div>
                    )
                  })()}
                </div>
              )}
            </div>
          )
        })}
      </div>

      {/* Branch Security, Main HQ Lock & Permissions Panel */}
      {securityBranch && (
        <div className="rounded-2xl border border-[#218DFF]/40 bg-[#040D29]/95 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#9EDCFF]" />
              <h4 className="font-orbitron text-xs sm:text-sm font-bold text-white">
                Branch Security &amp; Permissions — {securityBranch.name}
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setSecurityBranch(null)}
              className="p-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSaveSecurity} className="space-y-4">
            {/* One-Click Manager Action Presets */}
            <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10 space-y-2">
              <div className="text-[11px] font-bold text-[#9EDCFF] uppercase tracking-wider">
                Quick Manager Action Presets
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => applyPermissionPreset('sales-only')}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/40 text-amber-200 text-xs font-bold cursor-pointer"
                >
                  Sales-Only Cashier (HQ Issues Stock)
                </button>
                <button
                  type="button"
                  onClick={() => applyPermissionPreset('standard')}
                  className="px-3 py-1.5 rounded-lg bg-[#218DFF]/20 hover:bg-[#218DFF]/30 border border-[#218DFF]/40 text-[#9EDCFF] text-xs font-bold cursor-pointer"
                >
                  Standard Branch Manager
                </button>
                <button
                  type="button"
                  onClick={() => applyPermissionPreset('supervisor')}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 text-xs font-bold cursor-pointer"
                >
                  Full Branch Supervisor
                </button>
              </div>
              <p className="text-[11px] text-slate-400">
                Choose <strong>Sales-Only Cashier</strong> when Main HQ dispatches stock to this branch and the manager should only record sales without adding, editing, or deleting products.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Branch Operational Status
                </label>
                <select
                  value={secStatus}
                  onChange={(e) => setSecStatus(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#071644] border border-white/20 text-xs sm:text-sm text-white focus:outline-none focus:border-[#218DFF]"
                >
                  <option value="Active">Active (Normal Operations)</option>
                  <option value="Frozen">Frozen (Read-Only Audit Mode)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Optional Owner Security PIN (4–8 digits)
                </label>
                <input
                  type="password"
                  value={secOwnerPin}
                  onChange={(e) => setSecOwnerPin(e.target.value)}
                  placeholder={securityBranch.hasOwnerPin ? '•••• (Leave blank to keep)' : 'Set PIN or use Owner Password'}
                  className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#218DFF]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">
                  Max Single Expense Limit (RWF, 0 = No Cap)
                </label>
                <input
                  type="number"
                  min={0}
                  value={secPerms.maxExpenseLimitRWF}
                  onChange={(e) =>
                    setSecPerms((p) => ({ ...p, maxExpenseLimitRWF: Math.max(0, Number(e.target.value) || 0) }))
                  }
                  className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white focus:outline-none focus:border-[#218DFF]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white/5 border border-white/10 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={secPerms.canAddInventory}
                  onChange={(e) => setSecPerms((p) => ({ ...p, canAddInventory: e.target.checked }))}
                  className="accent-[#218DFF]"
                />
                <span>
                  <strong>Allow Adding / Importing Products</strong> (Uncheck if Main HQ issues all stock)
                </span>
              </label>
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white/5 border border-white/10 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={secPerms.canEditProducts}
                  onChange={(e) => setSecPerms((p) => ({ ...p, canEditProducts: e.target.checked }))}
                  className="accent-[#218DFF]"
                />
                <span>
                  <strong>Allow Editing Products &amp; Stock Counts</strong>
                </span>
              </label>
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white/5 border border-white/10 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={secPerms.canDeleteProducts}
                  onChange={(e) => setSecPerms((p) => ({ ...p, canDeleteProducts: e.target.checked }))}
                  className="accent-[#218DFF]"
                />
                <span>
                  <strong>Allow Deleting Products</strong> from Branch Catalog
                </span>
              </label>
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white/5 border border-white/10 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={secPerms.canEditPrices}
                  onChange={(e) => setSecPerms((p) => ({ ...p, canEditPrices: e.target.checked }))}
                  className="accent-[#218DFF]"
                />
                <span>
                  <strong>Allow Changing Selling Prices</strong> (Uncheck to lock HQ prices at checkout)
                </span>
              </label>
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white/5 border border-white/10 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={secPerms.canDeleteRecords}
                  onChange={(e) => setSecPerms((p) => ({ ...p, canDeleteRecords: e.target.checked }))}
                  className="accent-[#218DFF]"
                />
                <span>
                  <strong>Allow Deleting Sales, Purchases &amp; Expenses</strong>
                </span>
              </label>
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white/5 border border-white/10 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={secPerms.canRecordExpenses}
                  onChange={(e) => setSecPerms((p) => ({ ...p, canRecordExpenses: e.target.checked }))}
                  className="accent-[#218DFF]"
                />
                <span>
                  <strong>Allow Recording Branch Expenses</strong>
                </span>
              </label>
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white/5 border border-white/10 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={secPerms.canViewProfitReports}
                  onChange={(e) => setSecPerms((p) => ({ ...p, canViewProfitReports: e.target.checked }))}
                  className="accent-[#218DFF]"
                />
                <span>
                  <strong>Allow Viewing Cost &amp; Profit Margins</strong>
                </span>
              </label>
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white/5 border border-white/10 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={Boolean(secPerms.canManagePayrollAndFixedCosts)}
                  onChange={(e) => setSecPerms((p) => ({ ...p, canManagePayrollAndFixedCosts: e.target.checked }))}
                  className="accent-[#218DFF]"
                />
                <span>
                  <strong>Allow Viewing Monthly Salaries, Rent &amp; Bills Tracker</strong> (Owner-only by default)
                </span>
              </label>
              <label className="flex items-center gap-2.5 p-2.5 rounded-xl bg-white/5 border border-white/10 cursor-pointer text-slate-200">
                <input
                  type="checkbox"
                  checked={secRequirePin}
                  onChange={(e) => setSecRequirePin(e.target.checked)}
                  className="accent-[#218DFF]"
                />
                <span>
                  <strong>Block Direct Entry to Main HQ</strong> (Require Owner Password / PIN)
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSecurityBranch(null)}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingSecurity}
                className="btn-sapphire-clean px-4 py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {savingSecurity ? 'Saving Policy...' : 'Save Security & Permissions'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Inter-Branch Stock Transfer Panel (Main HQ -> Sub-Branch) */}
      {transferBranch && (
        <div className="rounded-2xl border border-indigo-400/40 bg-[#040D29]/95 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <Package className="w-4 h-4 text-indigo-300" />
              <h4 className="font-orbitron text-xs sm:text-sm font-bold text-white">
                Transfer Stock from Main HQ → {transferBranch.name}
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setTransferBranch(null)}
              className="p-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {mainHqProducts.length === 0 ? (
            <p className="text-xs text-slate-300">
              No in-stock products found in Main HQ inventory. Add stock in Main HQ first to transfer units to {transferBranch.name}.
            </p>
          ) : (
            <form onSubmit={handleTransferStock} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Main HQ Product *
                  </label>
                  <CustomSelect
                    searchable={true}
                    placeholder="Select Main HQ product..."
                    searchPlaceholder="Search product by name..."
                    value={transferProductId}
                    onChange={(val) => setTransferProductId(val)}
                    options={mainHqProducts.map((p) => {
                      const q = Number(p.quantity ?? p.stock ?? p.currentStock ?? 0)
                      return {
                        value: p.id,
                        label: `${p.title || p.name} (HQ Stock: ${q})`,
                        searchText: `${p.title || ''} ${p.name || ''} ${p.sku || ''} ${p.category || ''}`
                      }
                    })}
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Quantity *
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={transferQty}
                    onChange={(e) => setTransferQty(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-xl bg-white/10 border border-white/20 text-xs sm:text-sm text-white focus:outline-none focus:border-indigo-400"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddTransferItem}
                  disabled={!transferProductId}
                  className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 border border-indigo-400/40 text-indigo-200 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  + Add to Dispatch
                </button>
              </div>

              {transferCart.length > 0 && (
                <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-400/30 space-y-1.5">
                  <div className="text-[11px] font-bold text-indigo-200">
                    Dispatch Batch ({transferCart.length} product{transferCart.length === 1 ? '' : 's'}):
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {transferCart.map((it) => (
                      <span
                        key={it.productId}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#040D29] border border-white/15 text-xs text-white"
                      >
                        <span>
                          {it.title} × <strong>{it.quantity}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => setTransferCart((prev) => prev.filter((x) => x.productId !== it.productId))}
                          className="text-rose-300 hover:text-rose-200 cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-300 mb-1">
                    Handover Note (Optional)
                  </label>
                  <input
                    type="text"
                    value={transferNotes}
                    onChange={(e) => setTransferNotes(e.target.value)}
                    placeholder="e.g. Morning stock issue for Nyamirambo branch"
                    className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-indigo-400"
                  />
                </div>
                <button
                  type="submit"
                  disabled={transferring || (transferCart.length === 0 && !transferProductId)}
                  className="px-4 py-2.5 rounded-xl bg-indigo-500 hover:bg-indigo-600 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
                >
                  {transferring
                    ? 'Dispatching...'
                    : transferCart.length > 0
                    ? `Dispatch ${transferCart.length} Products`
                    : 'Transfer Stock to Branch'}
                </button>
              </div>
            </form>
          )}

          {/* Recent HQ-to-Branch Stock Dispatch Log */}
          {!loadingTransfers && transferHistory.length > 0 && (
            <div className="pt-3 border-t border-white/10 space-y-2">
              <div className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                Recent HQ Stock Handovers to {transferBranch.name}
              </div>
              <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                {transferHistory.slice(0, 6).map((tr) => (
                  <div
                    key={tr.id}
                    className="p-2.5 rounded-xl bg-white/[0.04] border border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                  >
                    <div className="text-slate-200">
                      <strong>{tr.totalUnits} units</strong> —{' '}
                      {(tr.items || []).map((i) => `${i.productTitle} (${i.quantity})`).join(', ')}
                      {tr.notes ? <span className="text-slate-400"> · {tr.notes}</span> : null}
                    </div>
                    <span className="text-[10px] font-mono text-slate-400">
                      {String(tr.createdAt || '').slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Edit Existing Branch Manager Panel */}
      {editManagerBranch && (
        <div className="rounded-2xl border border-[#218DFF]/40 bg-[#040D29]/95 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <UserCog className="w-4 h-4 text-[#9EDCFF]" />
              <h4 className="font-orbitron text-xs sm:text-sm font-bold text-white">
                Edit Branch Manager — {editManagerBranch.name}
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setEditManagerBranch(null)}
              className="p-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            Update the existing manager&apos;s profile details or reset their login password. Leave the new password blank to keep their current password unchanged.
          </p>

          <form onSubmit={handleSaveManagerEdit} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Manager Full Name *
              </label>
              <input
                type="text"
                required
                value={editMgrName}
                onChange={(e) => setEditMgrName(e.target.value)}
                placeholder="e.g. Jean Paul Mugabo"
                className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#218DFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Login Email *
              </label>
              <input
                type="email"
                required={editManagerBranch.manager?.status !== 'Pending Setup'}
                value={editMgrEmail}
                onChange={(e) => setEditMgrEmail(e.target.value)}
                placeholder="manager@business.rw"
                className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#218DFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Phone / WhatsApp
              </label>
              <input
                type="tel"
                value={editMgrPhone}
                onChange={(e) => setEditMgrPhone(e.target.value)}
                placeholder="+25078..."
                className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#218DFF]"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                New Password (Optional, min 6 chars)
              </label>
              <input
                type="password"
                minLength={6}
                value={editMgrPassword}
                onChange={(e) => setEditMgrPassword(e.target.value)}
                placeholder="Leave blank to keep existing password"
                className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-[#218DFF]"
              />
            </div>
            <div className="sm:col-span-2 flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditManagerBranch(null)}
                className="px-3.5 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-bold text-slate-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingManagerEdit || !editMgrName.trim()}
                className="btn-sapphire-clean px-4 py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {savingManagerEdit ? 'Saving Changes...' : 'Save Manager Changes'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Assign Branch Manager Panel */}
      {managerBranch && (
        <div className="rounded-2xl border border-emerald-400/30 bg-[#040D29]/95 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-emerald-300" />
              <h4 className="font-orbitron text-xs sm:text-sm font-bold text-white">
                Assign Branch Manager — {managerBranch.name}
              </h4>
            </div>
            <button
              type="button"
              onClick={() => setManagerBranch(null)}
              className="p-1 rounded-lg bg-white/10 hover:bg-white/20 text-slate-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs text-slate-300 leading-relaxed">
            Generate a secure, single-use setup link for <strong>{managerBranch.name}</strong>. When the manager opens the link, they will enter their own email address and choose the password they want. You will be notified immediately once their account is activated.
          </p>

          <form onSubmit={handleAssignManager} className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Manager Name (Optional)
              </label>
              <input
                type="text"
                value={managerName}
                onChange={(e) => setManagerName(e.target.value)}
                placeholder="e.g. Jean Paul Mugabo"
                className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-emerald-400"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Email to Auto-Send Link (Optional)
              </label>
              <input
                type="email"
                value={managerEmail}
                onChange={(e) => setManagerEmail(e.target.value)}
                placeholder="manager@business.rw"
                className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-emerald-400"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1">
                Phone / WhatsApp (Optional)
              </label>
              <input
                type="tel"
                value={managerPhone}
                onChange={(e) => setManagerPhone(e.target.value)}
                placeholder="+25078..."
                className="w-full px-3 py-2 rounded-xl bg-white/10 border border-white/15 text-xs sm:text-sm text-white placeholder-slate-400 focus:outline-none focus:border-emerald-400"
              />
            </div>
            <div className="sm:col-span-3 flex items-center justify-end gap-2 pt-1">
              <button
                type="submit"
                disabled={assigning}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-xs font-bold text-white cursor-pointer disabled:opacity-50"
              >
                {assigning ? 'Generating Secure Link...' : 'Generate Manager Setup Link'}
              </button>
            </div>
          </form>

          {generatedLink && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-400/30 space-y-2.5">
              <div className="text-xs font-semibold text-emerald-300">
                Secure Branch Manager Setup Link Ready (Single-Use · Valid 7 Days):
              </div>
              <div className="text-[11px] text-slate-300">
                Send this link to your manager. They will enter their own email and password, and you will receive an alert as soon as they finish.
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  readOnly
                  value={generatedLink}
                  className="flex-1 px-3 py-2 rounded-lg bg-[#030A1F] border border-white/15 text-xs font-mono text-white"
                />
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="px-3 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedLink ? 'Copied' : 'Copy Link'}</span>
                  </button>
                  <a
                    href={`https://wa.me/${managerPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(
                      `Hello ${managerName || 'Branch Manager'}, please open this secure ExBOS link to enter your email and create your password for ${managerBranch.name}:\n${generatedLink}`
                    )}`}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 rounded-lg bg-[#218DFF]/25 hover:bg-[#218DFF]/40 text-[#9EDCFF] text-xs font-bold no-underline"
                  >
                    WhatsApp
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
        </>
      )}
    </div>
  )
}

