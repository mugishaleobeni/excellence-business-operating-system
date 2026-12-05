import test from 'node:test'
import assert from 'node:assert/strict'

import {
  calculateFinancialIntelligence,
  extractSalePaidAndRemaining,
  extractPurchaseFinancials,
  classifyPaymentChannel,
  assessPurchaseDecision
} from '../src/utils/financialIntelligenceEngine.js'
import { computeVatSplit, getNextRraDeadlines } from '../src/utils/rraTaxUtils.js'

test('extractSalePaidAndRemaining handles Paid, Credit/Unpaid, and Partial sales accurately', () => {
  const paid = extractSalePaidAndRemaining({
    amountRWF: 100000,
    paidAmountRWF: 100000,
    status: 'Paid in Full'
  })
  assert.equal(paid.total, 100000)
  assert.equal(paid.paid, 100000)
  assert.equal(paid.remaining, 0)

  const credit = extractSalePaidAndRemaining({
    amountRWF: 60000,
    paidAmountRWF: 0,
    remainingAmountRWF: 60000,
    status: 'Unpaid',
    paymentMethod: 'Customer Credit'
  })
  assert.equal(credit.total, 60000)
  assert.equal(credit.paid, 0)
  assert.equal(credit.remaining, 60000)

  const partial = extractSalePaidAndRemaining({
    amountRWF: 80000,
    paidAmountRWF: 30000,
    status: 'Partially Paid'
  })
  assert.equal(partial.total, 80000)
  assert.equal(partial.paid, 30000)
  assert.equal(partial.remaining, 50000)
})

test('calculateFinancialIntelligence verifies full Buy & Sell P&L, cash, receivables, and stock valuation', () => {
  const workspace = {
    architectureId: 'buy-and-sell',
    metrics: { openingCashRWF: 0, openingMomoRWF: 0, openingBankRWF: 0 },
    records: {
      Inventory: [
        { id: 'PRD-RICE', title: 'Rice 25kg', purchasePriceRWF: 25000, sellingPriceRWF: 35000, currentStock: 40 },
        { id: 'PRD-OIL', title: 'Cooking Oil 5L', purchasePriceRWF: 10000, sellingPriceRWF: 14000, currentStock: 35 },
        { id: 'PRD-NIKE', title: 'Nike Sneakers', purchasePriceRWF: 20000, sellingPriceRWF: 30000, currentStock: 8 }
      ],
      Sales: [
        {
          id: 'S1',
          productId: 'PRD-RICE',
          title: 'Rice 25kg',
          quantity: 10,
          amountRWF: 350000,
          paidAmountRWF: 350000,
          paymentMethod: 'Cash',
          status: 'Paid in Full'
        },
        {
          id: 'S2',
          productId: 'PRD-OIL',
          title: 'Cooking Oil 5L',
          quantity: 5,
          amountRWF: 70000,
          paidAmountRWF: 70000,
          paymentMethod: 'MTN MoMo Business',
          status: 'Paid in Full'
        },
        {
          id: 'S3',
          productId: 'PRD-NIKE',
          title: 'Nike Sneakers',
          quantity: 2,
          amountRWF: 60000,
          paidAmountRWF: 0,
          remainingAmountRWF: 60000,
          paymentMethod: 'Customer Credit',
          status: 'Unpaid'
        }
      ],
      Purchases: [
        {
          id: 'P1',
          productId: 'PRD-OIL',
          title: 'Cooking Oil 5L',
          quantity: 10,
          amountRWF: 100000,
          paidAmountRWF: 100000,
          paymentMethod: 'Cash',
          paymentStatus: 'Paid',
          deliveryStatus: 'Received'
        }
      ],
      Expenses: [
        { id: 'E1', title: 'Shop Rent', amountRWF: 50000, paymentMethod: 'Cash', status: 'Paid' },
        { id: 'E2', title: 'Electricity', amountRWF: 15000, paymentMethod: 'Cash', status: 'Paid' }
      ]
    }
  }

  // Linked transactions MUST NOT double-count revenue or expenses
  const linkedTransactions = [
    { id: 'TX-S1', recordId: 'S1', architectureId: 'buy-and-sell', type: 'INFLOW', amountRWF: 350000, sourceModule: 'Sales', account: 'Cash' },
    { id: 'TX-E1', recordId: 'E1', architectureId: 'buy-and-sell', type: 'OUTFLOW', amountRWF: 50000, sourceModule: 'Expenses', account: 'Cash' }
  ]

  const fin = calculateFinancialIntelligence({ workspace, transactions: linkedTransactions, archId: 'buy-and-sell' })

  assert.equal(fin.totalSalesRevenueRWF, 480000)
  assert.equal(fin.actualPaymentsReceivedRWF, 420000)
  assert.equal(fin.outstandingCustomerDebtsRWF, 60000)
  assert.equal(fin.costOfGoodsSoldRWF, 340000)
  assert.equal(fin.grossProfitRWF, 140000)
  assert.equal(fin.operatingExpensesRWF, 65000)
  assert.equal(fin.netProfitRWF, 75000)
  assert.equal(fin.availableBusinessCashRWF, 255000)
  assert.equal(fin.cashInHandRWF + fin.mobileMoneyBalanceRWF + fin.bankBalanceRWF, fin.availableBusinessCashRWF)
  // Stock value: (40*25k) + (35*10k) + (8*20k) = 1,510,000 RWF
  assert.equal(fin.stockValueRWF, 1510000)
  // Default operational reserve = 15% of 65,000 = 9,750
  assert.equal(fin.reservedOperationalFundsRWF, 9750)
  assert.equal(fin.availablePurchasingBudgetRWF, 255000 - 9750)
})

