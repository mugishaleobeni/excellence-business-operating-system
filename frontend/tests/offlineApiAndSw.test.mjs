import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { fileURLToPath } from 'node:url'

import { apiRequest, exbosApi } from '../src/utils/apiClient.js'
import { isChunkLoadError, lazyWithRetry } from '../src/utils/lazyWithRetry.js'
import {
  idbGet,
  idbSet,
  saveOfflineCredentialVerifier,
  verifyOfflineCredential
} from '../src/utils/offlineStorage.js'
import {
  setAuthTokens,
  clearAuthTokens,
  markSessionActive,
  hasActiveSession
} from '../src/utils/tokenVault.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

function setNavigatorOnline(online) {
  Object.defineProperty(globalThis, 'navigator', {
    value: { onLine: online },
    configurable: true,
    writable: true
  })
}

function installMockStorage() {
  const map = new Map()
  const store = {
    getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => map.set(String(k), String(v)),
    removeItem: (k) => map.delete(String(k)),
    clear: () => map.clear()
  }
  globalThis.localStorage = store
  globalThis.sessionStorage = store
  globalThis.window = {
    localStorage: store,
    sessionStorage: store,
    location: { hostname: 'exbos.pages.dev', origin: 'https://exbos.pages.dev', reload: () => {} },
    dispatchEvent: () => {}
  }
  return store
}

// ---------------------------------------------------------------------------
// 1. apiClient.js Offline Fast-Fail, Network Errors, X-Idempotency-Key & GET Dedup
// ---------------------------------------------------------------------------
test('apiClient fast-fails immediately when offline without invoking fetch', async () => {
  installMockStorage()
  clearAuthTokens()
  setNavigatorOnline(false)

  let fetchCalls = 0
  globalThis.fetch = async () => {
    fetchCalls++
    return { ok: true, status: 200, json: async () => ({}) }
  }

  const res = await apiRequest('/workspaces/buy-and-sell/records/Sales', {
    method: 'POST',
    body: { id: 'S-OFF-1', amountRWF: 10000 },
    idempotencyKey: 'q_offline_001'
  })

  assert.equal(fetchCalls, 0)
  assert.equal(res.ok, false)
  assert.equal(res.status, 0)
  assert.equal(res.offline, true)
  assert.match(res.error, /currently offline/i)

  setNavigatorOnline(true)
})

test('apiClient maps network errors and AbortError timeouts to offline status=0 and forwards X-Idempotency-Key', async () => {
  installMockStorage()
  clearAuthTokens()
  setNavigatorOnline(true)

  // A. Failed to fetch -> friendly offline response
  globalThis.fetch = async () => {
    throw new TypeError('Failed to fetch')
  }
  const netErr = await apiRequest('/shifts/open', { method: 'POST', body: { openingFloatRWF: 5000 } })
  assert.equal(netErr.ok, false)
  assert.equal(netErr.status, 0)
  assert.equal(netErr.offline, true)
  assert.match(netErr.error, /offline/i)

  // B. AbortError timeout -> offline=true without retrying POST
  let postAttempts = 0
  globalThis.fetch = async () => {
    postAttempts++
    const err = new Error('Request timed out')
    err.name = 'AbortError'
    throw err
  }
  const timeoutRes = await apiRequest('/commitments/CMT-1/pay', {
    method: 'POST',
    body: { amountRWF: 50000 },
    idempotencyKey: 'q_pay_1'
  })
  assert.equal(postAttempts, 1)
  assert.equal(timeoutRes.ok, false)
  assert.equal(timeoutRes.status, 0)
  assert.equal(timeoutRes.offline, true)

  // C. X-Idempotency-Key forwarded on POST/PATCH/DELETE including after 401 Bearer fallback
  setAuthTokens('eyJ.valid.memtoken', 'eyJ.refresh')
  const capturedHeaders = []
  let callNum = 0
  globalThis.fetch = async (_url, opts) => {
    callNum++
    capturedHeaders.push({ ...opts.headers })
    if (callNum === 1) {
      return { ok: false, status: 401, json: async () => ({ error: 'No cookie' }) }
    }
    return { ok: true, status: 201, json: async () => ({ success: true, data: { id: 'SHF-1' } }) }
  }
  const shiftRes = await exbosApi.openShift({ id: 'SHF-1', openingFloatRWF: 10000 }, 'q_shf_idem_1')
  assert.equal(shiftRes.ok, true)
  assert.equal(capturedHeaders.length, 2)
  assert.equal(capturedHeaders[0]['X-Idempotency-Key'], 'q_shf_idem_1')
  assert.equal(capturedHeaders[1]['X-Idempotency-Key'], 'q_shf_idem_1')
  assert.equal(capturedHeaders[1]['Authorization'], 'Bearer eyJ.valid.memtoken')

  // D. Concurrent identical GET requests deduplicate to a single network fetch
  let getFetchCount = 0
  globalThis.fetch = async () => {
    getFetchCount++
    await new Promise((r) => setTimeout(r, 15))
    return { ok: true, status: 200, json: async () => ({ success: true, data: [] }) }
  }
  const [g1, g2] = await Promise.all([apiRequest('/health'), apiRequest('/health')])
  assert.equal(getFetchCount, 1)
  assert.equal(g1.ok, true)
  assert.equal(g2.ok, true)

  clearAuthTokens()
})

