import test from 'node:test'
import assert from 'node:assert/strict'

import {
  parseNumericInput,
  formatWithCommas,
  formatRWF,
  numberToWordsEnglish,
  numberToWordsKinyarwanda,
  amountToWords
} from '../src/utils/currencyWords.js'
import {
  setAuthTokens,
  getAccessToken,
  getRefreshToken,
  shouldSendBearerHeader,
  enableBearerFallback,
  isCookieAuthPreferred,
  markSessionActive,
  hasActiveSession,
  clearAuthTokens
} from '../src/utils/tokenVault.js'
import { sanitizeArg } from '../src/utils/browserSecurity.js'
import {
  generateQueueId,
  getFailedQueueKey,
  readFailedOfflineActions,
  writeFailedOfflineActions,
  readCachedTaxProfile,
  writeCachedTaxProfile,
  saveOfflineCredentialVerifier,
  verifyOfflineCredential,
  saveOfflineOwnerSecretVerifier,
  verifyOfflineOwnerSecret,
  readOfflineJsonCache,
  writeOfflineJsonCache
} from '../src/utils/offlineStorage.js'

function installMockBrowserStorage() {
  const createStore = () => {
    const map = new Map()
    return {
      getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
      setItem: (k, v) => { map.set(String(k), String(v)) },
      removeItem: (k) => { map.delete(String(k)) },
      clear: () => { map.clear() },
      _map: map
    }
  }
  const localStorage = createStore()
  const sessionStorage = createStore()
  globalThis.localStorage = localStorage
  globalThis.sessionStorage = sessionStorage
  globalThis.window = { localStorage, sessionStorage }
  return { localStorage, sessionStorage }
}

// ---------------------------------------------------------------------------
// 1. Currency Formatting & Number-to-Words (English + Kinyarwanda)
// ---------------------------------------------------------------------------
test('currencyWords parses numeric inputs, formats RWF with privacy masking, and converts EN/RW words', () => {
  assert.equal(parseNumericInput('1,250,000 RWF'), 1250000)
  assert.equal(parseNumericInput(''), 0)
  assert.equal(parseNumericInput(NaN), 0)
  assert.equal(formatWithCommas(4500000), '4,500,000')
  assert.equal(formatWithCommas(''), '')

  assert.equal(formatRWF(65000), '65,000 RWF')
  assert.equal(formatRWF(65000, true), '••••••• RWF')
  assert.equal(formatRWF(100, false, 'USD'), '100 USD')

  // English number-to-words
  assert.equal(numberToWordsEnglish(0), 'Zero Rwandan francs')
  assert.equal(numberToWordsEnglish(1), 'One Rwandan franc')
  assert.equal(numberToWordsEnglish(250000), 'Two hundred and fifty thousand Rwandan francs')
  assert.equal(numberToWordsEnglish(1500000), 'One million, five hundred thousand Rwandan francs')

  // Kinyarwanda number-to-words
  assert.equal(numberToWordsKinyarwanda(1000), "Igihumbi kimwe by'amafaranga y'u Rwanda")
  assert.equal(numberToWordsKinyarwanda(1000000), "Miliyoni imwe y'amafaranga y'u Rwanda")
  assert.equal(numberToWordsKinyarwanda(250000), "Ibihumbi magana abiri na mirongo itanu by'amafaranga y'u Rwanda")

  // amountToWords dispatcher
  assert.equal(amountToWords(0, 'en'), '')
  assert.equal(amountToWords(5000, 'en'), 'Five thousand Rwandan francs')
  assert.equal(amountToWords(5000, 'rw'), "Ibihumbi bitanu by'amafaranga y'u Rwanda")
})

// ---------------------------------------------------------------------------
// 2. Private In-Memory Token Vault (Zero localStorage JWT Exposure)
// ---------------------------------------------------------------------------
test('tokenVault keeps tokens strictly in-memory, purges legacy localStorage tokens, and tracks offline sessions', () => {
  const { localStorage, sessionStorage } = installMockBrowserStorage()
  clearAuthTokens()

  // Seed legacy plaintext tokens to prove setAuthTokens purges them
  localStorage.setItem('exbos_access_token', 'old-leaked-jwt')
  localStorage.setItem('exbos_refresh_token', 'old-leaked-refresh')

  assert.equal(hasActiveSession(), false)
  assert.equal(isCookieAuthPreferred(), true)
  assert.equal(shouldSendBearerHeader(), false)

  setAuthTokens('eyJ.access.token', 'eyJ.refresh.token')
  assert.equal(getAccessToken(), 'eyJ.access.token')
  assert.equal(getRefreshToken(), 'eyJ.refresh.token')
  assert.equal(localStorage.getItem('exbos_access_token'), null)
  assert.equal(localStorage.getItem('exbos_refresh_token'), null)
  assert.equal(sessionStorage.getItem('exbos_auth_active'), '1')
  assert.equal(hasActiveSession(), true)

  // Cookie auth preferred by default; enabling Bearer fallback activates header sending
  assert.equal(shouldSendBearerHeader(), false)
  enableBearerFallback()
  assert.equal(isCookieAuthPreferred(), false)
  assert.equal(shouldSendBearerHeader(), true)

  // clearAuthTokens resets everything cleanly
  clearAuthTokens()
  assert.equal(getAccessToken(), null)
  assert.equal(getRefreshToken(), null)
  assert.equal(hasActiveSession(), false)
  assert.equal(isCookieAuthPreferred(), true)

  // Offline login marks browser session active even without a fresh network JWT
  markSessionActive()
  assert.equal(hasActiveSession(), true)
  clearAuthTokens()
})

