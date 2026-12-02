/**
 * EXBOS — Automated Frontend Financial Engine, Tax, PDF & PWA Audit Script
 * Runs cleanly under Node ESM with zero external test dependencies.
 */
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  calculateFinancialIntelligence,
  classifyPaymentChannel
} from '../src/utils/financialIntelligenceEngine.js'
import { computeVatSplit } from '../src/utils/rraTaxUtils.js'
import { buildRealPdfBytes } from '../src/components/dashboard/reports/reportUtils.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const FRONTEND_ROOT = path.resolve(__dirname, '..')

const results = []
function test(id, name, fn) {
  try {
    fn()
    results.push({ id, name, status: 'PASS' })
    console.log(`[PASS] ${id}: ${name}`)
  } catch (err) {
    results.push({ id, name, status: 'FAIL', error: err.message })
    console.error(`[FAIL] ${id}: ${name}\n   -> ${err.message}`)
  }
}

// 1. Controlled Financial Verification Scenario (Frontend Engine)
test('FE-FIN-01', 'Controlled Financial Scenario (10@5,000 buy, 4@8,000 sell, 5,000 exp)', () => {
  const workspace = {
    architectureId: 'make-and-sell',
    records: {
      Products: [
        {
          id: 'PROD-CTRL-1',
          title: 'QA Controlled Cake',
          quantity: 6,
          currentStock: 6,
          purchasePriceRWF: 5000,
          unitCostRWF: 5000,
          sellingPriceRWF: 8000,
          lowStockAlert: 2
        }
      ],
      Purchases: [
        {
          id: 'PUR-CTRL-1',
          productId: 'PROD-CTRL-1',
          productTitle: 'QA Controlled Cake',
          quantity: 10,
          unitPriceRWF: 5000,
          amountRWF: 50000,
          paidAmountRWF: 50000,
          remainingAmountRWF: 0,
          status: 'Paid in Full',
          deliveryStatus: 'Received',
          paymentMethod: 'Cash'
        }
      ],
      Sales: [
        {
          id: 'SALE-CTRL-1',
          productId: 'PROD-CTRL-1',
          productTitle: 'QA Controlled Cake',
          quantity: 4,
          unitPriceRWF: 8000,
          unitCostRWF: 5000,
          amountRWF: 32000,
          paidAmountRWF: 32000,
          remainingAmountRWF: 0,
          status: 'Paid in Full',
          paymentMethod: 'Cash'
        }
      ],
      Expenses: [
        {
          id: 'EXP-RENT',
          title: 'Shop Rent',
          category: 'Rent',
          amountRWF: 3000,
          status: 'Paid',
          paymentMethod: 'Cash'
        },
        {
          id: 'EXP-TRANS',
          title: 'Transport',
          category: 'Transport',
          amountRWF: 2000,
          status: 'Paid',
          paymentMethod: 'Cash'
        }
      ]
    }
  }

  const fin = calculateFinancialIntelligence({ workspace, transactions: [] })
  assert.equal(fin.totalSalesRevenueRWF, 32000, `Expected Sales 32000, got ${fin.totalSalesRevenueRWF}`)
  assert.equal(fin.actualPaymentsReceivedRWF, 32000, `Expected Cash Received 32000, got ${fin.actualPaymentsReceivedRWF}`)
  assert.equal(fin.costOfGoodsSoldRWF, 20000, `Expected COGS 20000, got ${fin.costOfGoodsSoldRWF}`)
  assert.equal(fin.grossProfitRWF, 12000, `Expected Gross Profit 12000, got ${fin.grossProfitRWF}`)
  assert.equal(fin.operatingExpensesRWF, 5000, `Expected Operating Expenses 5000, got ${fin.operatingExpensesRWF}`)
  assert.equal(fin.netProfitRWF, 7000, `Expected Net Profit 7000, got ${fin.netProfitRWF}`)
  assert.equal(fin.stockValueRWF, 30000, `Expected Inventory Valuation 30000, got ${fin.stockValueRWF}`)
  assert.equal(fin.outstandingCustomerDebtsRWF, 0)
  assert.equal(fin.outstandingSupplierDebtsRWF, 0)
})

