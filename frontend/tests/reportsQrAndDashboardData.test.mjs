/**
 * Comprehensive Unit Tests for Remaining Frontend Report, PDF/CSV, QR, Recommendation,
 * Widget, Dashboard Constants, Financial Dataset & Clean Zero-Demo Workspace Modules.
 */
import test from 'node:test'
import assert from 'node:assert/strict'

import {
  isDateInFilter,
  exportToCsv,
  buildRealPdfBytes,
  exportToTextPdf
} from '../src/components/dashboard/reports/reportUtils.js'
import { evaluateMakeSellRecommendations } from '../src/components/dashboard/make-and-sell/services/recommendationRules.js'
import {
  formatProductQrData,
  getQrCodeSvgUrl,
  getQrCodePngUrl
} from '../src/utils/qrCodeFormatters.js'
import { getAvailableWidgets } from '../src/components/dashboard/data/availableWidgets.js'
import {
  MODULE_ICONS,
  MODULE_SHORT_LABELS,
  DASHBOARD_QUICK_ACTIONS
} from '../src/components/dashboard/data/dashboardConstants.js'
import { FINANCIAL_DATASETS } from '../src/components/dashboard/data/financialDatasets.js'
import { INITIAL_DEMO_WORKSPACES } from '../src/data/demoWorkspaces.js'

const ALL_ARCH_IDS = [
  'buy-and-sell',
  'make-and-sell',
  'services',
  'agriculture',
  'food-and-hospitality',
  'hybrid'
]

function installMockDomForDownloads() {
  const captured = { blobs: [], downloads: [], clicked: 0, revoked: 0 }
  const prevDoc = globalThis.document
  const prevCreateObj = URL.createObjectURL
  const prevRevokeObj = URL.revokeObjectURL

  URL.createObjectURL = (blob) => {
    captured.blobs.push(blob)
    return `blob:mock-${captured.blobs.length}`
  }
  URL.revokeObjectURL = () => {
    captured.revoked++
  }
  globalThis.document = {
    body: {
      appendChild() {},
      removeChild() {}
    },
    createElement(tag) {
      const attrs = {}
      return {
        tagName: tag.toUpperCase(),
        setAttribute(k, v) {
          attrs[k] = v
          if (k === 'download') captured.downloads.push(v)
        },
        click() {
          captured.clicked++
        },
        attrs
      }
    }
  }

  return {
    captured,
    restore() {
      globalThis.document = prevDoc
      URL.createObjectURL = prevCreateObj
      URL.revokeObjectURL = prevRevokeObj
    }
  }
}

test('reportUtils: isDateInFilter evaluates Today, Yesterday, 7 Days, 30 Days, This Month, and Custom ranges accurately', () => {
  const now = new Date()
  const todayIso = now.toISOString()
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12, 0, 0).toISOString()
  const daysAgo5 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 5, 12, 0, 0).toISOString()
  const daysAgo20 = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 20, 12, 0, 0).toISOString()
  const lastYear = new Date(now.getFullYear() - 1, 0, 15, 12, 0, 0).toISOString()

  assert.equal(isDateInFilter('', 'Today'), true)
  assert.equal(isDateInFilter('not-a-date', 'Today'), true)
  assert.equal(isDateInFilter(todayIso, 'Today'), true)
  assert.equal(isDateInFilter(yest, 'Today'), false)
  assert.equal(isDateInFilter(yest, 'Yesterday'), true)
  assert.equal(isDateInFilter(todayIso, 'Yesterday'), false)
  assert.equal(isDateInFilter(daysAgo5, '7 Days'), true)
  assert.equal(isDateInFilter(daysAgo20, '7 Days'), false)
  assert.equal(isDateInFilter(daysAgo20, '30 Days'), true)
  assert.equal(isDateInFilter(lastYear, '30 Days'), false)
  assert.equal(isDateInFilter(todayIso, 'This Month'), true)
  assert.equal(isDateInFilter(lastYear, 'This Month'), false)
  assert.equal(isDateInFilter('2026-06-15T10:00:00Z', 'Custom', '2026-06-01', '2026-06-30'), true)
  assert.equal(isDateInFilter('2026-07-02T10:00:00Z', 'Custom', '2026-06-01', '2026-06-30'), false)
  assert.equal(isDateInFilter(lastYear, 'All Time'), true)
})