// ---------------------------------------------------------------------------
// 2. lazyWithRetry.js Offline Chunk Safety (Never Wipes PWA Cache Offline)
// ---------------------------------------------------------------------------
test('lazyWithRetry preserves PWA cache offline and guards reload loops when online', async () => {
  installMockStorage()

  assert.equal(isChunkLoadError(new Error('Failed to fetch dynamically imported module: /assets/Chunk.js')), true)
  assert.equal(isChunkLoadError(new Error('Importing a module script failed')), true)
  assert.equal(isChunkLoadError(new Error('Regular runtime bug')), false)

  let cacheCleared = false
  let reloaded = false
  globalThis.window.caches = {
    keys: async () => ['exbos-pwa-v8'],
    delete: async () => {
      cacheCleared = true
      return true
    }
  }
  globalThis.window.location.reload = () => {
    reloaded = true
  }

  // Offline: must throw isOfflineChunkError=true WITHOUT wiping cache or reloading!
  setNavigatorOnline(false)
  const LazyComp = lazyWithRetry(() => Promise.reject(new Error('Failed to fetch dynamically imported module')))
  await assert.rejects(
    () => LazyComp._payload._result(),
    (err) => err.isOfflineChunkError === true && /not cached for offline/i.test(err.message)
  )
  assert.equal(cacheCleared, false)
  assert.equal(reloaded, false)

  // Online within 20s cooldown: reload loop guard suppresses duplicate reload and rethrows
  setNavigatorOnline(true)
  globalThis.sessionStorage.setItem('exbos_chunk_reload_ts', String(Date.now()))
  const LazyCompCooldown = lazyWithRetry(() => Promise.reject(new Error('ChunkLoadError: Loading chunk 42 failed')))
  await assert.rejects(() => LazyCompCooldown._payload._result(), /ChunkLoadError/)
  assert.equal(reloaded, false)
})

// ---------------------------------------------------------------------------
// 3. PWA Service Worker (public/sw.js) Lifecycle & Caching Rules
// ---------------------------------------------------------------------------
test('public/sw.js precaches app shell, cleans old caches, never caches /api, rejects HTML-as-asset, and falls back offline', async () => {
  const swPath = path.resolve(__dirname, '../public/sw.js')
  const swCode = fs.readFileSync(swPath, 'utf8')

  const listeners = {}
  const cacheMap = new Map()
  let skipWaitingCalled = false
  let clientsClaimCalled = false

  const makeCache = (name) => {
    if (!cacheMap.has(name)) cacheMap.set(name, new Map())
    const entries = cacheMap.get(name)
    return {
      addAll: async (urls) => {
        for (const u of urls) entries.set(u, { url: u, status: 200, body: `cached:${u}` })
      },
      put: async (req, resp) => {
        const key = typeof req === 'string' ? req : req.url
        entries.set(key, resp)
      },
      _entries: entries
    }
  }

  const mockCaches = {
    open: async (name) => makeCache(name),
    keys: async () => Array.from(cacheMap.keys()),
    delete: async (name) => cacheMap.delete(name),
    match: async (req) => {
      const key = typeof req === 'string' ? req : req.url
      for (const entries of cacheMap.values()) {
        if (entries.has(key)) return entries.get(key)
      }
      return undefined
    }
  }

  let mockFetchHandler = async () => ({ status: 200, headers: new Map(), clone() { return this } })

  const sandbox = {
    URL,
    Promise,
    caches: mockCaches,
    fetch: (req) => mockFetchHandler(req),
    self: {
      location: { origin: 'https://exbos.pages.dev' },
      addEventListener: (type, fn) => {
        listeners[type] = fn
      },
      skipWaiting: () => {
        skipWaitingCalled = true
      },
      clients: {
        claim: () => {
          clientsClaimCalled = true
        }
      }
    }
  }
  vm.runInNewContext(swCode, sandbox)

  // A. Install precaches APP_SHELL and calls skipWaiting
  let installPromise = null
  listeners.install({ waitUntil: (p) => { installPromise = p } })
  await installPromise
  assert.equal(skipWaitingCalled, true)
  const activeCacheName = Array.from(cacheMap.keys())[0]
  assert.ok(cacheMap.get(activeCacheName).has('/index.html'))
  assert.ok(cacheMap.get(activeCacheName).has('/manifest.webmanifest'))

  // B. Activate purges older caches and claims clients
  makeCache('exbos-pwa-old-v1')
  let activatePromise = null
  listeners.activate({ waitUntil: (p) => { activatePromise = p } })
  await activatePromise
  assert.equal(clientsClaimCalled, true)
  assert.equal(cacheMap.has('exbos-pwa-old-v1'), false)
  assert.equal(cacheMap.has(activeCacheName), true)

  const dispatchFetch = (req) => {
    let responsePromise = null
    listeners.fetch({
      request: req,
      respondWith: (p) => {
        responsePromise = p
      }
    })
    return responsePromise
  }

  // C. Non-GET mutations, /api/* calls, and cross-origin requests are NEVER intercepted
  assert.equal(dispatchFetch({ method: 'POST', url: 'https://exbos.pages.dev/api/v1/auth/login' }), null)
  assert.equal(dispatchFetch({ method: 'GET', url: 'https://exbos.pages.dev/api/v1/workspaces/buy-and-sell' }), null)
  assert.equal(dispatchFetch({ method: 'GET', url: 'https://exbos.onrender.com/api/v1/health' }), null)

  // D. /assets/* caches real JS chunks (application/javascript) and serves Cache-First
  let assetFetches = 0
  mockFetchHandler = async () => {
    assetFetches++
    return {
      status: 200,
      headers: { get: (h) => (h.toLowerCase() === 'content-type' ? 'application/javascript' : '') },
      body: 'console.log("chunk")',
      clone() { return { ...this } }
    }
  }
  const jsUrl = 'https://exbos.pages.dev/assets/Dashboard-abc123.js'
  const firstJs = await dispatchFetch({ method: 'GET', url: jsUrl })
  assert.equal(firstJs.status, 200)
  assert.equal(assetFetches, 1)
  // Second fetch served directly from cache (0 network calls!)
  const secondJs = await dispatchFetch({ method: 'GET', url: jsUrl })
  assert.equal(secondJs.body, 'console.log("chunk")')
  assert.equal(assetFetches, 1)

  // E. /assets/* MUST NEVER cache a text/html SPA fallback response as a JS chunk!
  mockFetchHandler = async () => ({
    status: 200,
    headers: { get: (h) => (h.toLowerCase() === 'content-type' ? 'text/html; charset=utf-8' : '') },
    body: '<!doctype html>',
    clone() { return { ...this } }
  })
  const badAssetUrl = 'https://exbos.pages.dev/assets/Stale-999.js'
  await dispatchFetch({ method: 'GET', url: badAssetUrl })
  assert.equal(cacheMap.get(activeCacheName).has(badAssetUrl), false)

  // F. Navigation request offline falls back to cached /index.html app shell
  mockFetchHandler = async () => {
    throw new TypeError('Failed to fetch')
  }
  const offlineNav = await dispatchFetch({ method: 'GET', mode: 'navigate', url: 'https://exbos.pages.dev/dashboard' })
  assert.equal(offlineNav.url, '/index.html')
})

