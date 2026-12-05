/**
 * ExBOS Architecture 03: Service-Based Business Acceptance Tests
 * Verifies all 8 zero-demo service trade presets, commission defaults, trade categories,
 * WhatsApp support routing, and strict <= 500-line file modularity.
 */

import assert from 'assert'
import { SERVICE_PRESETS, SERVICE_TRADE_LIST } from '../data/servicePresets.js'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

console.log('--- Running Architecture 03 (Services) Acceptance Tests ---')

// Test 1: Verify all 8 service trades are defined
const expectedServiceTrades = [
  'salon',
  'garage',
  'electronics',
  'agency',
  'cleaning',
  'studio',
  'clean-slate',
  'other'
]

expectedServiceTrades.forEach((key) => {
  assert(SERVICE_PRESETS[key], `Service preset "${key}" should be defined`)
  assert(SERVICE_PRESETS[key].name, `Service preset "${key}" must have a name`)
})
assert.strictEqual(SERVICE_TRADE_LIST.length, 8, 'Must export 8 service trades')
console.log('[PASS] Test 1: All 8 service trade presets exist')

// Test 2: Salons, Spas & Beauty Care specifications (clean zero-demo arrays + real metadata)
const salon = SERVICE_PRESETS.salon
assert.strictEqual(salon.category, 'Beauty, Hair & Personal Grooming')
assert.strictEqual(salon.defaultCommission, 30)
assert(salon.categories.includes('Hair Styling'), 'Salon must include Hair Styling category')
assert.strictEqual(salon.services.length, 0, 'Salon services must start empty for live user data')
assert.strictEqual(salon.consumables.length, 0, 'Salon consumables must start empty')
assert.strictEqual(salon.staff.length, 0, 'Salon staff must start empty')
assert.strictEqual(salon.jobs.length, 0, 'Salon jobs must start empty')
console.log('[PASS] Test 2: Salon preset has clean zero-demo starter buckets, categories, and 30% default commission')

// Test 3: Auto Garages & Mechanics specifications
const garage = SERVICE_PRESETS.garage
assert.strictEqual(garage.category, 'Automotive Mechanics & Maintenance')
assert.strictEqual(garage.defaultCommission, 25)
assert(garage.categories.includes('Diagnostics'), 'Garage must include Diagnostics category')
assert(garage.clientAssetLabel.includes('Vehicle'), 'Garage must track vehicle plate & mileage')
console.log('[PASS] Test 3: Auto Garage preset has vehicle metadata, categories, and 25% commission')

// Test 4: Electronics & Phone Repair specifications
const electronics = SERVICE_PRESETS.electronics
assert.strictEqual(electronics.category, 'Hardware Repair & Technical IT')
assert(electronics.clientAssetLabel.includes('IMEI'), 'Electronics must track device model & serial/IMEI')
assert(electronics.categories.includes('Screen Repair'), 'Electronics must include Screen Repair category')
console.log('[PASS] Test 4: Electronics repair preset has IMEI tracking & Screen Repair categories')

// Test 5: Consultancies & Creative Agencies
const agency = SERVICE_PRESETS.agency
assert.strictEqual(agency.category, 'Professional Services & Consulting')
assert.strictEqual(agency.standardDuration, 'Milestone')
assert(agency.categories.includes('Tax & Finance'), 'Agency must include Tax & Finance category')
console.log('[PASS] Test 5: Professional Agency preset has milestone billing and corporate categories')

// Test 6: Cleaning & Facilities Maintenance
const cleaning = SERVICE_PRESETS.cleaning
assert.strictEqual(cleaning.category, 'Facility Management & Environmental Sanitation')
assert(cleaning.categories.includes('Residential Cleaning'), 'Cleaning must include Residential Cleaning category')
console.log('[PASS] Test 6: Cleaning preset has facility categories and dispatch metadata')

// Test 7: Studios & Photography
const studio = SERVICE_PRESETS.studio
assert.strictEqual(studio.category, 'Creative Media & Content Production')
assert.strictEqual(studio.defaultCommission, 25)
console.log('[PASS] Test 7: Studio preset has creative media categories and 25% commission')

// Test 8: Clean Slate (Zero-Base)
const clean = SERVICE_PRESETS['clean-slate']
assert.strictEqual(clean.services.length, 0, 'Clean slate services must be 0')
assert.strictEqual(clean.consumables.length, 0, 'Clean slate consumables must be 0')
assert.strictEqual(clean.staff.length, 0, 'Clean slate staff must be 0')
assert.strictEqual(clean.jobs.length, 0, 'Clean slate jobs must be 0')
console.log('[PASS] Test 8: Clean Slate is 100% blank for real client data entry')

// Test 9: Other / WhatsApp Support Specialist
const other = SERVICE_PRESETS.other
assert.strictEqual(other.isSupportContact, true, 'Other preset must be tagged as support contact')
assert.strictEqual(other.whatsappNumber, '+250781963981', 'WhatsApp phone must match +250781963981')
assert(other.whatsappFormatted.includes('781 963 981'), 'Formatted phone must display +250 781 963 981')
console.log('[PASS] Test 9: Custom / Other trade links directly to WhatsApp (+250 781 963 981)')

// Test 10: Strict File Line Count Rule (All files must be <= 500 lines)
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const servicesDir = path.resolve(__dirname, '..')
function checkLineLimits(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory() && entry.name !== '__tests__') {
      checkLineLimits(fullPath)
    } else if (entry.isFile() && (entry.name.endsWith('.js') || entry.name.endsWith('.jsx'))) {
      const content = fs.readFileSync(fullPath, 'utf8')
      const lines = content.split('\n').length
      assert(lines <= 500, `File "${entry.name}" exceeds 500 lines limit: ${lines} lines`)
    }
  }
}
checkLineLimits(servicesDir)
console.log('[PASS] Test 10: Strict <= 500 lines per file enforced across all services components')

console.log('\nAll 10 Architecture 03 Acceptance Tests Passed Successfully!')