test('reportUtils: exportToCsv emits UTF-8 BOM, escapes quotes, computes function accessors, and includes summary totals', async () => {
  const dom = installMockDomForDownloads()
  try {
    exportToCsv(
      'Sales_Audit.csv',
      [
        { header: 'Item "Name"', key: 'title' },
        { header: 'Total (RWF)', accessor: (r) => r.qty * r.price }
      ],
      [{ title: 'Rice "Premium" 25kg', qty: 2, price: 25000 }],
      ['TOTAL', '50000']
    )

    assert.equal(dom.captured.clicked, 1)
    assert.equal(dom.captured.revoked, 1)
    assert.equal(dom.captured.downloads[0], 'Sales_Audit.csv')
    const csvText = await dom.captured.blobs[0].text()
    assert.ok(csvText.includes('"Item ""Name""","Total (RWF)"'))
    assert.ok(csvText.includes('"Rice ""Premium"" 25kg","50000"'))
    assert.ok(csvText.includes('"TOTAL","50000"'))
  } finally {
    dom.restore()
  }
})

test('reportUtils: buildRealPdfBytes & exportToTextPdf produce valid multi-page binary PDF 1.4 with ExBOS logo & escaping', () => {
  const manyRows = Array.from({ length: 48 }, (_, i) => ({
    title: `Item #${i + 1} — "Special" (Batch)`,
    amountRWF: `${(i + 1) * 1000} RWF`,
    status: 'Paid'
  }))

  const bytes = buildRealPdfBytes({
    title: 'Executive Profit & Loss — Q4',
    period: 'This Month',
    businessName: 'Kigali Retail & Trade',
    metaLines: ['Generated for RRA Audit'],
    summaryCards: [
      { label: 'Total Sales', value: '1,250,000 RWF' },
      { label: 'Net Profit', value: '380,000 RWF' }
    ],
    columns: [
      { header: 'Item', key: 'title' },
      { header: 'Amount', key: 'amountRWF' },
      { header: 'Status', key: 'status' }
    ],
    rows: manyRows,
    footerLines: ['Verified by ExBOS']
  })

  assert.ok(bytes instanceof Uint8Array && bytes.length > 2000)
  const pdfHeader = Buffer.from(bytes.slice(0, 12)).toString('latin1')
  const pdfTail = Buffer.from(bytes.slice(-40)).toString('latin1')
  const pdfFull = Buffer.from(bytes).toString('latin1')
  assert.ok(pdfHeader.startsWith('%PDF-1.4'))
  assert.ok(pdfTail.includes('%%EOF'))
  assert.ok(pdfFull.includes('/ImLogo Do'))
  assert.ok(pdfFull.includes('(Continued)'), 'Multi-page PDF should render continuation header')

  const dom = installMockDomForDownloads()
  try {
    exportToTextPdf('Monthly_Report.pdf', 'Monthly Report', 'Today', 'Kigali Shop', [], [], [])
    assert.equal(dom.captured.clicked, 1)
    assert.equal(dom.captured.downloads[0], 'Monthly_Report.pdf')
    assert.equal(dom.captured.blobs[0].type, 'application/pdf')
  } finally {
    dom.restore()
  }
})

test('recommendationRules: evaluates all 5 Make & Sell deterministic advisory rules accurately', () => {
  const recs = evaluateMakeSellRecommendations({
    rawMaterials: [
      { id: 'RM-1', title: 'Wheat Flour', quantity: 0, minimumStockLevel: 10, unit: 'kg' },
      { id: 'RM-2', title: 'Yeast Pack', quantity: 3, lowStockAlert: 5, unit: 'packs' },
      { id: 'RM-3', title: 'Salt', quantity: 50, lowStockAlert: 5, unit: 'kg' }
    ],
    shortages: [{ materialId: 'RM-1', name: 'Wheat Flour', required: 25, available: 0, shortage: 25, unit: 'kg' }],
    currentMarginPct: 16,
    targetMarginPct: 25,
    currentUnitCost: 1120,
    previousUnitCost: 1000,
    selectedProduct: { id: 'PROD-BREAD' },
    supplierPrices: [
      { materialId: 'RM-1', name: 'Wheat Flour', supplierName: 'Azam Millers', historicalPrice: 800, latestPrice: 950, unit: 'kg' }
    ]
  })

  const types = recs.map((r) => r.type)
  assert.deepEqual(types, [
    'LOW_STOCK',
    'LOW_STOCK',
    'INSUFFICIENT_MATERIALS',
    'LOW_MARGIN',
    'HIGH_PRODUCTION_COST',
    'POSSIBLE_SAVINGS'
  ])
  assert.equal(recs[0].severity, 'critical')
  assert.equal(recs[1].severity, 'warning')
  assert.equal(recs[4].data.diffPct, 12)
  assert.equal(recs[5].data.saving, 150)

  // Small (<5%) cost bump and healthy margin emit zero warnings
  const clean = evaluateMakeSellRecommendations({
    rawMaterials: [{ id: 'RM-3', title: 'Salt', quantity: 20, lowStockAlert: 5 }],
    currentMarginPct: 35,
    targetMarginPct: 25,
    currentUnitCost: 1020,
    previousUnitCost: 1000
  })
  assert.deepEqual(clean, [])
})