// ---------------------------------------------------------------------------
// 4. Offline Returning-User Login Flow & IndexedDB Snapshot Round-Trip
// ---------------------------------------------------------------------------
test('offline returning login activates session and falls back cleanly to IndexedDB snapshot', async () => {
  installMockStorage()
  clearAuthTokens()

  // Simulate browser IndexedDB kv_store
  const idbData = new Map()
  globalThis.indexedDB = {
    open: () => {
      const req = {}
      const fakeDb = {
        objectStoreNames: { contains: () => true },
        createObjectStore: () => {},
        transaction: () => {
          const tx = { oncomplete: null, onerror: null }
          tx.objectStore = () => ({
            put: (val, key) => {
              idbData.set(key, val)
              setTimeout(() => tx.oncomplete && tx.oncomplete(), 0)
            },
            get: (key) => {
              const gReq = {}
              setTimeout(() => {
                gReq.result = idbData.get(key)
                if (gReq.onsuccess) gReq.onsuccess()
              }, 0)
              return gReq
            }
          })
          return tx
        }
      }
      setTimeout(() => {
        req.result = fakeDb
        if (req.onsuccess) req.onsuccess()
      }, 0)
      return req
    }
  }

  const scope = 'returning@kigali.rw'
  const profile = { email: scope, name: 'Returning Merchant', role: 'Owner', architectureId: 'buy-and-sell' }
  await saveOfflineCredentialVerifier(scope, 'OfflinePass!2026', profile)
  const wrote = await idbSet(`exbos_offline_cache_${scope}`, {
    workspaces: { 'buy-and-sell': { records: { Products: [{ id: 'IDB-P1', title: 'Sugar 50kg' }] } } },
    transactions: [{ id: 'IDB-TX1', amountRWF: 65000 }]
  })
  assert.equal(wrote, true)

  // Verify returning user offline login + IndexedDB hydration + markSessionActive
  const matchedUser = await verifyOfflineCredential(scope, 'OfflinePass!2026')
  assert.deepEqual(matchedUser, profile)
  markSessionActive()
  assert.equal(hasActiveSession(), true)

  const idbSnap = await idbGet(`exbos_offline_cache_${scope}`)
  assert.equal(idbSnap.workspaces['buy-and-sell'].records.Products[0].id, 'IDB-P1')
  assert.equal(idbSnap.transactions[0].amountRWF, 65000)

  // Wrong password or unknown first-time user offline is rejected
  assert.equal(await verifyOfflineCredential(scope, 'WrongPassword'), null)
  assert.equal(await verifyOfflineCredential('never.signed.in@kigali.rw', 'AnyPass'), null)
  clearAuthTokens()
})