// 2. Credit Sales, Partial Payments, Supplier Debt & Non-Double-Counting
test('FE-FIN-02', 'Credit Sales, Partial Payments, Supplier Debt & Zero Double-Counting', () => {
  const workspace = {
    architectureId: 'make-and-sell',
    records: {
      Inventory: [
        { id: 'P1', title: 'Flour 50kg', quantity: 5, currentStock: 5, purchasePriceRWF: 40000, sellingPriceRWF: 50000 }
      ],
      Purchases: [
        {
          id: 'PUR-1',
          productId: 'P1',
          quantity: 2,
          amountRWF: 100000,
          paidAmountRWF: 40000,
          remainingAmountRWF: 60000,
          status: 'Part-paid',
          deliveryStatus: 'Received',
          paymentMethod: 'Bank Transfer'
        }
      ],
      Sales: [
        {
          id: 'S-UNPAID',
          productId: 'P1',
          quantity: 2,
          amountRWF: 100000,
          paidAmountRWF: 0,
          remainingAmountRWF: 100000,
          status: 'Unpaid (Credit Book / Debt)',
          paymentMethod: 'Customer Credit'
        },
        {
          id: 'S-PART',
          productId: 'P1',
          quantity: 1,
          amountRWF: 50000,
          paidAmountRWF: 20000,
          remainingAmountRWF: 30000,
          status: 'Part-paid',
          paymentMethod: 'MTN MoMo Business'
        }
      ],
      Expenses: [
        { id: 'E1', title: 'Electricity', category: 'Utilities', amountRWF: 10000, status: 'Paid', paymentMethod: 'Airtel Money' }
      ]
    }
  }
  const txs = [
    { id: 'TX-E1', recordId: 'E1', sourceModule: 'Expenses', type: 'out', amountRWF: 10000, account: 'Airtel Money' }
  ]
  const fin = calculateFinancialIntelligence({ workspace, transactions: txs })
  assert.equal(fin.totalSalesRevenueRWF, 150000)
  assert.equal(fin.actualPaymentsReceivedRWF, 20000)
  assert.equal(fin.outstandingCustomerDebtsRWF, 130000)
  assert.equal(fin.outstandingSupplierDebtsRWF, 60000)
  assert.equal(fin.operatingExpensesRWF, 10000)
})

// 3. Payment Channel Classification (Cash, Bank, MTN MoMo, Airtel Money)
test('FE-FIN-03', 'Payment Channel Classification (Cash / Bank / MTN MoMo / Airtel Money)', () => {
  assert.equal(classifyPaymentChannel('Cash'), 'cash')
  assert.equal(classifyPaymentChannel('MTN MoMo Business'), 'momo')
  assert.equal(classifyPaymentChannel('Airtel Money'), 'momo')
  assert.equal(classifyPaymentChannel('Bank Transfer (BK / BPR)'), 'bank')
})

// 4. RRA Tax Engine (VAT 18% Inclusive/Exclusive & Turnover 3%)
test('FE-TAX-01', 'RRA VAT 18% Inclusive & Exclusive Split Accuracy', () => {
  const inc = computeVatSplit(118000, 'vat_18', 'inclusive', 'standard')
  assert.equal(inc.netAmount, 100000)
  assert.equal(inc.vatAmount, 18000)
  assert.equal(inc.totalAmount, 118000)

  const exc = computeVatSplit(100000, 'vat_18', 'exclusive', 'standard')
  assert.equal(exc.netAmount, 100000)
  assert.equal(exc.vatAmount, 18000)
  assert.equal(exc.totalAmount, 118000)
})

