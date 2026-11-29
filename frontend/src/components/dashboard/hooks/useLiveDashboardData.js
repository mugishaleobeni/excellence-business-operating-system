import { useMemo } from 'react'
import { calculateFinancialIntelligence } from '../../../utils/financialIntelligenceEngine'

export const OVERVIEW_PERIOD_OPTIONS = [
  'Today',
  'This week',
  'This month',
  '3 months',
  '6 months',
  '12 months',
  'Custom'
]

function parseRecordDate(rec) {
  if (!rec || typeof rec !== 'object') return null
  const raw =
    rec.date ||
    rec.createdAt ||
    rec.timestamp ||
    rec.updatedAt ||
    (rec.monthKey ? `${rec.monthKey}-01` : '')
  if (!raw) return null
  const str = String(raw).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const [y, m, d] = str.split('-').map(Number)
    return new Date(y, m - 1, d, 12, 0, 0)
  }
  const dt = new Date(str)
  return isNaN(dt.getTime()) ? null : dt
}

export function isRecordInOverviewPeriod(rec, period = 'This month', customStart = '', customEnd = '') {
  if (!period || period === 'All Time') return true
  const itemDate = parseRecordDate(rec)
  if (!itemDate) return true

  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0)
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)

  switch (period) {
    case 'Today': {
      return itemDate >= todayStart && itemDate <= todayEnd
    }
    case 'This week': {
      const dayOfWeek = todayStart.getDay() // 0 (Sun) - 6 (Sat)
      const diffToMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1
      const weekStart = new Date(todayStart)
      weekStart.setDate(todayStart.getDate() - diffToMonday)
      return itemDate >= weekStart && itemDate <= todayEnd
    }
    case 'This month': {
      const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0)
      const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999)
      return itemDate >= monthStart && itemDate <= monthEnd
    }
    case '3 months': {
      const start3m = new Date(todayStart)
      start3m.setDate(todayStart.getDate() - 89)
      return itemDate >= start3m && itemDate <= todayEnd
    }
    case '6 months': {
      const start6m = new Date(todayStart)
      start6m.setDate(todayStart.getDate() - 179)
      return itemDate >= start6m && itemDate <= todayEnd
    }
    case '12 months': {
      const start12m = new Date(todayStart)
      start12m.setDate(todayStart.getDate() - 364)
      return itemDate >= start12m && itemDate <= todayEnd
    }
    case 'Custom': {
      if (!customStart && !customEnd) return true
      const start = customStart ? new Date(`${customStart}T00:00:00`) : new Date(0)
      const end = customEnd ? new Date(`${customEnd}T23:59:59.999`) : new Date(8640000000000000)
      return itemDate >= start && itemDate <= end
    }
    default:
      return true
  }
}

const TIME_FILTERED_BUCKETS = [
  'Sales',
  'Jobs',
  'ServiceJobs',
  'KitchenOrders',
  'GuestFolios',
  'MixedSales',
  'Purchases',
  'Expenses',
  'Production',
  'BatchRuns'
]

export function useLiveDashboardData({
  activeWorkspace = {},
  activeDemoWorkspace = {},
  archTransactions = [],
  demoMetrics = {},
  activeArchId = 'buy-and-sell',
  overviewPeriod = 'This month',
  overviewCustomStart = '',
  overviewCustomEnd = ''
}) {
  return useMemo(() => {
    const ws = activeWorkspace?.records ? activeWorkspace : activeDemoWorkspace
    const rawRecords = ws.records || {}

    const filteredRecords = { ...rawRecords }
    for (const bucket of TIME_FILTERED_BUCKETS) {
      if (Array.isArray(rawRecords[bucket])) {
        filteredRecords[bucket] = rawRecords[bucket].filter((r) =>
          isRecordInOverviewPeriod(r, overviewPeriod, overviewCustomStart, overviewCustomEnd)
        )
      }
    }

    const filteredTransactions = Array.isArray(archTransactions)
      ? archTransactions.filter((tx) =>
          isRecordInOverviewPeriod(tx, overviewPeriod, overviewCustomStart, overviewCustomEnd)
        )
      : []

    const filteredWorkspace = {
      ...ws,
      records: filteredRecords
    }

    const salesList = Array.isArray(filteredRecords['Sales']) ? filteredRecords['Sales'] : []
    const purchasesList = Array.isArray(filteredRecords['Purchases']) ? filteredRecords['Purchases'] : []
    const expensesList = Array.isArray(filteredRecords['Expenses']) ? filteredRecords['Expenses'] : []
    const inventoryList = Array.isArray(rawRecords['Inventory'])
      ? rawRecords['Inventory']
      : Array.isArray(rawRecords['Products'])
      ? rawRecords['Products']
      : []
    const customersList = Array.isArray(rawRecords['Customers']) ? rawRecords['Customers'] : []
    const suppliersList = Array.isArray(rawRecords['Suppliers']) ? rawRecords['Suppliers'] : []
    const productionList = Array.isArray(filteredRecords['Production']) ? filteredRecords['Production'] : []

    const resolvedArchId = ws.architectureId || activeArchId || 'buy-and-sell'
    const fin = calculateFinancialIntelligence({
      workspace: filteredWorkspace,
      transactions: filteredTransactions,
      archId: resolvedArchId
    })

    return {
      // Active period metadata
      overviewPeriod,
      overviewCustomStart,
      overviewCustomEnd,

      // Core Dashboard Metrics (reconciled from period-filtered records & payment statuses)
      totalSales: fin.totalSalesRevenueRWF,
      moneyReceived: fin.actualPaymentsReceivedRWF,
      totalPurchases: fin.totalPurchasesRWF,
      paidPurchasesOutflow: fin.paidPurchasesOutflowRWF,
      totalExpenses: fin.operatingExpensesRWF,
      cogsRWF: fin.costOfGoodsSoldRWF,
      grossProfit: fin.grossProfitRWF,
      netProfit: fin.netProfitRWF,
      customerDebts: fin.outstandingCustomerDebtsRWF,
      supplierDebts: fin.outstandingSupplierDebtsRWF,
      stockValue: fin.stockValueRWF,

      // Liquid Cash & Purchasing Intelligence Metrics
      spendable: fin.availableBusinessCashRWF,
      availableCash: fin.availableBusinessCashRWF,
      cashInHandRWF: fin.cashInHandRWF,
      mobileMoneyBalanceRWF: fin.mobileMoneyBalanceRWF,
      bankBalanceRWF: fin.bankBalanceRWF,
      purchaseCommitments: fin.purchaseCommitmentsRWF,
      openPurchaseOrdersCount: fin.openPurchaseOrdersCount,
      reservedOperationalFunds: fin.reservedOperationalFundsRWF,
      availablePurchasingBudget: fin.availablePurchasingBudgetRWF,

      // Record Counts
      customersCount: customersList.length,
      suppliersCount: suppliersList.length,
      salesCount: salesList.length,
      purchasesCount: purchasesList.length,
      inventoryCount: inventoryList.length,
      productionCount: productionList.length,
      financialIntelligence: fin
    }
  }, [
    activeWorkspace,
    activeDemoWorkspace,
    archTransactions,
    demoMetrics,
    activeArchId,
    overviewPeriod,
    overviewCustomStart,
    overviewCustomEnd
  ])
}