test('qrCodeFormatters: formats verified product QR payload and constructs SVG/PNG API URLs safely', () => {
  assert.equal(formatProductQrData(null), 'ExBOS Product')

  const payload = formatProductQrData(
    {
      title: 'Inyange Milk 1L',
      sku: 'SKU-MLK-1',
      category: { name: 'Dairy' },
      sellingPriceRWF: 1500,
      purchasePriceRWF: 1100,
      quantity: 24,
      unit: 'cartons'
    },
    'Kigali Mini Mart'
  )
  assert.ok(payload.includes('ExBOS PRODUCT VERIFIED'))
  assert.ok(payload.includes('Name: Inyange Milk 1L'))
  assert.ok(payload.includes('Category: Dairy'))
  assert.ok(payload.includes('Price: 1,500 RWF'))
  assert.ok(payload.includes('Unit Cost: 1,100 RWF'))
  assert.ok(payload.includes('Stock: 24 cartons'))
  assert.ok(payload.includes('Business: Kigali Mini Mart'))

  const svgUrl = getQrCodeSvgUrl('ExBOS #1 & Co', 6, 2)
  const pngUrl = getQrCodePngUrl('ExBOS #1 & Co', 10, 3)
  assert.ok(svgUrl.includes('/workspaces/qrcode?text=ExBOS%20%231%20%26%20Co&box_size=6&border=2&format=svg'))
  assert.ok(pngUrl.includes('/workspaces/qrcode?text=ExBOS%20%231%20%26%20Co&box_size=10&border=3&format=png'))
})

test('dashboard data modules: availableWidgets, dashboardConstants, financialDatasets & demoWorkspaces integrity', () => {
  // 1. availableWidgets: unique IDs, hideFinancials masking, action callbacks
  const navEvents = []
  const widgets = getAvailableWidgets({
    liveDashboardData: {
      totalSales: 450000,
      salesCount: 9,
      customerDebts: 75000,
      customersCount: 4,
      supplierDebts: 30000,
      suppliersCount: 2,
      totalPurchases: 200000,
      purchasesCount: 3
    },
    hideFinancials: false,
    handleModuleClick: (m) => navEvents.push(['mod', m]),
    setActivePage: (p) => navEvents.push(['page', p])
  })
  assert.ok(widgets.length >= 4)
  const uniqueIds = new Set(widgets.map((w) => w.id))
  assert.equal(uniqueIds.size, widgets.length, 'Every dashboard widget ID must be unique')
  assert.ok(widgets[0].getValue().includes('450,000'))
  widgets[0].onAction()
  assert.deepEqual(navEvents, [
    ['mod', 'Sales'],
    ['page', 'Sales Trends']
  ])

  const hiddenWidgets = getAvailableWidgets({
    liveDashboardData: { totalSales: 450000 },
    hideFinancials: true
  })
  assert.ok(!hiddenWidgets[0].getValue().includes('450,000'), 'hideFinancials must mask monetary totals')

  // 2. dashboardConstants: all 6 architectures have quick actions mapped to known icons/labels
  for (const arch of ALL_ARCH_IDS) {
    const actions = DASHBOARD_QUICK_ACTIONS[arch]
    assert.ok(Array.isArray(actions) && actions.length >= 3, `Quick actions missing for ${arch}`)
    for (const a of actions) {
      assert.ok(MODULE_ICONS[a.module], `Missing MODULE_ICONS entry for ${a.module}`)
      assert.ok(MODULE_SHORT_LABELS[a.module], `Missing MODULE_SHORT_LABELS entry for ${a.module}`)
    }
  }

  // 3. financialDatasets: all 6 architectures provide Days (7), Weeks (4), Months (12)
  for (const arch of ALL_ARCH_IDS) {
    const ds = FINANCIAL_DATASETS[arch]
    assert.ok(ds, `Missing FINANCIAL_DATASETS for ${arch}`)
    assert.equal(ds.Days.length, 7)
    assert.equal(ds.Weeks.length, 4)
    assert.equal(ds.Months.length, 12)
    assert.ok(ds.Months.every((row) => typeof row.income === 'number' && typeof row.expense === 'number'))
  }

  // 4. demoWorkspaces: all 6 architectures start 100% zero-demo clean
  assert.deepEqual(Object.keys(INITIAL_DEMO_WORKSPACES).sort(), [...ALL_ARCH_IDS].sort())
  for (const arch of ALL_ARCH_IDS) {
    const ws = INITIAL_DEMO_WORKSPACES[arch]
    assert.equal(ws.metrics.spendableRWF, 0)
    assert.equal(ws.metrics.monthlyRevenueRWF, 0)
    assert.ok(Object.values(ws.records).every((arr) => Array.isArray(arr) && arr.length === 0))
  }
})