// 5. Real Binary PDF 1.4 Generator Verification
test('FE-DOC-01', 'Real Binary PDF 1.4 Generation with ExBOS Logo XObject', () => {
  const pdfBytes = buildRealPdfBytes({
    title: 'QA Stock Report',
    period: 'This Month',
    businessName: 'QA Artisan Bakery',
    summaryCards: [{ title: 'Net Profit', value: '7,000 RWF' }],
    columns: [{ header: 'Product', key: 'product' }, { header: 'Qty', key: 'qty' }],
    rows: [{ product: 'QA Controlled Cake', qty: 6 }]
  })
  assert.ok(pdfBytes instanceof Uint8Array && pdfBytes.length > 500, 'PDF bytes must be non-empty Uint8Array')
  const head = Buffer.from(pdfBytes.slice(0, 8)).toString('ascii')
  const tail = Buffer.from(pdfBytes.slice(-16)).toString('ascii')
  assert.ok(head.startsWith('%PDF-1.4'), `Expected %PDF-1.4 header, got ${head}`)
  assert.ok(tail.includes('%%EOF'), 'Expected %%EOF trailer')
})

// 6. CashMovementReportView Zero Phantom Default Balances Check
test('FE-FIN-04', 'CashMovementReportView Zero Hardcoded Phantom Balances', () => {
  const src = fs.readFileSync(
    path.join(FRONTEND_ROOT, 'src/components/dashboard/reports/CashMovementReportView.jsx'),
    'utf8'
  )
  assert.ok(!src.includes('openingBalance = 500000'), 'Found phantom openingBalance = 500000')
  assert.ok(!src.includes('let cash = 150000'), 'Found phantom cash = 150000')
  assert.ok(!src.includes('let bank = 400000'), 'Found phantom bank = 400000')
})

// 7. PWA Manifest & Installability Audit (including exact PNG dimensions & split purpose)
test('FE-PWA-01', 'PWA Web App Manifest Completeness, Exact 192/512 PNG Dimensions & Split Purpose', () => {
  const manifestPath = path.join(FRONTEND_ROOT, 'public/manifest.webmanifest')
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'))
  assert.ok(manifest.name && manifest.short_name, 'Manifest must define name and short_name')
  assert.equal(manifest.display, 'standalone', 'Manifest display must be standalone')
  assert.equal(manifest.start_url, '/dashboard', 'Manifest start_url must point to /dashboard')
  const sizes = (manifest.icons || []).map((i) => i.sizes)
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'), 'Manifest must include 192x192 and 512x512 icons')
  for (const icon of manifest.icons) {
    assert.ok(icon.purpose === 'any' || icon.purpose === 'maskable', `Expected separate purpose ('any' or 'maskable'), got '${icon.purpose}'`)
    const iconDiskPath = path.join(FRONTEND_ROOT, 'public', icon.src.replace(/^\//, ''))
    assert.ok(fs.existsSync(iconDiskPath), `Manifest icon missing on disk: ${icon.src}`)
    const buf = fs.readFileSync(iconDiskPath)
    const width = buf.readUInt32BE(16)
    const height = buf.readUInt32BE(20)
    assert.equal(`${width}x${height}`, icon.sizes, `Icon ${icon.src} actual size ${width}x${height} != declared ${icon.sizes}`)
  }
})

// 8. PWA Service Worker Caching & Offline Fallback Audit
test('FE-PWA-02', 'PWA Service Worker Caching Strategy & API Exclusion', () => {
  const swSrc = fs.readFileSync(path.join(FRONTEND_ROOT, 'public/sw.js'), 'utf8')
  assert.ok(swSrc.includes("addEventListener('install'"), 'SW missing install handler')
  assert.ok(swSrc.includes("addEventListener('activate'"), 'SW missing activate handler')
  assert.ok(swSrc.includes("addEventListener('fetch'"), 'SW missing fetch handler')
  assert.ok(swSrc.includes("url.pathname.startsWith('/api')"), 'SW must bypass /api calls')
  assert.ok(swSrc.includes("caches.match('/index.html')"), 'SW must provide offline navigation fallback')
  assert.ok(swSrc.includes("!ct.includes('text/html')"), 'SW must prevent caching HTML fallback as JS/CSS chunk')
})

const failed = results.filter((r) => r.status === 'FAIL')
console.log(`\nSummary: ${results.length - failed.length}/${results.length} Frontend & PWA QA tests passed.`)
if (failed.length > 0) {
  process.exit(1)
}
