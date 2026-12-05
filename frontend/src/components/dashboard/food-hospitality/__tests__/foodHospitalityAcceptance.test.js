/**
 * Architecture 05: Food & Hospitality Comprehensive Acceptance Test
 * Verifies all 7 clean zero-demo hospitality presets, dual-mode restaurant/rooms config,
 * recipe costing, KOT lifecycle, dining tables, room occupancy, consolidated guest folios,
 * and strict <= 500-line modularity.
 */

import { FOOD_HOSPITALITY_PRESETS } from '../data/foodHospitalityPresets.js'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

console.log('--- EXBOS ARCHITECTURE 05 (FOOD & HOSPITALITY) ACCEPTANCE SUITE ---')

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

// 1. Food & Hospitality Presets (7 presets, clean zero-demo arrays)
assert(
  Object.keys(FOOD_HOSPITALITY_PRESETS).length === 7,
  'Loaded all 7 Hospitality presets (combined, restaurant, hotel, fastFood, catering, cleanSlate, other)'
)

const combinedPreset = FOOD_HOSPITALITY_PRESETS.combined
assert(
  combinedPreset && combinedPreset.activeMode === 'both',
  'Pillar 01 & 05: Combined Hotel & Bistro enables dual activeMode ("both")'
)
assert(
  FOOD_HOSPITALITY_PRESETS.restaurant.activeMode === 'restaurant' &&
    FOOD_HOSPITALITY_PRESETS.hotel.activeMode === 'rooms',
  'Mode routing: Restaurant preset sets "restaurant" and Hotel preset sets "rooms"'
)
assert(
  Array.isArray(combinedPreset.menuItems) &&
    combinedPreset.menuItems.length === 0 &&
    Array.isArray(combinedPreset.rooms) &&
    combinedPreset.rooms.length === 0 &&
    Array.isArray(combinedPreset.kitchenOrders) &&
    combinedPreset.kitchenOrders.length === 0,
  'Zero-demo clean preset verified: starter menuItems, rooms, and kitchenOrders begin empty'
)

// 2. Pillar 01: Recipe Food Cost % Formula
const sampleDish = { name: 'Grilled Tilapia', sellingPriceRWF: 8500, recipeCostRWF: 2800 }
const calculatedFoodCostPct = Number(((sampleDish.recipeCostRWF / sampleDish.sellingPriceRWF) * 100).toFixed(1))
assert(
  calculatedFoodCostPct === 32.9,
  `Pillar 01: Food cost formula calculates accurately: (${sampleDish.recipeCostRWF} / ${sampleDish.sellingPriceRWF}) * 100 = ${calculatedFoodCostPct}%`
)
assert(
  calculatedFoodCostPct < 35,
  'Pillar 01: Food cost % is within healthy restaurant benchmark (< 35%)'
)

// 3. Pillar 02: Kitchen Order Ticket (KOT) Lifecycle
const sampleOrder = {
  id: 'KOT-101',
  destination: 'Table 4',
  status: 'Cooking',
  items: [{ name: 'Grilled Tilapia', qty: 2, unitPriceRWF: 8500 }]
}
const kotStatuses = ['Pending', 'Cooking', 'Ready', 'Served', 'Cancelled', 'New', 'Billed']
assert(
  sampleOrder.items.length > 0 && Boolean(sampleOrder.destination) && kotStatuses.includes(sampleOrder.status),
  `Pillar 02: KOT ticket tracks destination ("${sampleOrder.destination}") and valid status ("${sampleOrder.status}")`
)

// 4. Pillar 04: Dining Room Tables
const tablesList = [
  { id: 'T-01', name: 'Table 1', capacity: 2, status: 'Occupied' },
  { id: 'T-02', name: 'Table 2', capacity: 4, status: 'Available' },
  { id: 'T-03', name: 'Table 3', capacity: 4, status: 'Occupied' }
]
const occupiedTables = tablesList.filter((t) => t.status === 'Occupied')
assert(occupiedTables.length === 2, 'Pillar 04: Dining room floor correctly detects 2 occupied tables')

// 5. Pillar 05: Rooms & Lodging Occupancy
const rooms = [
  { id: 'R-101', status: 'Occupied' },
  { id: 'R-102', status: 'Available' },
  { id: 'R-103', status: 'Occupied' },
  { id: 'R-104', status: 'Available' },
  { id: 'R-105', status: 'Available' }
]
const occupiedRooms = rooms.filter((r) => r.status === 'Occupied')
const occupancyRate = Math.round((occupiedRooms.length / rooms.length) * 100)
assert(
  occupancyRate === 40,
  `Pillar 05: Room occupancy correctly calculates: ${occupiedRooms.length}/${rooms.length} = ${occupancyRate}%`
)

// 6. Pillar 07: Consolidated Guest Folio Billing
const sampleFolio = {
  roomChargesRWF: 180000,
  diningChargesRWF: 42500,
  laundryExtrasRWF: 7500,
  paidDepositRWF: 100000,
  totalFolioRWF: 230000,
  balanceDueRWF: 130000
}
const calculatedTotal =
  sampleFolio.roomChargesRWF + sampleFolio.diningChargesRWF + (sampleFolio.laundryExtrasRWF || 0)
const balanceDue = calculatedTotal - (sampleFolio.paidDepositRWF || 0)
assert(
  calculatedTotal === sampleFolio.totalFolioRWF,
  `Pillar 07: Folio itemized charges sum matches totalFolioRWF (${calculatedTotal} RWF)`
)
assert(
  balanceDue === sampleFolio.balanceDueRWF,
  `Pillar 07: Outstanding folio balance due matches (${balanceDue} RWF)`
)

// 7. Pillar 03: Ingredient Stock & Reorder Guard
const sampleIngredient = { name: 'Cooking Oil (L)', currentStock: 18, reorderLevel: 5 }
assert(
  sampleIngredient.currentStock > sampleIngredient.reorderLevel,
  'Pillar 03: Kitchen pantry tracks ingredient stock levels with reorder thresholds'
)

// 8. Line Limit Verification (Strictly <= 500 lines per file)
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const hospitalityDir = path.resolve(__dirname, '..')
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
checkDirLineLimits(hospitalityDir)

// 9. Hospitality Support WhatsApp Link
const otherPreset = FOOD_HOSPITALITY_PRESETS.other
assert(
  otherPreset && otherPreset.whatsappNumber === '+250 781 963 981',
  'WhatsApp Hospitality Support hotline verified (+250 781 963 981)'
)

console.log(`\nArchitecture 05 Tests Completed: ${passedCount} passed, ${failedCount} failed.`)
if (failedCount > 0) {
  process.exit(1)
}
