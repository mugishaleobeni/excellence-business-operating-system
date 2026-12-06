/**
 * EXBOS — Automated Kinyarwanda Translation & Localization Audit
 * Verifies dictionary integrity, dynamic pattern matching, and 100% Kinyarwanda
 * coverage across all core navigation, financial summaries, modals, reports,
 * branches, offline sync, and auth workflows.
 */
import assert from 'node:assert/strict'
import { translateToKinyarwanda } from '../src/utils/kinyarwandaDict.js'

const REQUIRED_UI_STRINGS = [
  // Core Navigation & Modules
  'Overview',
  'Dashboard Overview',
  'Products',
  'Sales',
  'Purchases',
  'Customers',
  'Suppliers',
  'Expenses',
  'Reports',
  'Documents',
  'Integrations',
  'Settings',
  'Branches',
  'All Branches',
  'Stock Transfers',
  'Branch Permissions',
  'Branch Intelligence',
  'Manage',
  'Staff Training',
  'Sign Out',

  // Overview Period Filter & Empty-Data Notice
  'Today',
  'This week',
  'This month',
  '3 months',
  '6 months',
  '12 months',
  'Custom',
  'From Date',
  'To Date',
  'No data found',
  'View This Month',

  // YOUR MONEY SUMMARY (6-Step Owner Take-Home Waterfall)
  'How Much Money Is Left for You',
  '1. Money from Sales',
  'All customer sales',
  'Paid to your team',
  'Rent, power, water',
  'Transport & small costs',
  'Yours to keep or grow shop',

  // Multi-Item Sale Cart & DEF-001 Oversell Guard
  'New sales',
  'Add Product to Customer Cart & Pick Another',
  'Customer Name',
  'Customer Phone Number',
  'Payment Method',
  'Payment Status',
  'Paid in Full',
  'Part-paid',
  'Record Sale',
  'Expected Profit',

  // Bulk CSV Import
  'Bulk Excel / CSV Product Import',
  'Download CSV Template',
  'Filter preview rows...',
  'Importing batches to MongoDB...',

  // Stock Report & Low/Out-of-Stock Summary
  'Stock Report',
  'Total Products',
  'Stock Valuation (Cost)',
  'Low Stock Items',
  'Out of Stock',
  'Low Stock & Out of Stock Summary',
  'Open Low Stock Page',

  // Cash Movement / Where Is My Money
  'Where Is My Money',
  'Opening Balance',
  'Closing Balance',
  'Cash',
  'Bank Transfer',

  // Expenses & Payroll RBAC
  'Allow Viewing Monthly Salaries, Rent & Bills Tracker',
  'Allow Viewing Cost & Profit Margins',
  'Allow Recording Branch Expenses',
  'Allow Adding / Importing Products',
  'Allow Editing Products & Stock Counts',
  'Allow Deleting Products',

  // Auth & Registration Step 2 WhatsApp Fallback
  'Sign In',
  'Create Account',
  'Resend Code',
  '6-Digit Verification Code',
  'Open WhatsApp Verification Message',

  // Export & Sharing
  'Export & Share',
  'PDF Document',
  'Download',
  'Send by Email',
  'Send via WhatsApp',

  // Offline Sync & Alerts
  'Updated Locally (Offline)',
  'Restricted Action',
  'Cancel',
  'Save',

  // Landing Page — Hero, Features, Business Types, Financial Tools, Pricing & Footer
  'Great businesses need more than great ideas. Understand your costs, manage your operations, track performance, and make smarter decisions with ExBOS (Excellence Business Operations System).',
  'Easy WhatsApp Entry',
  'Turn everyday WhatsApp messages into neat business records.',
  'Smart Stock Tracking',
  'Track products, stock counts, purchases, and sales in one place.',
  'Sales & Profit View',
  'See your daily sales, expenses, and real profit clearly.',
  'Money Planning',
  'Plan ahead so your business always has enough cash ready.',
  'Customer Records',
  'Keep customer details, orders, and unpaid balances in one place.',
  'Clear Money Reports',
  'See how your business is doing with simple, easy-to-read reports.',
  '6 Business Types · One Simple System',
  'Business Types',
  'Find out how many sales you need each month to cover your bills',
  'Solves: Selling at a loss without knowing how many sales you need',
  'Know how much money your business needs for 6 slow months',
  'Equipment, shop rent, first stock, and business papers',
  'Check if your selling price brings real profit after paying bills',
  'Solves: Setting prices too low to cover monthly bills',
  '6 months of business bills protected for emergencies',
  'Solves: Broken tools or emergencies stopping your business',
  'Solo trader getting off paper',
  'Busy single-shop or workshop',
  'Growing multi-branch SME',
  'Chains, farms, hospitality & large teams',
  'ExBOS helps business owners know their costs, manage daily work, see real profit, and grow a strong business.',
  'Main Features',
  'Business Guides & Tips',

  // Login, Forgot Password & Register Pages
  'Enter your registered business email and password to open your live EXCELLENCE BOS workspace.',
  "Don't have a business workspace yet?",
  'Your calculator inputs are preserved. Sign in to view your results immediately.',
  'Account Security Recovery',
  'Reset Your Password',
  'Receive Verification Code via WhatsApp',
  '← Back to Sign In',
  'Your password has been updated! You can now sign in to your workspace.',

  // Dashboard Overview Widgets, Heatmap, Cash Flow Curve & Executions
  'Real-time financial status & operational workflows',
  'Total Sales',
  'Purchases & Restock',
  'Stock Shelf',
  'Real Spendable Money',
  'In Till',
  'Cash + MoMo + Bank',
  'Reconcile',
  'ExBOS daily activity pulse & cross-branch performance graph.',
  'Branch activity pulse',
  'Hover or tap any square to inspect daily branch volume',
  'Wholesale & Retail Commerce',
  'Store Sales Receipts',
  'Wholesale Restock & Expenses',
  'Net Profit Velocity',
  'All Flows (In vs Out)',
  'Inflow Only',
  'Outflow Only',
  'Net Profit Trend',
  'Executions',
  'Workflows',
  'Logs',
  'Search executions...',
  'Send itemized WhatsApp reminders (products bought, paid & remaining) or verify payment to clear the unpaid list.',
  'What this metric means:',
  'Total Purchases',
  'Total monetary value of all goods, materials, and feed ordered from suppliers.',
  'Actual money paid out to suppliers to date via cash, bank, or mobile money.',
  'Amount still owed to suppliers for unpaid or part-paid purchase invoices.',
  'Total gross monetary value of all recorded sales transactions.',
  'Net bottom-line earnings retained after deducting COGS and all expenses.'
]

