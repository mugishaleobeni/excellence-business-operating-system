import React, { useEffect, useState, useCallback, useMemo } from 'react'
import {
  Users,
  Building2,
  TrendingUp,
  TrendingDown,
  Plus,
  Trash2,
  CheckCircle2,
  Clock,
  DollarSign,
  Target,
  ShieldAlert,
  Award,
  Calculator,
  Edit3,
  X
} from 'lucide-react'
import { exbosApi } from '../../../utils/apiClient'
import { formatRWF, formatWithCommas, parseNumericInput } from '../../../utils/currencyWords'
import { useExbos } from '../../../context/ExbosContext'
import { readOfflineJsonCache, writeOfflineJsonCache } from '../../../utils/offlineStorage'

const BILL_CATEGORIES = [
  'Shop Rent',
  'Electricity & Water',
  'Internet & Phone',
  'Security & Cleaning',
  'Bank / Loan Repayment',
  'Taxes & Licenses',
  'Equipment Lease',
  'Other Fixed Bill'
]

export default function MonthlyFixedCostsAndBreakEvenPanel({
  activeArchId = 'buy-and-sell',
  activeBranchId = 'main',
  hideFinancials = false,
  addToast
}) {
  const { enqueueOfflineAction, allWorkspaces = {}, branches = [] } = useExbos()
  const [monthKey, setMonthKey] = useState(() => new Date().toISOString().slice(0, 7))
  const [activeTab, setActiveTab] = useState('employees') // 'employees' | 'bills' | 'simulator' | 'scorecard'
  const [loading, setLoading] = useState(true)
  const [employees, setEmployees] = useState([])
  const [fixedBills, setFixedBills] = useState([])
  const [breakEven, setBreakEven] = useState(null)

  const cacheKey = `exbos_commitments_${activeArchId}_${activeBranchId || 'main'}_${monthKey}`

  // Add / Edit Employee / Fixed Bill inline form
  const [showAddForm, setShowAddForm] = useState(false)
  const [editingCommitment, setEditingCommitment] = useState(null)
  const [formKind, setFormKind] = useState('employee')
  const [formName, setFormName] = useState('')
  const [formRoleOrCat, setFormRoleOrCat] = useState('Cashier')
  const [formPhone, setFormPhone] = useState('')
  const [formMonthlyAmt, setFormMonthlyAmt] = useState('')
  const [formDueDay, setFormDueDay] = useState('28')
  const [savingForm, setSavingForm] = useState(false)

  // Salary Increase & Affordability Simulator state
  const [simTargetId, setSimTargetId] = useState('NEW_HIRE')
  const [simAdditionalRWF, setSimAdditionalRWF] = useState('30,000')
  const [applyingRaise, setApplyingRaise] = useState(false)

  // Pay Salary / Pay Bill modal
  const [payTarget, setPayTarget] = useState(null)
  const [payAmount, setPayAmount] = useState('')
  const [payMethod, setPayMethod] = useState('MTN MoMo')
  const [payNotes, setPayNotes] = useState('')
  const [paying, setPaying] = useState(false)

  const mask = (v) => (hideFinancials ? '••••••' : formatRWF(Number(v || 0)))

  const loadData = useCallback(async () => {
    const cached = readOfflineJsonCache(cacheKey)
    if (cached) {
      setEmployees(Array.isArray(cached.employees) ? cached.employees : [])
      setFixedBills(Array.isArray(cached.fixedBills) ? cached.fixedBills : [])
      setBreakEven(cached.breakEven || null)
      setLoading(false)
    } else {
      setLoading(true)
    }
    try {
      const res = await exbosApi.getCommitments({
        archId: activeArchId,
        branchId: activeBranchId || 'main',
        month: monthKey
      })
      const data = res?.data?.data || res?.data
      if (res?.ok && data) {
        const nextEmps = Array.isArray(data.employees) ? data.employees : []
        const nextBills = Array.isArray(data.fixedBills) ? data.fixedBills : []
        setEmployees(nextEmps)
        setFixedBills(nextBills)
        setBreakEven(data.breakEven || null)
        writeOfflineJsonCache(cacheKey, {
          employees: nextEmps,
          fixedBills: nextBills,
          breakEven: data.breakEven || null
        })
      }
    } finally {
      setLoading(false)
    }
  }, [activeArchId, activeBranchId, monthKey, cacheKey])

  useEffect(() => {
    loadData()
  }, [loadData])

  const openAdd = (kind) => {
    setEditingCommitment(null)
    setFormKind(kind)
    setFormName('')
    setFormRoleOrCat(kind === 'employee' ? 'Cashier' : 'Shop Rent')
    setFormPhone('')
    setFormMonthlyAmt('')
    setFormDueDay(kind === 'employee' ? '28' : '5')
    setShowAddForm(true)
  }

  const openEditCommitment = (item) => {
    setEditingCommitment(item)
    setFormKind(item.kind || 'employee')
    setFormName(item.name || '')
    setFormRoleOrCat(item.roleOrCategory || (item.kind === 'employee' ? 'Cashier' : 'Shop Rent'))
    setFormPhone(item.phone || '')
    setFormMonthlyAmt(formatWithCommas(String(item.monthlyAmountRWF || '')))
    setFormDueDay(String(item.dueDay || 28))
    setShowAddForm(true)
  }

  const handleUpdateCommitmentAmount = async (item, nextAmountRWF, customUpdates = null) => {
    const cleanAmt = Math.max(1, Math.round(Number(nextAmountRWF || 0)))
    const updates = customUpdates || {
      name: item.name,
      roleOrCategory: item.roleOrCategory,
      phone: item.phone || '',
      monthlyAmountRWF: cleanAmt,
      dueDay: Number(item.dueDay || 28)
    }
    const applyLocalUpdate = () => {
      const patchItem = (it) => {
        if (it.id !== item.id) return it
        const paid = Number(it.paidThisMonthRWF || 0)
        const rem = Math.max(0, cleanAmt - paid)
        return {
          ...it,
          ...updates,
          monthlyAmountRWF: cleanAmt,
          remainingThisMonthRWF: rem,
          monthStatus: rem <= 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid'
        }
      }
      const nextEmps = employees.map(patchItem)
      const nextBills = fixedBills.map(patchItem)
      setEmployees(nextEmps)
      setFixedBills(nextBills)
      writeOfflineJsonCache(cacheKey, { employees: nextEmps, fixedBills: nextBills, breakEven })
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      applyLocalUpdate()
      enqueueOfflineAction?.({ type: 'commitment_update', commitmentId: item.id, payload: updates })
      addToast?.({
        type: 'warning',
        title: 'Updated Locally (Offline)',
        message: `Updated ${updates.name} to ${formatRWF(cleanAmt)}/mo. Will sync when online.`
      })
      return true
    }

    const res = await exbosApi.updateCommitment(item.id, updates)
    if (!res?.ok && (res?.offline || res?.status === 0)) {
      applyLocalUpdate()
      enqueueOfflineAction?.({ type: 'commitment_update', commitmentId: item.id, payload: updates })
      addToast?.({
        type: 'warning',
        title: 'Updated Locally (Offline)',
        message: `Updated ${updates.name} to ${formatRWF(cleanAmt)}/mo. Will sync when online.`
      })
      return true
    }
    if (!res?.ok) {
      addToast?.({
        type: 'error',
        title: 'Update Failed',
        message: res?.data?.error || res?.error || 'Could not update monthly amount.'
      })
      return false
    }
    applyLocalUpdate()
    addToast?.({
      type: 'success',
      title: item.kind === 'employee' ? 'Monthly Salary Updated' : 'Monthly Bill Updated',
      message: `${updates.name} is now set to ${formatRWF(cleanAmt)}/month.`
    })
    loadData()
    return true
  }

  const handleSaveCommitment = async (e) => {
    e.preventDefault()
    const amt = parseNumericInput(formMonthlyAmt)
    if (!formName.trim() || amt <= 0) return
    setSavingForm(true)
    if (editingCommitment) {
      try {
        const ok = await handleUpdateCommitmentAmount(editingCommitment, amt, {
          name: formName.trim(),
          roleOrCategory: formRoleOrCat.trim(),
          phone: formPhone.trim(),
          monthlyAmountRWF: amt,
          dueDay: Number(formDueDay || 28)
        })
        if (ok) {
          setShowAddForm(false)
          setEditingCommitment(null)
        }
      } finally {
        setSavingForm(false)
      }
      return
    }
    const payload = {
      kind: formKind,
      name: formName.trim(),
      roleOrCategory: formRoleOrCat.trim(),
      phone: formPhone.trim(),
      monthlyAmountRWF: amt,
      dueDay: Number(formDueDay || 28),
      archId: activeArchId,
      branchId: activeBranchId || 'main'
    }
    const saveOfflineLocally = () => {
      const localItem = {
        ...payload,
        id: `CMT-${Date.now()}`,
        paidThisMonthRWF: 0,
        remainingThisMonthRWF: amt,
        monthStatus: 'Unpaid',
        _pendingSync: true
      }
      const nextEmps = formKind === 'employee' ? [localItem, ...employees] : employees
      const nextBills = formKind !== 'employee' ? [localItem, ...fixedBills] : fixedBills
      setEmployees(nextEmps)
      setFixedBills(nextBills)
      writeOfflineJsonCache(cacheKey, { employees: nextEmps, fixedBills: nextBills, breakEven })
      enqueueOfflineAction?.({ type: 'commitment_add', payload })
      addToast?.({
        type: 'warning',
        title: 'Saved Locally (Offline)',
        message: `${formName.trim()} (${formatRWF(amt)}/mo) added on this device and queued to sync once online.`
      })
      setShowAddForm(false)
      setActiveTab(formKind === 'employee' ? 'employees' : 'bills')
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        saveOfflineLocally()
        return
      }
      const res = await exbosApi.createCommitment(payload)
      if (!res?.ok && (res?.offline || res?.status === 0)) {
        saveOfflineLocally()
        return
      }
      if (!res?.ok) {
        addToast?.({ type: 'error', title: 'Save Failed', message: res?.data?.error || res?.error || 'Could not save commitment.' })
        return
      }
      addToast?.({
        type: 'success',
        title: formKind === 'employee' ? 'Employee Added to Payroll' : 'Monthly Fixed Bill Added',
        message: `${formName.trim()} (${formatRWF(amt)}/mo) is now included in your live Break-Even tracker.`
      })
      setShowAddForm(false)
      setActiveTab(formKind === 'employee' ? 'employees' : 'bills')
      loadData()
    } finally {
      setSavingForm(false)
    }
  }

  const handleDeleteCommitment = async (item) => {
    const deleteOfflineLocally = () => {
      const nextEmps = employees.filter((e) => e.id !== item.id)
      const nextBills = fixedBills.filter((b) => b.id !== item.id)
      setEmployees(nextEmps)
      setFixedBills(nextBills)
      writeOfflineJsonCache(cacheKey, { employees: nextEmps, fixedBills: nextBills, breakEven })
      enqueueOfflineAction?.({ type: 'commitment_delete', commitmentId: item.id })
      addToast?.({ type: 'warning', title: 'Removed Locally (Offline)', message: `Removed "${item.name}". Will sync once online.` })
    }
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      deleteOfflineLocally()
      return
    }
    const res = await exbosApi.deleteCommitment(item.id)
    if (!res?.ok && (res?.offline || res?.status === 0)) {
      deleteOfflineLocally()
      return
    }
    if (res?.ok) {
      addToast?.({ type: 'info', title: 'Removed', message: `Removed "${item.name}" from monthly commitments.` })
      loadData()
    }
  }

  const openPayModal = (item) => {
    setPayTarget(item)
    const defaultAmt = item.remainingThisMonthRWF > 0 ? item.remainingThisMonthRWF : item.monthlyAmountRWF
    setPayAmount(defaultAmt ? String(defaultAmt) : '')
    setPayMethod('MTN MoMo')
    setPayNotes('')
  }

  const handleConfirmPayment = async (e) => {
    e.preventDefault()
    if (!payTarget) return
    const amt = parseNumericInput(payAmount)
    if (amt <= 0) return
    setPaying(true)
    const payPayload = {
      amountRWF: amt,
      paymentMethod: payMethod,
      notes: payNotes.trim(),
      monthKey,
      archId: activeArchId
    }
    const payOfflineLocally = () => {
      const updateList = (list) =>
        list.map((it) => {
          if (it.id !== payTarget.id) return it
          const nextPaid = Number(it.paidThisMonthRWF || 0) + amt
          const nextRem = Math.max(0, Number(it.monthlyAmountRWF || 0) - nextPaid)
          return {
            ...it,
            paidThisMonthRWF: nextPaid,
            remainingThisMonthRWF: nextRem,
            monthStatus: nextRem <= 0 ? 'Paid' : 'Partial',
            _pendingSync: true
          }
        })
      const nextEmps = updateList(employees)
      const nextBills = updateList(fixedBills)
      setEmployees(nextEmps)
      setFixedBills(nextBills)
      writeOfflineJsonCache(cacheKey, { employees: nextEmps, fixedBills: nextBills, breakEven })
      enqueueOfflineAction?.({ type: 'commitment_pay', commitmentId: payTarget.id, payload: payPayload })
      addToast?.({
        type: 'warning',
        title: 'Payment Saved Locally (Offline)',
        message: `Paid ${formatRWF(amt)} for ${payTarget.name}. Will sync automatically when online.`
      })
      setPayTarget(null)
    }
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        payOfflineLocally()
        return
      }
      const res = await exbosApi.payCommitment(payTarget.id, payPayload)
      if (!res?.ok && (res?.offline || res?.status === 0)) {
        payOfflineLocally()
        return
      }
      if (!res?.ok) {
        addToast?.({ type: 'error', title: 'Payment Failed', message: res?.data?.error || res?.error || 'Could not record payment.' })
        return
      }
      addToast?.({
        type: 'success',
        title: payTarget.kind === 'employee' ? 'Salary Payment Recorded' : 'Fixed Bill Paid',
        message: `Paid ${formatRWF(amt)} for ${payTarget.name}. Expenses & Where Is My Money updated.`
      })
      setPayTarget(null)
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('exbos:offline-synced'))
      }
      loadData()
    } finally {
      setPaying(false)
    }
  }

  // Live reactive monthly calculation combining server breakEven with local workspace sales/expenses & commitments
  const be = useMemo(() => {
    const totalSalaries = employees.reduce((s, e) => s + Number(e.monthlyAmountRWF || 0), 0)
    const totalFixedBills = fixedBills.reduce((s, b) => s + Number(b.monthlyAmountRWF || 0), 0)
    const totalMonthlyFixed = totalSalaries + totalFixedBills
    const paidFixed = [...employees, ...fixedBills].reduce(
      (s, c) => s + Math.min(Number(c.monthlyAmountRWF || 0), Number(c.paidThisMonthRWF || 0)),
      0
    )
    const remainingFixed = Math.max(0, totalMonthlyFixed - paidFixed)

    const ws = allWorkspaces?.[activeArchId] || {}
    const records = ws.records || {}
    const salesList = [
      ...(records.Sales || []),
      ...(records.ServiceJobs || []),
      ...(records.KitchenOrders || []),
      ...(records.MixedSales || [])
    ]
    const expensesList = records.Expenses || []
    const catalog = [...(records.Inventory || []), ...(records.Products || [])]
    const costByTitle = {}
    catalog.forEach((p) => {
      const t = String(p?.title || p?.name || '').trim().toLowerCase()
      if (t && costByTitle[t] === undefined) {
        costByTitle[t] = Number(p.purchasePriceRWF ?? p.unitCostRWF ?? p.costPerUnitRWF ?? 0)
      }
    })

    let localMonthSales = 0
    let localMonthGrossProfit = 0
    salesList.forEach((s) => {
      if (!s || typeof s !== 'object') return
      const bId = String(s.branchId || 'main').trim()
      if (activeBranchId && activeBranchId !== 'ALL' && bId !== activeBranchId) return
      const m = String(s.date || s.createdAt || s.timestamp || '').slice(0, 7)
      if (m !== monthKey) return
      const rev = Math.max(0, Number(s.amountRWF ?? s.totalAmount ?? 0))
      const qty = Math.max(1, Number(s.quantity ?? 1))
      const pKey = String(s.productTitle || s.title || s.name || '').trim().toLowerCase()
      const unitCost = Number(s.unitCostRWF ?? s.purchasePriceRWF ?? costByTitle[pKey] ?? 0)
      const gp =
        s.profitRWF !== undefined && Number(s.profitRWF) !== 0
          ? Number(s.profitRWF)
          : unitCost > 0
          ? rev - Math.round(unitCost * qty)
          : Math.round(rev * 0.35)
      localMonthSales += rev
      localMonthGrossProfit += gp
    })

    let localVarExpenses = 0
    expensesList.forEach((exp) => {
      if (!exp || typeof exp !== 'object') return
      const bId = String(exp.branchId || 'main').trim()
      if (activeBranchId && activeBranchId !== 'ALL' && bId !== activeBranchId) return
      const m = String(exp.monthKey || exp.date || exp.createdAt || '').slice(0, 7)
      if (m !== monthKey) return
      if (!exp.commitmentId) {
        localVarExpenses += Math.max(0, Number(exp.amountRWF || 0))
      }
    })

    const monthSalesRWF = Math.max(localMonthSales, Number(breakEven?.monthSalesRWF || 0))
    const monthGrossProfitRWF =
      localMonthSales > 0 ? Math.round(localMonthGrossProfit) : Number(breakEven?.monthGrossProfitRWF || 0)
    const monthVariableExpensesRWF =
      localVarExpenses > 0 ? Math.round(localVarExpenses) : Number(breakEven?.monthVariableExpensesRWF || 0)

    const totalMonthlyBurdenRWF = Math.round(totalMonthlyFixed + monthVariableExpensesRWF)
    const netMonthlyProfitOrLossRWF = Math.round(monthGrossProfitRWF - totalMonthlyBurdenRWF)
    const isProfitable = netMonthlyProfitOrLossRWF >= 0 && (monthGrossProfitRWF > 0 || totalMonthlyBurdenRWF === 0)
    const breakEvenPercent =
      totalMonthlyBurdenRWF > 0
        ? Math.min(100, Math.max(0, Math.round((monthGrossProfitRWF / totalMonthlyBurdenRWF) * 100)))
        : monthGrossProfitRWF > 0
        ? 100
        : 0
    const profitGapToBreakEvenRWF = Math.max(0, totalMonthlyBurdenRWF - monthGrossProfitRWF)
    const avgMarginRatio =
      monthSalesRWF > 0 && monthGrossProfitRWF > 0
        ? Math.max(0.1, Math.min(0.95, monthGrossProfitRWF / monthSalesRWF))
        : 0.35
    const salesNeededToBreakEvenRWF =
      profitGapToBreakEvenRWF > 0 ? Math.round(profitGapToBreakEvenRWF / avgMarginRatio) : 0
    const remainingDaysInMonth = Number(breakEven?.remainingDaysInMonth || 15)
    const dailySalesTargetToBreakEvenRWF =
      salesNeededToBreakEvenRWF > 0 ? Math.round(salesNeededToBreakEvenRWF / Math.max(1, remainingDaysInMonth)) : 0

    return {
      totalMonthlySalariesRWF: totalSalaries,
      totalMonthlyFixedBillsRWF: totalFixedBills,
      totalMonthlyFixedRWF: totalMonthlyFixed,
      paidFixedThisMonthRWF: paidFixed,
      remainingFixedThisMonthRWF: remainingFixed,
      monthSalesRWF,
      monthGrossProfitRWF,
      monthVariableExpensesRWF,
      totalMonthlyBurdenRWF,
      netMonthlyProfitOrLossRWF,
      profitGapToBreakEvenRWF,
      salesNeededToBreakEvenRWF,
      breakEvenPercent,
      isProfitable,
      remainingDaysInMonth,
      dailySalesTargetToBreakEvenRWF,
      avgMarginRatio
    }
  }, [employees, fixedBills, breakEven, allWorkspaces, activeArchId, activeBranchId, monthKey])

  // Idea 1: Expense & Overhead Affordability Diagnostic (Rent Burden, Payroll Burden, Safe Raise Buffer)
  const affordability = useMemo(() => {
    const gp = Math.max(0, be.monthGrossProfitRWF)
    const rentAndBills = be.totalMonthlyFixedBillsRWF
    const payroll = be.totalMonthlySalariesRWF
    const rentPct = gp > 0 ? Math.round((rentAndBills / gp) * 100) : rentAndBills > 0 ? 100 : 0
    const payrollPct = gp > 0 ? Math.round((payroll / gp) * 100) : payroll > 0 ? 100 : 0
    const totalBurdenPct = gp > 0 ? Math.round((be.totalMonthlyBurdenRWF / gp) * 100) : be.totalMonthlyBurdenRWF > 0 ? 100 : 0

    const rentVerdict =
      rentAndBills === 0
        ? { status: 'neutral', label: 'No Rent Added Yet', detail: 'Add your monthly shop rent to check if sales cover it easily.' }
        : gp >= rentAndBills && rentPct <= 25
        ? {
            status: 'safe',
            label: 'Easy to Afford',
            detail: `Rent & bills use ${rentPct}% of your monthly profit (very comfortable).`
          }
        : gp >= rentAndBills && rentPct <= 45
        ? {
            status: 'warning',
            label: 'Watch Carefully',
            detail: `Rent & bills use ${rentPct}% of profit. Grow sales before adding new bills.`
          }
        : {
            status: 'danger',
            label: 'Too High Right Now',
            detail:
              gp < rentAndBills
                ? `Rent is ${formatRWF(rentAndBills - gp, hideFinancials)} higher than profit earned so far.`
                : `Rent uses ${rentPct}% of your monthly profit.`
          }

    const payrollVerdict =
      payroll === 0
        ? { status: 'neutral', label: 'No Salaries Added Yet', detail: 'Add your workers to check if sales cover their salaries.' }
        : gp >= payroll && payrollPct <= 35
        ? {
            status: 'safe',
            label: 'Easy to Afford',
            detail: `Salaries use ${payrollPct}% of profit, leaving good money for you.`
          }
        : gp >= payroll && payrollPct <= 55
        ? {
            status: 'warning',
            label: 'Getting Tight',
            detail: `Salaries use ${payrollPct}% of profit. Increase sales before raising pay.`
          }
        : {
            status: 'danger',
            label: 'Higher Than Profit',
            detail:
              gp < payroll
                ? `Salaries are ${formatRWF(payroll - gp, hideFinancials)} higher than profit earned so far.`
                : `Salaries use ${payrollPct}% of your monthly profit.`
          }

    // Safe raise pool: keep at least 30% of gross profit as owner business buffer after all fixed + variable costs
    const targetOwnerReserveRWF = Math.round(gp * 0.3)
    const maxSafeAdditionalSalaryRWF = Math.max(0, Math.round(be.netMonthlyProfitOrLossRWF - targetOwnerReserveRWF))

    return {
      rentPct,
      payrollPct,
      totalBurdenPct,
      rentVerdict,
      payrollVerdict,
      targetOwnerReserveRWF,
      maxSafeAdditionalSalaryRWF
    }
  }, [be, hideFinancials])

  // Idea 2: "What-If" Salary Increase & New Hire Affordability Simulator
  const simEvaluation = useMemo(() => {
    const addAmt = Math.max(0, parseNumericInput(simAdditionalRWF))
    const targetEmp = employees.find((e) => e.id === simTargetId) || null
    const currentSalary = targetEmp ? Number(targetEmp.monthlyAmountRWF || 0) : 0
    const newSalary = currentSalary + addAmt
    const netBefore = be.netMonthlyProfitOrLossRWF
    const netAfter = netBefore - addAmt
    const canCurrentProfitCover = netAfter >= 0
    const isWithinSafeReserve = addAmt <= affordability.maxSafeAdditionalSalaryRWF && netAfter >= 0
    const extraSalesPerMonthRequired =
      addAmt > 0 ? Math.round(addAmt / Math.max(0.1, be.avgMarginRatio || 0.35)) : 0
    const extraSalesPerDayRequired = Math.round(extraSalesPerMonthRequired / 30)
    const profitShortfallIfAddedNow = netAfter < 0 ? Math.abs(netAfter) : 0
    const salesNeededToAvoidLoss =
      profitShortfallIfAddedNow > 0
        ? Math.round(profitShortfallIfAddedNow / Math.max(0.1, be.avgMarginRatio || 0.35))
        : 0

    return {
      addAmt,
      targetEmp,
      currentSalary,
      newSalary,
      netBefore,
      netAfter,
      canCurrentProfitCover,
      isWithinSafeReserve,
      extraSalesPerMonthRequired,
      extraSalesPerDayRequired,
      profitShortfallIfAddedNow,
      salesNeededToAvoidLoss
    }
  }, [simAdditionalRWF, simTargetId, employees, be, affordability])

  // Idea 3: Staff & Branch Salary-to-Work Productivity Scorecard ("Did Their Work Earn Their Salary?")
  const staffProductivity = useMemo(() => {
    const ws = allWorkspaces?.[activeArchId] || {}
    const records = ws.records || {}
    const salesList = [
      ...(records.Sales || []),
      ...(records.ServiceJobs || []),
      ...(records.KitchenOrders || []),
      ...(records.MixedSales || [])
    ]
    const catalog = [...(records.Inventory || []), ...(records.Products || [])]
    const costByTitle = {}
    catalog.forEach((p) => {
      const t = String(p?.title || p?.name || '').trim().toLowerCase()
      if (t && costByTitle[t] === undefined) {
        costByTitle[t] = Number(p.purchasePriceRWF ?? p.unitCostRWF ?? p.costPerUnitRWF ?? 0)
      }
    })

    const monthSalesRecords = salesList.filter((s) => {
      if (!s || typeof s !== 'object') return false
      const m = String(s.date || s.createdAt || s.timestamp || '').slice(0, 7)
      return m === monthKey
    })

    const empCountInBranch = {}
    employees.forEach((e) => {
      const b = String(e.branchId || activeBranchId || 'main').trim()
      empCountInBranch[b] = (empCountInBranch[b] || 0) + 1
    })

    return employees.map((emp) => {
      const empNameLow = String(emp.name || '').trim().toLowerCase()
      const empBranch = String(emp.branchId || activeBranchId || 'main').trim()
      const branchObj = branches.find((b) => b.id === empBranch)
      const branchName = branchObj?.name || (empBranch === 'main' ? 'Main HQ' : empBranch)
      const salary = Math.max(1, Number(emp.monthlyAmountRWF || 0))

      let directSalesCount = 0
      let directRevenueRWF = 0
      let directProfitRWF = 0
      const directDaysSet = new Set()

      let branchSalesCount = 0
      let branchRevenueRWF = 0
      let branchProfitRWF = 0
      const branchDaysSet = new Set()

      monthSalesRecords.forEach((s) => {
        const rev = Math.max(0, Number(s.amountRWF ?? s.totalAmount ?? 0))
        const qty = Math.max(1, Number(s.quantity ?? 1))
        const pKey = String(s.productTitle || s.title || s.name || '').trim().toLowerCase()
        const unitCost = Number(s.unitCostRWF ?? s.purchasePriceRWF ?? costByTitle[pKey] ?? 0)
        const gp =
          s.profitRWF !== undefined && Number(s.profitRWF) !== 0
            ? Number(s.profitRWF)
            : unitCost > 0
            ? rev - Math.round(unitCost * qty)
            : Math.round(rev * 0.35)
        const dayIso = String(s.date || s.createdAt || s.timestamp || '').slice(0, 10)
        const actor = String(s.recordedByName || s.cashierName || s.createdBy || '').trim().toLowerCase()
        const recBranch = String(s.branchId || 'main').trim()

        if (actor && empNameLow && (actor.includes(empNameLow) || empNameLow.includes(actor))) {
          directSalesCount += 1
          directRevenueRWF += rev
          directProfitRWF += gp
          if (dayIso) directDaysSet.add(dayIso)
        }
        if (recBranch === empBranch) {
          branchSalesCount += 1
          branchRevenueRWF += rev
          branchProfitRWF += gp
          if (dayIso) branchDaysSet.add(dayIso)
        }
      })

      // Use direct attributed sales if present; otherwise allocate branch's sales across staff in that branch
      const staffShareDivisor = Math.max(1, empCountInBranch[empBranch] || 1)
      const hasDirect = directSalesCount > 0
      const salesCount = hasDirect ? directSalesCount : Math.round(branchSalesCount / staffShareDivisor)
      const activeDays = hasDirect ? directDaysSet.size : branchDaysSet.size
      const revenueGeneratedRWF = hasDirect ? Math.round(directRevenueRWF) : Math.round(branchRevenueRWF / staffShareDivisor)
      const profitGeneratedRWF = hasDirect ? Math.round(directProfitRWF) : Math.round(branchProfitRWF / staffShareDivisor)

      const netContributionAfterSalaryRWF = profitGeneratedRWF - salary
      const returnMultiplier = Number((profitGeneratedRWF / salary).toFixed(2))
      const salaryCoveragePct = Math.min(300, Math.max(0, Math.round((profitGeneratedRWF / salary) * 100)))

      // Determine if work earned the salary and how much raise they can safely receive (up to 25% of net surplus above 2x salary)
      const recommendedMaxRaiseRWF =
        profitGeneratedRWF > salary * 2
          ? Math.round((profitGeneratedRWF - salary * 2) * 0.25)
          : 0

      let evaluationStatus = 'deficit'
      let evaluationLabel = 'Salary Not Yet Earned'
      let recommendation = `Needs ${formatRWF(Math.max(0, salary - profitGeneratedRWF), hideFinancials)} more profit to cover their monthly salary.`
      if (returnMultiplier >= 2.5) {
        evaluationStatus = 'raise_eligible'
        evaluationLabel = 'Earned Salary + Raise Eligible'
        recommendation = `Generated ${returnMultiplier}x their salary in profit. Safe performance raise / bonus pool: up to +${formatRWF(recommendedMaxRaiseRWF, hideFinancials)}.`
      } else if (returnMultiplier >= 1.0) {
        evaluationStatus = 'covered'
        evaluationLabel = 'Salary Earned & Covered'
        recommendation = `Covered 100% of salary plus +${formatRWF(netContributionAfterSalaryRWF, hideFinancials)} for rent & business profit.`
      }

      return {
        ...emp,
        branchName,
        hasDirectAttribution: hasDirect,
        salesCount,
        activeDays,
        revenueGeneratedRWF,
        profitGeneratedRWF,
        netContributionAfterSalaryRWF,
        returnMultiplier,
        salaryCoveragePct,
        recommendedMaxRaiseRWF,
        evaluationStatus,
        evaluationLabel,
        recommendation
      }
    })
  }, [employees, allWorkspaces, activeArchId, activeBranchId, monthKey, branches, hideFinancials])

  const handleApplySimulatedRaise = async () => {
    if (!simEvaluation.targetEmp || simEvaluation.addAmt <= 0) return
    setApplyingRaise(true)
    try {
      await handleUpdateCommitmentAmount(simEvaluation.targetEmp, simEvaluation.newSalary)
    } finally {
      setApplyingRaise(false)
    }
  }

  const activeList = activeTab === 'employees' ? employees : fixedBills

  return (
    <div className="space-y-4">
      {/* 1. LIVE MONTHLY BREAK-EVEN & LOSS/BENEFIT COMMAND CARD */}
      <div className="rounded-3xl border border-[#218DFF]/35 bg-gradient-to-br from-[#071644] via-[#040E2E] to-[#081A52] p-4 sm:p-6 shadow-xl space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-orbitron font-bold bg-[#218DFF]/20 text-[#9EDCFF] border border-[#218DFF]/35">
                <Target className="w-3.5 h-3.5" />
                MONTHLY SALARIES, RENT &amp; BILLS TRACKER
              </span>
              <span
                className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold uppercase ${
                  be.totalMonthlyBurdenRWF === 0 && be.monthGrossProfitRWF === 0
                    ? 'bg-white/10 text-slate-300'
                    : be.isProfitable
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                    : 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                }`}
              >
                {be.totalMonthlyBurdenRWF === 0 && be.monthGrossProfitRWF === 0
                  ? 'Add Salaries & Rent Below'
                  : be.isProfitable
                  ? 'All Bills Covered — Making Money'
                  : 'Still Working to Cover Monthly Bills'}
              </span>
            </div>
            <h3 className="font-orbitron text-base sm:text-lg font-extrabold text-white mt-1.5">
              Monthly Salaries &amp; Rent vs. Money Earned ({monthKey})
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <input
              type="month"
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-[#03091F] border border-white/20 text-xs font-semibold text-white"
            />
          </div>
        </div>

        {/* 4 Executive Break-Even KPIs */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-2xl bg-[#030B24]/80 border border-white/10 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
              Monthly Salaries + Rent
            </span>
            <div className="font-orbitron text-sm sm:text-base font-extrabold text-white">
              {mask(be.totalMonthlyFixedRWF)}
            </div>
            <span className="text-[10px] text-amber-300 block">
              Paid: {mask(be.paidFixedThisMonthRWF)} · Still Due: {mask(be.remainingFixedThisMonthRWF)}
            </span>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#030B24]/80 border border-white/10 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
              Profit on Sold Items
            </span>
            <div className="font-orbitron text-sm sm:text-base font-extrabold text-[#9EDCFF]">
              {mask(be.monthGrossProfitRWF)}
            </div>
            <span className="text-[10px] text-slate-400 block">
              From {mask(be.monthSalesRWF)} in sales
            </span>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#030B24]/80 border border-white/10 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold flex items-center gap-1">
              {be.isProfitable ? (
                <TrendingUp className="w-3 h-3 text-emerald-400" />
              ) : (
                <TrendingDown className="w-3 h-3 text-amber-300" />
              )}
              <span>{be.netMonthlyProfitOrLossRWF >= 0 ? 'Money Left for You' : 'Left to Cover Bills'}</span>
            </span>
            <div
              className={`font-orbitron text-sm sm:text-base font-extrabold ${
                be.netMonthlyProfitOrLossRWF >= 0 ? 'text-emerald-300' : 'text-amber-300'
              }`}
            >
              {be.netMonthlyProfitOrLossRWF >= 0
                ? `+${mask(be.netMonthlyProfitOrLossRWF)}`
                : mask(Math.abs(be.netMonthlyProfitOrLossRWF))}
            </div>
            <span className="text-[10px] text-slate-400 block">
              After salaries, rent + {mask(be.monthVariableExpensesRWF)} daily costs
            </span>
          </div>

          <div className="p-3.5 rounded-2xl bg-[#030B24]/80 border border-white/10 space-y-1">
            <span className="text-[10px] uppercase tracking-wider text-slate-400 font-bold block">
              Daily Sales Goal
            </span>
            <div className="font-orbitron text-sm sm:text-base font-extrabold text-amber-300">
              {be.isProfitable && be.totalMonthlyBurdenRWF > 0
                ? 'All Covered!'
                : mask(be.dailySalesTargetToBreakEvenRWF)}
            </div>
            <span className="text-[10px] text-slate-400 block">
              {be.isProfitable && be.totalMonthlyBurdenRWF > 0
                ? 'All salaries & rent covered'
                : `Per day over ${be.remainingDaysInMonth} day${be.remainingDaysInMonth === 1 ? '' : 's'} left`}
            </span>
          </div>
        </div>

        {/* Monthly Bills Coverage Progress */}
        <div className="p-3.5 rounded-2xl bg-[#030B24]/90 border border-white/10 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-bold text-white">
              Monthly Bills Covered So Far:{' '}
              <span className={be.isProfitable ? 'text-emerald-300' : 'text-[#9EDCFF]'}>
                {be.breakEvenPercent}%
              </span>
            </span>
            <span className="text-[11px] text-slate-300">
              {be.totalMonthlyBurdenRWF <= 0
                ? 'Add your workers and monthly rent below to track how easily your sales pay for them.'
                : be.isProfitable
                ? `All monthly costs are paid for! Money left for you so far: +${mask(be.netMonthlyProfitOrLossRWF)}.`
                : `You need ${mask(be.profitGapToBreakEvenRWF)} more profit (~${mask(be.salesNeededToBreakEvenRWF)} in sales) to finish covering this month's bills.`}
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-white/10 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-500 ${
                be.isProfitable
                  ? 'bg-gradient-to-r from-[#218DFF] to-emerald-400'
                  : 'bg-gradient-to-r from-amber-500 via-amber-400 to-[#218DFF]'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, be.breakEvenPercent))}%` }}
            />
          </div>
        </div>

        {/* YOUR TAKE-HOME MONEY SUMMARY (Simple Everyday Words) */}
        <div className="p-4 rounded-2xl bg-gradient-to-r from-[#041035] via-[#06184D] to-[#041035] border border-emerald-400/35 shadow-lg space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/10 pb-2.5">
            <div>
              <span className="text-[10px] font-orbitron font-bold uppercase tracking-wider text-emerald-300 block">
                YOUR MONEY SUMMARY · AFTER PAYING WORKERS, RENT &amp; BILLS
              </span>
              <h4 className="font-orbitron text-xs sm:text-sm font-extrabold text-white mt-0.5">
                How Much Money Is Left for You This Month ({monthKey})
              </h4>
            </div>
            <div className="flex items-center gap-2">
              <span
                className={`px-3 py-1 rounded-xl font-orbitron text-xs sm:text-sm font-extrabold border ${
                  be.netMonthlyProfitOrLossRWF >= 0
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                    : 'bg-amber-500/20 text-amber-200 border-amber-400/40'
                }`}
              >
                {be.netMonthlyProfitOrLossRWF >= 0
                  ? `Money Left for You: +${mask(be.netMonthlyProfitOrLossRWF)}`
                  : `Still Needed to Cover Bills: ${mask(Math.abs(be.netMonthlyProfitOrLossRWF))}`}
              </span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-xs">
            <div className="p-2.5 rounded-xl bg-[#03091F]/80 border border-white/10">
              <span className="text-[10px] text-slate-400 font-bold uppercase block">1. Money from Sales</span>
              <strong className="font-orbitron text-xs sm:text-sm text-white block mt-0.5">
                {mask(be.monthSalesRWF)}
              </strong>
              <span className="text-[10px] text-slate-400">All customer sales</span>
            </div>

            <div className="p-2.5 rounded-xl bg-[#03091F]/80 border border-white/10">
              <span className="text-[10px] text-slate-400 font-bold uppercase block">2. − Buying Cost</span>
              <strong className="font-orbitron text-xs sm:text-sm text-slate-200 block mt-0.5">
                −{mask(Math.max(0, be.monthSalesRWF - be.monthGrossProfitRWF))}
              </strong>
              <span className="text-[10px] text-[#9EDCFF]">
                = {mask(be.monthGrossProfitRWF)} Profit on Items
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-[#03091F]/80 border border-white/10">
              <span className="text-[10px] text-amber-300 font-bold uppercase block">3. − Worker Salaries</span>
              <strong className="font-orbitron text-xs sm:text-sm text-amber-300 block mt-0.5">
                −{mask(be.totalMonthlySalariesRWF)}
              </strong>
              <span className="text-[10px] text-slate-400">
                {employees.length} worker{employees.length === 1 ? '' : 's'} ({affordability.payrollPct}% of profit)
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-[#03091F]/80 border border-white/10">
              <span className="text-[10px] text-amber-300 font-bold uppercase block">4. − Rent &amp; Bills</span>
              <strong className="font-orbitron text-xs sm:text-sm text-amber-300 block mt-0.5">
                −{mask(be.totalMonthlyFixedBillsRWF)}
              </strong>
              <span className="text-[10px] text-slate-400">
                {fixedBills.length} monthly bill{fixedBills.length === 1 ? '' : 's'} ({affordability.rentPct}% of profit)
              </span>
            </div>

            <div className="p-2.5 rounded-xl bg-[#03091F]/80 border border-white/10">
              <span className="text-[10px] text-amber-200 font-bold uppercase block">5. − Daily Spending</span>
              <strong className="font-orbitron text-xs sm:text-sm text-amber-200 block mt-0.5">
                −{mask(be.monthVariableExpensesRWF)}
              </strong>
              <span className="text-[10px] text-slate-400">Transport &amp; small costs</span>
            </div>

            <div
              className={`p-2.5 rounded-xl border ${
                be.netMonthlyProfitOrLossRWF >= 0
                  ? 'bg-emerald-500/15 border-emerald-400/50'
                  : 'bg-amber-500/15 border-amber-400/50'
              }`}
            >
              <span className="text-[10px] font-extrabold uppercase block text-white">
                {be.netMonthlyProfitOrLossRWF >= 0 ? '6. = Money Left for You' : '6. = Left to Cover'}
              </span>
              <strong
                className={`font-orbitron text-xs sm:text-sm font-black block mt-0.5 ${
                  be.netMonthlyProfitOrLossRWF >= 0 ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {be.netMonthlyProfitOrLossRWF >= 0
                  ? `+${mask(be.netMonthlyProfitOrLossRWF)}`
                  : mask(Math.abs(be.netMonthlyProfitOrLossRWF))}
              </strong>
              <span className="text-[10px] text-slate-200">
                {be.netMonthlyProfitOrLossRWF >= 0
                  ? 'Yours to keep or grow shop'
                  : `Sell ~${mask(be.salesNeededToBreakEvenRWF)} more to cover`}
              </span>
            </div>
          </div>
        </div>

        {/* EXPENSE & SALARY COMFORT CHECK ("Can My Sales Easily Pay Rent & Salaries?") */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
          <div className="p-3 rounded-2xl bg-[#030B24]/90 border border-white/10 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase font-bold text-slate-400">Can Sales Pay Rent &amp; Bills?</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                  affordability.rentVerdict.status === 'safe'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                    : affordability.rentVerdict.status === 'warning'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                    : affordability.rentVerdict.status === 'danger'
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                    : 'bg-white/10 text-slate-300'
                }`}
              >
                {affordability.rentVerdict.label}
              </span>
            </div>
            <div className="font-orbitron text-xs sm:text-sm font-bold text-white">
              {mask(be.totalMonthlyFixedBillsRWF)} ({affordability.rentPct}% of Profit)
            </div>
            <p className="text-[11px] text-slate-300">{affordability.rentVerdict.detail}</p>
          </div>

          <div className="p-3 rounded-2xl bg-[#030B24]/90 border border-white/10 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase font-bold text-slate-400">Can Sales Pay Salaries?</span>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                  affordability.payrollVerdict.status === 'safe'
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                    : affordability.payrollVerdict.status === 'warning'
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                    : affordability.payrollVerdict.status === 'danger'
                    ? 'bg-rose-500/20 text-rose-300 border border-rose-400/30'
                    : 'bg-white/10 text-slate-300'
                }`}
              >
                {affordability.payrollVerdict.label}
              </span>
            </div>
            <div className="font-orbitron text-xs sm:text-sm font-bold text-white">
              {mask(be.totalMonthlySalariesRWF)} ({affordability.payrollPct}% of Profit)
            </div>
            <p className="text-[11px] text-slate-300">{affordability.payrollVerdict.detail}</p>
          </div>

          <div className="p-3 rounded-2xl bg-[#030B24]/90 border border-[#218DFF]/30 space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[10px] uppercase font-bold text-[#9EDCFF]">Safe Extra Money for Raises</span>
              <Calculator className="w-3.5 h-3.5 text-[#218DFF]" />
            </div>
            <div className="font-orbitron text-xs sm:text-sm font-bold text-emerald-300">
              {affordability.maxSafeAdditionalSalaryRWF > 0
                ? `Up to +${mask(affordability.maxSafeAdditionalSalaryRWF)}/mo`
                : '0 RWF (Grow Sales First)'}
            </div>
            <p className="text-[11px] text-slate-300">
              {affordability.maxSafeAdditionalSalaryRWF > 0
                ? `Still keeps ${mask(affordability.targetOwnerReserveRWF)} safe for you.`
                : 'Grow monthly sales first before adding extra salary costs.'}
            </p>
          </div>
        </div>

        {/* 2. 4-TAB SEGMENTED NAVIGATION (Zero Mobile Scroll Overload) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 pt-1">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5 p-1.5 rounded-2xl bg-[#030B24] border border-white/10 flex-1">
            <button
              type="button"
              onClick={() => setActiveTab('employees')}
              className={`px-2.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
                activeTab === 'employees' ? 'bg-[#218DFF] text-white shadow' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Employees &amp; Salaries ({employees.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('bills')}
              className={`px-2.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
                activeTab === 'bills' ? 'bg-[#218DFF] text-white shadow' : 'text-slate-300 hover:text-white'
              }`}
            >
              <Building2 className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Rent &amp; Fixed Bills ({fixedBills.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('simulator')}
              className={`px-2.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
                activeTab === 'simulator'
                  ? 'bg-emerald-500 text-slate-950 font-extrabold shadow'
                  : 'text-[#9EDCFF] hover:text-white'
              }`}
            >
              <Calculator className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Salary Raise Simulator</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('scorecard')}
              className={`px-2.5 py-2 rounded-xl text-[11px] sm:text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition ${
                activeTab === 'scorecard'
                  ? 'bg-emerald-500 text-slate-950 font-extrabold shadow'
                  : 'text-emerald-300 hover:text-white'
              }`}
            >
              <Award className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Salary vs. Work Scorecard</span>
            </button>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openAdd('employee')}
              className="flex-1 sm:flex-initial px-3 py-2 rounded-xl bg-[#218DFF] hover:bg-[#197be6] text-white text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Employee
            </button>
            <button
              type="button"
              onClick={() => openAdd('fixed_bill')}
              className="flex-1 sm:flex-initial px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-[#9EDCFF] text-xs font-bold inline-flex items-center justify-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> Add Rent / Bill
            </button>
          </div>
        </div>

        {/* Inline Add / Edit Form */}
        {showAddForm && (
          <form
            onSubmit={handleSaveCommitment}
            className="p-4 rounded-2xl bg-[#030B24] border border-[#218DFF]/40 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs"
          >
            <div className="lg:col-span-2">
              <label className="text-[10px] text-slate-400 block mb-1">
                {formKind === 'employee' ? 'Employee Full Name *' : 'Bill Title (e.g. Kigali Shop Rent) *'}
              </label>
              <input
                type="text"
                required
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder={formKind === 'employee' ? 'e.g. Alice Uwimana' : 'e.g. Main Shop Rent'}
                className="w-full px-3 py-2 rounded-xl bg-[#06143D] border border-white/15 text-white"
              />
            </div>

            <div>
              <label className="text-[10px] text-slate-400 block mb-1">
                {formKind === 'employee' ? 'Job Role' : 'Bill Category'}
              </label>
              {formKind === 'employee' ? (
                <input
                  type="text"
                  value={formRoleOrCat}
                  onChange={(e) => setFormRoleOrCat(e.target.value)}
                  placeholder="Cashier / Manager"
                  className="w-full px-3 py-2 rounded-xl bg-[#06143D] border border-white/15 text-white"
                />
              ) : (
                <select
                  value={formRoleOrCat}
                  onChange={(e) => setFormRoleOrCat(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#06143D] border border-white/15 text-white"
                >
                  {BILL_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <div>
              <label className="text-[10px] text-slate-400 block mb-1">Monthly Amount (RWF) *</label>
              <input
                type="text"
                required
                inputMode="numeric"
                value={formMonthlyAmt}
                onChange={(e) => setFormMonthlyAmt(formatWithCommas(e.target.value))}
                placeholder="e.g. 150,000"
                className="w-full px-3 py-2 rounded-xl bg-[#06143D] border border-white/15 text-emerald-300 font-mono font-bold"
              />
            </div>

            <div className="flex items-end gap-2">
              <button
                type="submit"
                disabled={savingForm}
                className="flex-1 py-2 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold cursor-pointer"
              >
                {savingForm ? 'Saving...' : editingCommitment ? 'Update Amount' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowAddForm(false)
                  setEditingCommitment(null)
                }}
                className="p-2 rounded-xl bg-white/10 text-slate-300 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </form>
        )}

        {/* TAB 3: SALARY RAISE & NEW EXPENSE AFFORDABILITY SIMULATOR */}
        {activeTab === 'simulator' && (
          <div className="p-4 rounded-2xl bg-[#030B24]/90 border border-emerald-400/35 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="font-orbitron text-xs sm:text-sm font-bold text-white flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-emerald-400" />
                  <span>Salary Increase &amp; New Expense Affordability Simulator</span>
                </h4>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  Test whether your monthly profit can handle adding money to an employee&apos;s salary (or hiring a new staff member) and see the exact sales required to earn it.
                </p>
              </div>
              <span
                className={`px-2.5 py-1 rounded-full text-[10px] font-extrabold ${
                  simEvaluation.isWithinSafeReserve
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                    : simEvaluation.canCurrentProfitCover
                    ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40'
                    : 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                }`}
              >
                {simEvaluation.isWithinSafeReserve
                  ? 'Affordable Within Safe Profit Reserve'
                  : simEvaluation.canCurrentProfitCover
                  ? 'Covered by Profit (Reduces Owner Buffer)'
                  : 'Exceeds Current Monthly Profit'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                  Select Employee or New Expense to Investigate
                </label>
                <select
                  value={simTargetId}
                  onChange={(e) => setSimTargetId(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-xl bg-[#06143D] border border-white/15 text-white font-semibold"
                >
                  <option value="NEW_HIRE">+ New Employee Hire / New Monthly Expense</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.name} ({emp.roleOrCategory}) — Current: {formatRWF(emp.monthlyAmountRWF)}/mo
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[10px] uppercase font-bold text-slate-400 block mb-1">
                  Additional Monthly Money to Add (RWF)
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  value={simAdditionalRWF}
                  onChange={(e) => setSimAdditionalRWF(formatWithCommas(e.target.value))}
                  placeholder="e.g. 30,000"
                  className="w-full px-3 py-2.5 rounded-xl bg-[#06143D] border border-emerald-400/40 text-emerald-300 font-mono font-bold"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
                <span className="text-[10px] uppercase text-slate-400 block">
                  {simEvaluation.targetEmp ? 'Salary Before → After' : 'Proposed Monthly Cost'}
                </span>
                <strong className="font-orbitron text-xs sm:text-sm text-white block mt-1">
                  {simEvaluation.targetEmp
                    ? `${mask(simEvaluation.currentSalary)} → ${mask(simEvaluation.newSalary)}`
                    : `+${mask(simEvaluation.addAmt)}/mo`}
                </strong>
                <span className="text-[10px] text-emerald-300">
                  +{mask(simEvaluation.addAmt)} monthly addition
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
                <span className="text-[10px] uppercase text-slate-400 block">Money Left for You (Before → After)</span>
                <strong
                  className={`font-orbitron text-xs sm:text-sm block mt-1 ${
                    simEvaluation.netAfter >= 0 ? 'text-emerald-300' : 'text-amber-300'
                  }`}
                >
                  {mask(simEvaluation.netBefore)} → {mask(simEvaluation.netAfter)}
                </strong>
                <span className="text-[10px] text-slate-300">
                  {simEvaluation.netAfter >= 0
                    ? 'Bills & salaries still covered'
                    : `Needs ${mask(simEvaluation.profitShortfallIfAddedNow)} more profit`}
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
                <span className="text-[10px] uppercase text-slate-400 block">Extra Monthly Sales to Earn It</span>
                <strong className="font-orbitron text-xs sm:text-sm text-[#9EDCFF] block mt-1">
                  +{mask(simEvaluation.extraSalesPerMonthRequired)}
                </strong>
                <span className="text-[10px] text-slate-300">
                  At your {Math.round((be.avgMarginRatio || 0.35) * 100)}% profit margin
                </span>
              </div>

              <div className="p-3 rounded-xl bg-white/[0.04] border border-white/10">
                <span className="text-[10px] uppercase text-slate-400 block">Extra Daily Sales Target</span>
                <strong className="font-orbitron text-xs sm:text-sm text-amber-300 block mt-1">
                  +{mask(simEvaluation.extraSalesPerDayRequired)}/day
                </strong>
                <span className="text-[10px] text-slate-300">
                  Required from staff work each day
                </span>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-[#06143D]/90 border border-[#218DFF]/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-[11px] text-slate-200">
                {simEvaluation.canCurrentProfitCover ? (
                  <span>
                    <strong>Verdict:</strong> Your current monthly profit covers this{' '}
                    <strong>+{mask(simEvaluation.addAmt)}</strong> increase and leaves{' '}
                    <strong className="text-emerald-300">{mask(simEvaluation.netAfter)}</strong> net profit. To keep your existing owner profit unchanged, require{' '}
                    <strong className="text-[#9EDCFF]">+{mask(simEvaluation.extraSalesPerDayRequired)}/day</strong> in additional sales.
                  </span>
                ) : (
                  <span>
                    <strong className="text-rose-300">Warning:</strong> Adding{' '}
                    <strong>+{mask(simEvaluation.addAmt)}</strong> right now pushes your monthly expenses above current profit by{' '}
                    <strong className="text-rose-300">{mask(simEvaluation.profitShortfallIfAddedNow)}</strong>. The business must first sell{' '}
                    <strong className="text-amber-300">+{mask(simEvaluation.salesNeededToAvoidLoss)}</strong> more this month to afford it.
                  </span>
                )}
              </div>

              {simEvaluation.targetEmp && simEvaluation.addAmt > 0 && (
                <button
                  type="button"
                  disabled={applyingRaise}
                  onClick={handleApplySimulatedRaise}
                  className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold shrink-0 cursor-pointer"
                >
                  {applyingRaise
                    ? 'Updating Salary...'
                    : `Apply New Salary (${mask(simEvaluation.newSalary)})`}
                </button>
              )}
            </div>
          </div>
        )}

        {/* TAB 4: STAFF & BRANCH SALARY-TO-WORK PRODUCTIVITY SCORECARD */}
        {activeTab === 'scorecard' && (
          <div className="p-4 rounded-2xl bg-[#030B24]/90 border border-white/10 space-y-3.5 text-xs">
            <div>
              <h4 className="font-orbitron text-xs sm:text-sm font-bold text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-emerald-400" />
                <span>Staff &amp; Branch Salary vs. Monthly Work &amp; Profit Scorecard ({monthKey})</span>
              </h4>
              <p className="text-[11px] text-slate-300 mt-0.5">
                Measures whether the work and profit generated by each employee/branch actually earned their monthly salary and identifies who qualifies for a salary increase.
              </p>
            </div>

            {staffProductivity.length === 0 ? (
              <div className="p-4 rounded-xl bg-white/[0.03] border border-white/10 text-center text-slate-400">
                No employees on payroll yet. Click &quot;Add Employee&quot; to measure their monthly work and profit against their salary.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {staffProductivity.map((sp) => (
                  <div
                    key={sp.id}
                    className="p-3.5 rounded-2xl bg-[#06143D]/70 border border-white/10 space-y-2.5 flex flex-col justify-between"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <strong className="text-sm text-white">{sp.name}</strong>
                          <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] text-[#9EDCFF]">
                            {sp.roleOrCategory}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-[#218DFF]/20 text-[10px] text-slate-200">
                            {sp.branchName}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {sp.salesCount} sales · {sp.activeDays} active day{sp.activeDays === 1 ? '' : 's'} worked in {monthKey}
                        </div>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
                          sp.evaluationStatus === 'raise_eligible'
                            ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/40'
                            : sp.evaluationStatus === 'covered'
                            ? 'bg-[#218DFF]/25 text-[#9EDCFF] border border-[#218DFF]/40'
                            : 'bg-rose-500/20 text-rose-300 border border-rose-400/40'
                        }`}
                      >
                        {sp.evaluationLabel}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-[11px]">
                      <div className="p-2 rounded-xl bg-black/25 border border-white/5">
                        <span className="text-[9px] uppercase text-slate-400 block">Monthly Salary</span>
                        <strong className="font-orbitron text-white">{mask(sp.monthlyAmountRWF)}</strong>
                      </div>
                      <div className="p-2 rounded-xl bg-black/25 border border-white/5">
                        <span className="text-[9px] uppercase text-slate-400 block">Profit Earned</span>
                        <strong className="font-orbitron text-emerald-300">{mask(sp.profitGeneratedRWF)}</strong>
                      </div>
                      <div className="p-2 rounded-xl bg-black/25 border border-white/5">
                        <span className="text-[9px] uppercase text-slate-400 block">Salary Return</span>
                        <strong
                          className={`font-orbitron ${
                            sp.returnMultiplier >= 1 ? 'text-emerald-300' : 'text-rose-300'
                          }`}
                        >
                          {sp.returnMultiplier}x ({sp.salaryCoveragePct}%)
                        </strong>
                      </div>
                    </div>

                    <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        style={{ width: `${Math.min(100, sp.salaryCoveragePct)}%` }}
                        className={`h-full rounded-full ${
                          sp.evaluationStatus === 'raise_eligible'
                            ? 'bg-emerald-400'
                            : sp.evaluationStatus === 'covered'
                            ? 'bg-[#218DFF]'
                            : 'bg-rose-500'
                        }`}
                      />
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/10">
                      <span className="text-[11px] text-slate-300 flex-1">{sp.recommendation}</span>
                      <button
                        type="button"
                        onClick={() => {
                          setSimTargetId(sp.id)
                          if (sp.recommendedMaxRaiseRWF > 0) {
                            setSimAdditionalRWF(formatWithCommas(String(sp.recommendedMaxRaiseRWF)))
                          }
                          setActiveTab('simulator')
                        }}
                        className="px-2.5 py-1 rounded-xl bg-white/10 hover:bg-white/20 text-[#9EDCFF] text-[10px] font-bold cursor-pointer shrink-0"
                      >
                        Simulate Raise
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 1 & TAB 2: EMPLOYEES & FIXED BILLS LIST */}
        {(activeTab === 'employees' || activeTab === 'bills') && (
          <>
            {loading ? (
              <div className="py-4 text-center text-xs text-slate-400">Loading monthly payroll &amp; fixed bills...</div>
            ) : activeList.length === 0 ? (
              <div className="p-4 rounded-2xl bg-[#030B24]/60 border border-white/10 text-center text-xs text-slate-300">
                {activeTab === 'employees'
                  ? 'No employees recorded yet. Click "Add Employee" to track monthly salaries and remaining payroll owed.'
                  : 'No monthly rent or fixed bills recorded yet. Click "Add Rent / Bill" to include them in your Break-Even calculator.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {activeList.map((item) => {
                  const isPaid = item.monthStatus === 'Paid'
                  const prodInfo =
                    item.kind === 'employee'
                      ? staffProductivity.find((sp) => sp.id === item.id)
                      : null
                  return (
                    <div
                      key={item.id}
                      className="p-3.5 rounded-2xl bg-[#030B24]/80 border border-white/10 flex flex-col justify-between gap-2.5"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-white text-sm">{item.name}</span>
                            <span className="px-2 py-0.5 rounded-full bg-white/10 text-[10px] text-[#9EDCFF]">
                              {item.roleOrCategory}
                            </span>
                            {prodInfo && (
                              <span
                                className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  prodInfo.returnMultiplier >= 1
                                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-400/30'
                                    : 'bg-amber-500/15 text-amber-300 border border-amber-400/30'
                                }`}
                              >
                                Work Return: {prodInfo.returnMultiplier}x
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400 mt-0.5">
                            Monthly: <strong className="text-white">{mask(item.monthlyAmountRWF)}</strong> · Paid:{' '}
                            <strong className="text-emerald-300">{mask(item.paidThisMonthRWF)}</strong> · Remaining:{' '}
                            <strong className={item.remainingThisMonthRWF > 0 ? 'text-amber-300' : 'text-emerald-300'}>
                              {mask(item.remainingThisMonthRWF)}
                            </strong>
                          </p>
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 inline-flex items-center gap-1 ${
                            isPaid
                              ? 'bg-emerald-500/20 text-emerald-300'
                              : item.monthStatus === 'Partial'
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-rose-500/20 text-rose-300'
                          }`}
                        >
                          {isPaid ? <CheckCircle2 className="w-3 h-3" /> : <Clock className="w-3 h-3" />}
                          {item.monthStatus}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/10">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openPayModal(item)}
                            className="px-3 py-1.5 rounded-xl bg-[#218DFF] hover:bg-[#197be6] text-white font-bold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <DollarSign className="w-3.5 h-3.5" />
                            <span>
                              {item.kind === 'employee'
                                ? isPaid
                                  ? 'Pay Bonus / Extra'
                                  : 'Pay Salary'
                                : isPaid
                                ? 'Record Payment'
                                : 'Pay Bill'}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditCommitment(item)}
                            className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-[#9EDCFF] font-bold inline-flex items-center gap-1 cursor-pointer"
                            title="Edit or increase monthly amount"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>{item.kind === 'employee' ? 'Adjust Salary' : 'Edit Bill'}</span>
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteCommitment(item)}
                          className="p-1.5 rounded-lg text-rose-300 hover:bg-rose-500/15 cursor-pointer"
                          title="Remove commitment"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Pay Salary / Pay Fixed Bill Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-[210] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <form
            onSubmit={handleConfirmPayment}
            className="w-full max-w-md rounded-3xl bg-[#06143D] border border-[#218DFF]/40 p-5 space-y-4 text-white shadow-2xl text-xs"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <h4 className="font-orbitron text-sm font-bold">
                  {payTarget.kind === 'employee' ? `Pay Salary — ${payTarget.name}` : `Pay Bill — ${payTarget.name}`}
                </h4>
                <p className="text-[11px] text-slate-300">
                  Remaining for {monthKey}: <strong>{mask(payTarget.remainingThisMonthRWF)}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="font-bold text-slate-200 block mb-1">Amount Paying Now (RWF)</label>
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  value={payAmount ? formatWithCommas(payAmount) : ''}
                  onChange={(e) => setPayAmount(e.target.value.replace(/[^0-9]/g, ''))}
                  className="w-full px-3 py-2 rounded-xl bg-[#03091F] border border-white/20 text-emerald-300 font-mono font-bold"
                />
              </div>
              <div>
                <label className="font-bold text-slate-200 block mb-1">Payment Method</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-[#03091F] border border-white/20 text-white"
                >
                  <option value="MTN MoMo">MTN MoMo</option>
                  <option value="Cash">Cash</option>
                  <option value="Airtel Money">Airtel Money</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                </select>
              </div>
              <div>
                <label className="font-bold text-slate-200 block mb-1">Note (Optional)</label>
                <input
                  type="text"
                  value={payNotes}
                  onChange={(e) => setPayNotes(e.target.value)}
                  placeholder="e.g. Mid-month salary advance"
                  className="w-full px-3 py-2 rounded-xl bg-[#03091F] border border-white/20 text-white"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="px-4 py-2 rounded-xl bg-white/10 text-slate-300 font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={paying}
                className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-orbitron font-extrabold cursor-pointer"
              >
                {paying ? 'Recording...' : 'Record Payment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}