// ---------------------------------------------------------------------------
// 3. Browser Console Secret Redaction (browserSecurity.js)
// ---------------------------------------------------------------------------
test('browserSecurity sanitizeArg redacts Bearer JWTs, raw JWTs, passwords, and Error messages', () => {
  const fakeJwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJvd25lckBleGJvcy5ydyJ9.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c'

  assert.equal(sanitizeArg(`Auth header: Bearer ${fakeJwt}`), 'Auth header: [REDACTED]')
  assert.equal(sanitizeArg(`Raw token=${fakeJwt} end`), 'Raw token=[REDACTED] end')
  assert.equal(sanitizeArg('payload {"password":"MySecretPassword123"}'), 'payload {"[REDACTED]"}')
  assert.equal(sanitizeArg('Normal UI warning: low stock on Sugar 50kg'), 'Normal UI warning: low stock on Sugar 50kg')

  const err = new Error(`Failed request with Bearer ${fakeJwt}`)
  const cleanErr = sanitizeArg(err)
  assert.ok(cleanErr instanceof Error)
  assert.ok(!cleanErr.message.includes('eyJhbGci'))
  assert.ok(cleanErr.message.includes('[REDACTED]'))
})

// ---------------------------------------------------------------------------
// 4. Offline Storage, Salted SHA-256 Credential & Owner PIN Verifiers
// ---------------------------------------------------------------------------
test('offlineStorage verifies salted SHA-256 credentials & Owner PIN without storing plaintext passwords', async () => {
  const { localStorage } = installMockBrowserStorage()

  // Queue ID & Failed Queue capping + scope isolation
  const q1 = generateQueueId()
  const q2 = generateQueueId()
  assert.ok(q1.startsWith('q_') && q2.startsWith('q_'))
  assert.equal(getFailedQueueKey('Owner@Shop.RW'), 'exbos_offline_failed_owner@shop.rw')

  const manyItems = Array.from({ length: 65 }, (_, i) => ({ id: i }))
  writeFailedOfflineActions('owner@shop.rw', manyItems)
  const storedFailed = readFailedOfflineActions('owner@shop.rw')
  assert.equal(storedFailed.length, 50)
  assert.equal(storedFailed[0].id, 15)
  assert.deepEqual(readFailedOfflineActions('other@shop.rw'), [])

  // Tax profile & generic JSON caches
  writeCachedTaxProfile('owner@shop.rw', { tin: '100200300', taxRegime: 'VAT_18' })
  assert.deepEqual(readCachedTaxProfile('owner@shop.rw'), { tin: '100200300', taxRegime: 'VAT_18' })
  writeOfflineJsonCache('exbos_test_key', { ok: true })
  assert.deepEqual(readOfflineJsonCache('exbos_test_key', null), { ok: true })
  assert.equal(readOfflineJsonCache('missing_key', 'fallback'), 'fallback')

  // Salted SHA-256 Offline Login Verifier (supports Email AND registered Phone Number)
  const profile = {
    email: 'owner@shop.rw',
    phone: '+250 788 123 456',
    name: 'Alice Owner',
    role: 'Owner',
    architectureId: 'buy-and-sell'
  }
  await saveOfflineCredentialVerifier('Owner@Shop.RW', 'KigaliPass!2026', profile)

  // Raw localStorage MUST NOT contain plaintext password
  const rawStoredAuth = localStorage.getItem('exbos_offline_auth_verifiers_v1') || ''
  assert.ok(!rawStoredAuth.includes('KigaliPass!2026'))

  // Correct password unlocks cached user profile via Email OR Phone; wrong password returns null
  const verified = await verifyOfflineCredential('owner@shop.rw', 'KigaliPass!2026')
  assert.deepEqual(verified, profile)
  assert.deepEqual(await verifyOfflineCredential('0788123456', 'KigaliPass!2026'), profile)
  assert.deepEqual(await verifyOfflineCredential('+250 788 123 456', 'KigaliPass!2026'), profile)
  assert.equal(await verifyOfflineCredential('0788123456', 'WrongPass!'), null)
  assert.equal(await verifyOfflineCredential('owner@shop.rw', 'WrongPass!'), null)
  assert.equal(await verifyOfflineCredential('unknown@shop.rw', 'KigaliPass!2026'), null)

  // Salted SHA-256 Owner PIN Verifier (accepts PIN OR cached Owner login password)
  await saveOfflineOwnerSecretVerifier('owner@shop.rw', '4321')
  const rawPin = localStorage.getItem('exbos_offline_owner_pin_owner@shop.rw') || ''
  assert.ok(!rawPin.includes('4321'))
  assert.equal(await verifyOfflineOwnerSecret('owner@shop.rw', '4321'), true)
  assert.equal(await verifyOfflineOwnerSecret('owner@shop.rw', 'KigaliPass!2026'), true)
  assert.equal(await verifyOfflineOwnerSecret('owner@shop.rw', '9999'), false)
})