test('BUG-FIN-01 regression: below-cost clearance sale records true negative Gross Profit', () => {
  const workspace = {
    architectureId: 'buy-and-sell',
    records: {
      Inventory: [{ id: 'PRD-1', title: 'Clearance Jacket', purchasePriceRWF: 10000, sellingPriceRWF: 15000, currentStock: 5 }],
      Sales: [{ id: 'S-CLR', productId: 'PRD-1', title: 'Clearance Jacket', quantity: 1, amountRWF: 8000, paidAmountRWF: 8000, status: 'Paid in Full', paymentMethod: 'Cash' }],
      Purchases: [],
      Expenses: []
    }
  }
  const fin = calculateFinancialIntelligence({ workspace, transactions: [], archId: 'buy-and-sell' })
  assert.equal(fin.totalSalesRevenueRWF, 8000)
  assert.equal(fin.costOfGoodsSoldRWF, 10000)
  assert.equal(fin.grossProfitRWF, -2000)
  assert.equal(fin.netProfitRWF, -2000)
})

test('BUG-FIN-02 regression: zero reconciled liquid cash zeroes all channel balances', () => {
  const workspace = {
    architectureId: 'buy-and-sell',
    records: {
      Inventory: [],
      Sales: [{ id: 'S1', title: 'Item', quantity: 1, amountRWF: 50000, paidAmountRWF: 50000, paymentMethod: 'Cash', status: 'Paid in Full' }],
      Purchases: [],
      Expenses: [{ id: 'E1', title: 'Big Bill', amountRWF: 60000, paymentMethod: 'MTN MoMo Business', status: 'Paid' }]
    }
  }
  const fin = calculateFinancialIntelligence({ workspace, transactions: [], archId: 'buy-and-sell' })
  assert.equal(fin.availableBusinessCashRWF, 0)
  assert.equal(fin.cashInHandRWF, 0)
  assert.equal(fin.mobileMoneyBalanceRWF, 0)
  assert.equal(fin.bankBalanceRWF, 0)
})

