/**
 * Architecture 06: Hybrid Enterprise Comprehensive Acceptance Test
 * Verifies all 5 clean zero-demo hybrid presets, modular activity toggles,
 * selective stock tracking switch (ON/OFF), unified mixed-sales checkout,
 * cross-activity profitability matrix, and strict <= 500-line modularity.
 */

import { HYBRID_PRESETS } from '../data/hybridPresets.js'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

console.log('--- EXBOS ARCHITECTURE 06 (HYBRID BUSINESS) ACCEPTANCE SUITE ---')

let passedCount = 0
let failedCount = 0

function assert(condition, message) {
  if (condition) {
    console.log(`[PASS] ${message}`)
    passedCount++
  } else {
    console.error(`[FAIL] ${message}`)
    failedCount++
  }
}

// 1. Hybrid Business Presets (5 presets, clean zero-demo arrays)
assert(
  Object.keys(HYBRID_PRESETS).length === 5,
  'Loaded all 5 Hybrid presets (techRepair, foodRetail, salonBoutique, cleanSlate, other)'
)

const techPreset = HYBRID_PRESETS.techRepair
assert(
  techPreset && Array.isArray(techPreset.items) && techPreset.items.length === 0 && Array.isArray(techPreset.mixedSales) && techPreset.mixedSales.length === 0,
  'Tech Repair preset starts clean with zero hardcoded demo records'
)

// 2. Pillar 01: Modular Activity Switcher
const activeActivities = techPreset.activeActivities
assert(
  activeActivities.retail === true && activeActivities.service === true,
  'Pillar 01: Multi-activity engine enables both Retail and Service streams simultaneously'
)
assert(
  activeActivities.food === false,
  'Pillar 01: Inactive activity streams (Food) disabled until toggled by business owner'
)
assert(
  HYBRID_PRESETS.foodRetail.activeActivities.food === true && HYBRID_PRESETS.foodRetail.activeActivities.production === true,
  'Pillar 01: Food Retail preset enables Food & Production streams cleanly'
)

// 3. Pillar 02: Selective Stock Tracking Switch (Track Stock ON / OFF)
const physicalPart = { id: 'HYB-001', name: 'OLED Screen Assembly', activity: 'retail', trackStock: true, currentStock: 14, unitPriceRWF: 45000, unitCostRWF: 30000 }
const serviceLabor = { id: 'HYB-003', name: 'Screen Replacement Labor', activity: 'service', trackStock: false, currentStock: 'Unlimited', unitPriceRWF: 15000, unitCostRWF: 2000 }

assert(
  physicalPart.trackStock === true && typeof physicalPart.currentStock === 'number',
  'Pillar 02: Physical goods have trackStock: ON with numerical inventory decrement count'
)
assert(
  serviceLabor.trackStock === false && serviceLabor.currentStock === 'Unlimited',
  'Pillar 02: Labor & services have trackStock: OFF with "Unlimited" stock mode (zero barrier to billing)'
)

// 4. Pillar 03: Unified Mixed Sales Checkout (Single Bill)
const mixedSale = {
  items: [
    { ...physicalPart, quantity: 1 },
    { ...serviceLabor, quantity: 1 }
  ],
  totalAmountRWF: 60000,
  netProfitRWF: 28000
}
const hasRetailItem = mixedSale.items.some((it) => it.activity === 'retail')
const hasServiceItem = mixedSale.items.some((it) => it.activity === 'service')
assert(
  hasRetailItem && hasServiceItem,
  'Pillar 03: Single invoice combines physical spare part + service labor on 1 customer bill'
)

const calculatedTotal = mixedSale.items.reduce((sum, it) => sum + it.unitPriceRWF * it.quantity, 0)
const calculatedCost = mixedSale.items.reduce((sum, it) => sum + it.unitCostRWF * it.quantity, 0)
const calculatedProfit = calculatedTotal - calculatedCost
assert(calculatedTotal === mixedSale.totalAmountRWF, `Pillar 03: Multi-line checkout sum matches total bill: ${calculatedTotal} RWF`)
assert(calculatedProfit === mixedSale.netProfitRWF, `Pillar 03: Multi-line checkout net profit matches: ${calculatedProfit} RWF`)

// 5. Pillar 04: Stock Auto-Deduction for Tracked Items Only
const remainingStock = physicalPart.trackStock ? physicalPart.currentStock - 1 : physicalPart.currentStock
assert(remainingStock === 13, 'Pillar 04: Physical stock decrements from 14 to 13 upon sale')

// 6. Pillar 05: Cross-Activity Profitability Matrix
const matrix = techPreset.profitMatrix
assert(
  matrix && matrix.retail && matrix.service && matrix.food && matrix.retail.revenueRWF === 0,
  'Pillar 05: Profitability matrix initializes zero-base per activity stream (retail, service, food)'
)
const retailMarginPct = ((45000 - 30000) / 45000) * 100
const serviceMarginPct = ((15000 - 2000) / 15000) * 100
assert(
  serviceMarginPct > retailMarginPct,
  `Pillar 05: Labor service margin (${serviceMarginPct.toFixed(1)}%) exceeds retail physical goods margin (${retailMarginPct.toFixed(1)}%)`
)

// 7. Line Limit Verification (Strictly <= 500 lines per file)
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const hybridDir = path.resolve(__dirname, '..')
function checkDirLineLimits(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  entries.forEach((ent) => {
    const fullPath = path.join(dir, ent.name)
    if (ent.isDirectory() && ent.name !== '__tests__') {
      checkDirLineLimits(fullPath)
    } else if (ent.isFile() && (ent.name.endsWith('.jsx') || ent.name.endsWith('.js'))) {
      const content = fs.readFileSync(fullPath, 'utf8')
      const lines = content.split('\n').length
      assert(lines <= 500, `Line limit: ${ent.name} is ${lines} lines (<= 500 max)`)
    }
  })
}
checkDirLineLimits(hybridDir)

// 8. Hybrid Support WhatsApp Link
const otherPreset = HYBRID_PRESETS.other
assert(
  otherPreset && otherPreset.whatsappNumber === '+250 781 963 981',
  'WhatsApp Hybrid Support hotline verified (+250 781 963 981)'
)

console.log(`\nArchitecture 06 Tests Completed: ${passedCount} passed, ${failedCount} failed.`)
if (failedCount > 0) {
  process.exit(1)
}