const DYNAMIC_PATTERN_CASES = [
  { input: 'Search products...', expectDiff: true },
  { input: 'Select a branch...', expectDiff: true },
  { input: 'Money Left for You: +7,000 RWF', expectDiff: true },
  { input: 'Insufficient stock: requested 25, only 10 loaf available.', expectDiff: true },
  { input: 'Customer Cart (2 items)', expectDiff: true },
  { input: 'Grand Total (2 items):', expectDiff: true },
  { input: 'Business Type 06 — Hybrid', expectDiff: true },
  { input: '50% OFF · First 3 Months', expectDiff: true },
  { input: 'First 3 months, then 5,000 RWF / month', expectDiff: true },
  { input: '0 purchase orders', expectDiff: true },
  { input: '492 items on shelf', expectDiff: true },
  { input: '= 4,200 RWF profit on items', expectDiff: true },
  { input: '12 operations in 2026 (since Nov 14, 2026)', expectDiff: true },
  { input: 'Total Days inflows', expectDiff: true },
  { input: '50 live records in database', expectDiff: true },
  { input: 'via MTN MoMo Business', expectDiff: true },
  { input: 'Unpaid Customers & WhatsApp Reminders (1)', expectDiff: true }
]

const untranslated = []
let passed = 0

for (const phrase of REQUIRED_UI_STRINGS) {
  const translated = translateToKinyarwanda(phrase)
  if (!translated || translated.trim().toLowerCase() === phrase.trim().toLowerCase()) {
    untranslated.push({ type: 'STATIC', phrase, got: translated })
  } else {
    passed++
  }
}

for (const tc of DYNAMIC_PATTERN_CASES) {
  const translated = translateToKinyarwanda(tc.input)
  if (tc.expectDiff && (!translated || translated.trim().toLowerCase() === tc.input.trim().toLowerCase())) {
    untranslated.push({ type: 'DYNAMIC', phrase: tc.input, got: translated })
  } else {
    passed++
  }
}

// Whitespace preservation check
const wsCheck = translateToKinyarwanda('  Sales  ')
assert.ok(wsCheck.startsWith('  ') && wsCheck.endsWith('  '), 'Must preserve leading/trailing whitespace')

const total = REQUIRED_UI_STRINGS.length + DYNAMIC_PATTERN_CASES.length
console.log(`Kinyarwanda Audit: ${passed}/${total} strings translated cleanly.`)

if (untranslated.length > 0) {
  console.error(`\nUntranslated strings (${untranslated.length}):`)
  for (const item of untranslated) {
    console.error(`  [${item.type}] "${item.phrase}" -> "${item.got}"`)
  }
  process.exit(1)
}
console.log('[PASS] 100% Kinyarwanda coverage verified across all audited UI strings and dynamic patterns.')