test('Owner capital injection and customer debt collection reconcile cash without inflating revenue', () => {
  const workspace = {
    architectureId: 'buy-and-sell',
    records: {
      Inventory: [],
      Sales: [
        { id: 'S-CR', title: 'Credit Sale', quantity: 1, amountRWF: 100000, paidAmountRWF: 0, remainingAmountRWF: 100000, status: 'Unpaid', paymentMethod: 'Customer Credit' }
      ],
      Purchases: [],
      Expenses: []
    }
  }
  const txs = [
    { id: 'TX-CAP', architectureId: 'buy-and-sell', type: 'INFLOW', amountRWF: 200000, isCapitalInjection: true, category: 'Owner Capital', account: 'Bank Transfer' },
    { id: 'TX-COL', architectureId: 'buy-and-sell', type: 'INFLOW', amountRWF: 40000, isCustomerCollection: true, category: 'Debt Collection', account: 'MTN MoMo' }
  ]
  const fin = calculateFinancialIntelligence({ workspace, transactions: txs, archId: 'buy-and-sell' })
  assert.equal(fin.totalSalesRevenueRWF, 100000)
  assert.equal(fin.capitalInjectionsRWF, 200000)
  assert.equal(fin.actualPaymentsReceivedRWF, 40000)
  assert.equal(fin.outstandingCustomerDebtsRWF, 60000)
  assert.equal(fin.availableBusinessCashRWF, 240000)
})

test('assessPurchaseDecision flags affordable vs over-budget purchases accurately', () => {
  const workspace = {
    architectureId: 'buy-and-sell',
    metrics: { openingCashRWF: 100000 },
    records: { Inventory: [], Sales: [], Purchases: [], Expenses: [] }
  }
  const safe = assessPurchaseDecision({
    draftPurchase: { title: 'Sugar', quantity: 10, unitCostRWF: 2000, amountRWF: 20000, paymentMethod: 'Cash' },
    workspace,
    transactions: [],
    archId: 'buy-and-sell'
  })
  assert.equal(safe.affordability.isAffordable, true)
  assert.equal(safe.affordability.purchaseShortfallRWF, 0)

  const risky = assessPurchaseDecision({
    draftPurchase: { title: 'Bulk Rice', quantity: 10, unitCostRWF: 25000, amountRWF: 250000, paymentMethod: 'Cash' },
    workspace,
    transactions: [],
    archId: 'buy-and-sell'
  })
  assert.equal(risky.affordability.isAffordable, false)
  assert.ok(risky.affordability.purchaseShortfallRWF > 0)
})

test('RRA Tax formulas (VAT 18% inclusive/exclusive, 3% turnover, exempt, and deadlines)', () => {
  const inc = computeVatSplit(118000, 'vat_18', 'inclusive', 'standard')
  assert.equal(inc.netAmount, 100000)
  assert.equal(inc.vatAmount, 18000)
  assert.equal(inc.totalAmount, 118000)

  const exc = computeVatSplit(100000, 'vat_18', 'exclusive', 'standard')
  assert.equal(exc.netAmount, 100000)
  assert.equal(exc.vatAmount, 18000)
  assert.equal(exc.totalAmount, 118000)

  const small = computeVatSplit(100000, 'turnover_3', 'inclusive', 'standard')
  assert.equal(small.vatAmount, 0)
  assert.equal(small.netAmount, 100000)

  const exempt = computeVatSplit(100000, 'vat_18', 'inclusive', 'exempt')
  assert.equal(exempt.vatAmount, 0)

  const dl = getNextRraDeadlines(new Date(2026, 11, 5))
  assert.equal(dl.daysUntilMonthly, 10)
  assert.equal(dl.daysUntilIqp, 26)
})

test('classifyPaymentChannel and extractPurchaseFinancials normalize channels and open POs', () => {
  assert.equal(classifyPaymentChannel('MTN MoMo Business'), 'momo')
  assert.equal(classifyPaymentChannel('Bank of Kigali'), 'bank')
  assert.equal(classifyPaymentChannel('Cash in Hand'), 'cash')
  assert.equal(classifyPaymentChannel('Customer Credit'), 'credit')

  const openPo = extractPurchaseFinancials({
    quantity: 10,
    amountRWF: 150000,
    paidAmountRWF: 50000,
    deliveryStatus: 'Ordered',
    paymentStatus: 'Partial'
  })
  assert.equal(openPo.isOpenPo, true)
  assert.equal(openPo.pendingQty, 10)
  assert.equal(openPo.paid, 50000)
  assert.equal(openPo.remaining, 100000)
})
