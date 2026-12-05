import test from 'node:test'
import assert from 'node:assert/strict'

import {
  getScopedCacheKey,
  getOfflineQueueKey,
  readScopedOfflineCache,
  writeScopedOfflineCache,
  getOfflineQueueFromStore,
  saveOfflineQueueToStore,
  enqueueOfflineActionToStore,
  retryFailedOfflineActionInStore,
  dismissFailedOfflineActionInStore,
  mergeServerWorkspacesWithLocalState,
  flushOfflineQueueEngine
} from '../src/utils/offlineSyncEngine.js'
import { readFailedOfflineActions } from '../src/utils/offlineStorage.js'

function installMockStorage({ quotaExceeded = false } = {}) {
  const map = new Map()
  const store = {
    getItem: (k) => (map.has(String(k)) ? map.get(String(k)) : null),
    setItem: (k, v) => {
      if (quotaExceeded) {
        const err = new Error('QuotaExceededError')
        err.name = 'QuotaExceededError'
        throw err
      }
      map.set(String(k), String(v))
    },
    removeItem: (k) => {
      map.delete(String(k))
    },
    clear: () => map.clear(),
    _map: map
  }
  globalThis.localStorage = store
  globalThis.sessionStorage = store
  globalThis.window = { localStorage: store, sessionStorage: store }
  return store
}

// ---------------------------------------------------------------------------
// 1. Scoped Queue Persistence, Legacy Migration, Cache & Quota Resilience
// ---------------------------------------------------------------------------
test('offline queue isolates tenants, migrates legacy queue, and handles localStorage quota errors cleanly', () => {
  const store = installMockStorage()

  assert.equal(getScopedCacheKey('Owner@Shop.RW'), 'exbos_offline_cache_owner@shop.rw')
  assert.equal(getOfflineQueueKey('Owner@Shop.RW'), 'exbos_offline_queue_owner@shop.rw')
  assert.equal(getOfflineQueueKey(''), 'exbos_offline_queue')

  // Legacy unscoped queue automatically migrates on first scoped read
  store.setItem('exbos_offline_queue', JSON.stringify([{ type: 'add', queueId: 'q_legacy_1', archId: 'buy-and-sell' }]))
  const migrated = getOfflineQueueFromStore('owner@shop.rw')
  assert.equal(migrated.length, 1)
  assert.equal(migrated[0].queueId, 'q_legacy_1')
  assert.equal(store.getItem('exbos_offline_queue'), null)

  // Tenant B starts with an isolated empty queue
  assert.deepEqual(getOfflineQueueFromStore('other@shop.rw'), [])

  // Scoped cache read/write
  writeScopedOfflineCache('owner@shop.rw', { 'buy-and-sell': { records: { Products: [{ id: 'P1' }] } } }, [{ id: 'TX1' }])
  const snap = readScopedOfflineCache('owner@shop.rw')
  assert.equal(snap.workspaces['buy-and-sell'].records.Products[0].id, 'P1')
  assert.equal(snap.transactions[0].id, 'TX1')
  assert.equal(readScopedOfflineCache('other@shop.rw'), null)

  // QuotaExceededError triggers onQuotaError callback instead of crashing
  installMockStorage({ quotaExceeded: true })
  let quotaCallbackFired = false
  const saved = saveOfflineQueueToStore([{ queueId: 'q_big', type: 'add' }], 'owner@shop.rw', {
    onQuotaError: () => {
      quotaCallbackFired = true
    }
  })
  assert.equal(quotaCallbackFired, true)
  assert.equal(saved.length, 1)
})

// ---------------------------------------------------------------------------
// 2. Full 12-Action-Type Flush with X-Idempotency-Key Forwarding
// ---------------------------------------------------------------------------
test('flushOfflineQueueEngine replays all 12 offline action types with X-Idempotency-Key and clears queue', async () => {
  installMockStorage()
  const scope = 'owner@kigali.rw'

  const actions = [
    { type: 'add', archId: 'buy-and-sell', moduleName: 'Sales', entry: { id: 'S-1', amountRWF: 25000 } },
    { type: 'add_tx', payload: { id: 'TX-1', amountRWF: 25000 } },
    { type: 'update', archId: 'buy-and-sell', moduleName: 'Products', recordId: 'P-1', updatedFields: { quantityDelta: -2 } },
    { type: 'delete', archId: 'buy-and-sell', moduleName: 'Products', recordId: 'P-OLD' },
    { type: 'delete_tx', txId: 'TX-OLD' },
    { type: 'workspace', archId: 'buy-and-sell', payload: { metrics: { openingCashRWF: 10000 } } },
    { type: 'commitment_add', commitmentId: 'CMT-1', payload: { id: 'CMT-1', name: 'Shop Rent', monthlyAmountRWF: 250000 } },
    { type: 'commitment_update', commitmentId: 'CMT-1', payload: { monthlyAmountRWF: 300000 } },
    { type: 'commitment_pay', commitmentId: 'CMT-1', payload: { amountRWF: 150000 } },
    { type: 'commitment_delete', commitmentId: 'CMT-1' },
    { type: 'shift_open', shiftId: 'SHF-1', payload: { id: 'SHF-1', openingFloatRWF: 50000 } },
    { type: 'shift_close', shiftId: 'SHF-1', payload: { countedCashRWF: 75000 } }
  ]

  for (const act of actions) {
    enqueueOfflineActionToStore(act, scope)
  }
  assert.equal(getOfflineQueueFromStore(scope).length, 12)

  const calls = []
  const ok = async (name, args) => {
    calls.push({ name, args })
    return { ok: true, status: 200 }
  }
  const fakeApi = {
    addModuleRecord: (...a) => ok('addModuleRecord', a),
    createTransaction: (...a) => ok('createTransaction', a),
    updateModuleRecord: (...a) => ok('updateModuleRecord', a),
    deleteModuleRecord: (...a) => ok('deleteModuleRecord', a),
    deleteTransaction: (...a) => ok('deleteTransaction', a),
    patchWorkspace: (...a) => ok('patchWorkspace', a),
    createCommitment: (...a) => ok('createCommitment', a),
    updateCommitment: (...a) => ok('updateCommitment', a),
    payCommitment: (...a) => ok('payCommitment', a),
    deleteCommitment: (...a) => ok('deleteCommitment', a),
    openShift: (...a) => ok('openShift', a),
    closeShift: (...a) => ok('closeShift', a)
  }

  const res = await flushOfflineQueueEngine({ scope, api: fakeApi, isOnline: () => true })
  assert.equal(res.processedCount, 12)
  assert.equal(res.authRequired, false)
  assert.equal(res.remainingQueue.length, 0)
  assert.equal(res.newlyFailed.length, 0)
  assert.equal(getOfflineQueueFromStore(scope).length, 0)

  // Verify X-Idempotency-Key (queueId) was passed on every idempotent endpoint
  const byName = Object.fromEntries(calls.map((c) => [c.name, c.args]))
  assert.ok(String(byName.addModuleRecord[3]).startsWith('q_'))
  assert.ok(String(byName.createTransaction[1]).startsWith('q_'))
  assert.ok(String(byName.updateModuleRecord[4]).startsWith('q_'))
  assert.ok(String(byName.deleteModuleRecord[3]).startsWith('q_'))
  assert.ok(String(byName.deleteTransaction[1]).startsWith('q_'))
  assert.ok(String(byName.createCommitment[1]).startsWith('q_'))
  assert.ok(String(byName.payCommitment[2]).startsWith('q_'))
  assert.ok(String(byName.openShift[1]).startsWith('q_'))
  assert.ok(String(byName.closeShift[2]).startsWith('q_'))
})

// ---------------------------------------------------------------------------
// 3. Per-Record FIFO Ordering, Cross-Tenant Guard & Network Retry Safety
// ---------------------------------------------------------------------------
test('flushOfflineQueueEngine enforces per-record FIFO ordering on network drop and blocks cross-tenant replay', async () => {
  installMockStorage()
  const scope = 'tenant-a@exbos.rw'

  // Record P1 has 2 dependent mutations (add -> update); P2 is independent; P3 belongs to Tenant B!
  enqueueOfflineActionToStore(
    { queueId: 'q_p1_add', type: 'add', archId: 'buy-and-sell', moduleName: 'Products', entry: { id: 'P1', title: 'Rice' } },
    scope
  )
  enqueueOfflineActionToStore(
    { queueId: 'q_p1_upd', type: 'update', archId: 'buy-and-sell', moduleName: 'Products', recordId: 'P1', updatedFields: { sellingPriceRWF: 35000 } },
    scope
  )
  enqueueOfflineActionToStore(
    { queueId: 'q_p2_add', type: 'add', archId: 'buy-and-sell', moduleName: 'Products', entry: { id: 'P2', title: 'Sugar' } },
    scope
  )
  // Tampered cross-tenant item injected into Tenant A's queue
  enqueueOfflineActionToStore(
    { queueId: 'q_foreign', scopeKey: 'tenant-b@exbos.rw', type: 'add', archId: 'buy-and-sell', moduleName: 'Products', entry: { id: 'P3', title: 'Foreign' } },
    scope
  )

  const attempted = []
  const fakeApi = {
    addModuleRecord: async (_arch, _mod, entry) => {
      attempted.push(`add:${entry.id}`)
      if (entry.id === 'P1') return { ok: false, status: 503, error: 'Database waking up' }
      return { ok: true, status: 201 }
    },
    updateModuleRecord: async (_arch, _mod, recordId) => {
      attempted.push(`update:${recordId}`)
      return { ok: true, status: 200 }
    }
  }

  const res = await flushOfflineQueueEngine({ scope, api: fakeApi, isOnline: () => true })
  // P1 update was HELD back because P1 add failed with 503; P2 synced cleanly; P3 was NEVER attempted!
  assert.deepEqual(attempted, ['add:P1', 'add:P2'])
  assert.equal(res.processedCount, 1)
  assert.deepEqual(
    res.remainingQueue.map((x) => x.queueId),
    ['q_p1_add', 'q_p1_upd', 'q_foreign']
  )
})

// ---------------------------------------------------------------------------
// 4. 401 Session-Expired Safe Pause, 404 Idempotent Deletes & 4xx Quarantine + Retry/Dismiss
// ---------------------------------------------------------------------------
test('flushOfflineQueueEngine pauses safely on 401, treats delete 404 as synced, and quarantines 4xx with retry/dismiss', async () => {
  installMockStorage()
  const scope = 'owner@kigali.rw'

  // Scenario A: 401 stops flush immediately and keeps all remaining items intact
  enqueueOfflineActionToStore({ queueId: 'q_1', type: 'add', archId: 'buy-and-sell', moduleName: 'Sales', entry: { id: 'S1' } }, scope)
  enqueueOfflineActionToStore({ queueId: 'q_2', type: 'add', archId: 'buy-and-sell', moduleName: 'Sales', entry: { id: 'S2' } }, scope)

  const r401 = await flushOfflineQueueEngine({
    scope,
    api: { addModuleRecord: async () => ({ ok: false, status: 401, error: 'Token expired' }) },
    isOnline: () => true
  })
  assert.equal(r401.authRequired, true)
  assert.equal(r401.processedCount, 0)
  assert.equal(r401.remainingQueue.length, 2)
  assert.equal(readFailedOfflineActions(scope).length, 0)

  // Scenario B: 404 on delete/delete_tx/commitment_delete = idempotent success; 403/402 -> Failed Sync quarantine
  saveOfflineQueueToStore([], scope)
  enqueueOfflineActionToStore({ queueId: 'q_del404', type: 'delete', archId: 'buy-and-sell', moduleName: 'Products', recordId: 'P-GONE' }, scope)
  enqueueOfflineActionToStore({ queueId: 'q_deltx404', type: 'delete_tx', txId: 'TX-GONE' }, scope)
  enqueueOfflineActionToStore({ queueId: 'q_delcmt404', type: 'commitment_delete', commitmentId: 'CMT-GONE' }, scope)
  enqueueOfflineActionToStore({ queueId: 'q_forbid', type: 'add', archId: 'buy-and-sell', moduleName: 'Products', entry: { id: 'P-BLK' } }, scope)

  const rMix = await flushOfflineQueueEngine({
    scope,
    api: {
      deleteModuleRecord: async () => ({ ok: false, status: 404 }),
      deleteTransaction: async () => ({ ok: false, status: 404 }),
      deleteCommitment: async () => ({ ok: false, status: 404 }),
      addModuleRecord: async () => ({ ok: false, status: 403, data: { error: 'Branch Frozen by Main HQ' } })
    },
    isOnline: () => true
  })
  assert.equal(rMix.processedCount, 3)
  assert.equal(rMix.remainingQueue.length, 0)
  assert.equal(rMix.newlyFailed.length, 1)
  assert.equal(rMix.newlyFailed[0].failureStatus, 403)
  assert.equal(rMix.newlyFailed[0].failureReason, 'Branch Frozen by Main HQ')

  // Retry moves quarantined item back into pending queue with fresh queueId and clean payload
  const retried = retryFailedOfflineActionInStore('q_forbid', scope)
  assert.equal(retried.retried, true)
  assert.equal(retried.failedList.length, 0)
  assert.equal(retried.queue.length, 1)
  assert.notEqual(retried.item.queueId, 'q_forbid')
  assert.equal(retried.item.failureReason, undefined)

  // Put another failed item and verify dismiss removes it permanently
  const r402 = await flushOfflineQueueEngine({
    scope,
    api: { addModuleRecord: async () => ({ ok: false, status: 402, data: { error: 'Upgrade to Bronze' } }) },
    isOnline: () => true
  })
  assert.equal(r402.failedList.length, 1)
  const afterDismiss = dismissFailedOfflineActionInStore(r402.failedList[0].queueId, scope)
  assert.equal(afterDismiss.length, 0)
  assert.equal(readFailedOfflineActions(scope).length, 0)
})

// ---------------------------------------------------------------------------
// 5. Server/Local Workspace Merge: Tombstone Suppression & Optimistic Preservation
// ---------------------------------------------------------------------------
test('mergeServerWorkspacesWithLocalState suppresses deleted tombstones and preserves unsynced offline records', () => {
  const nowTs = 1_700_000_100_000
  const pendingMap = new Map([
    ['P-CONFIRMED', nowTs - 2000],
    ['P-INFLIGHT', nowTs - 5000],
    ['P-EXPIRED-OPT', nowTs - 60000]
  ])
  const deletedIds = new Set(['P-DELETED', 'cat-name:obsolete category'])
  const queuedAddIds = new Set(['P-QUEUED'])

  const serverWsMap = {
    'buy-and-sell': {
      businessName: 'Kigali Mart',
      records: {
        Products: [
          { id: 'P-CONFIRMED', title: 'Sugar 50kg (Server)', currentStock: 18 },
          { id: 'P-DELETED', title: 'Ghost Deleted Item', currentStock: 5 }
        ],
        Inventory: [
          { id: 'P-CONFIRMED', title: 'Sugar 50kg (Server)', currentStock: 18 }
        ],
        Categories: [
          'Beverages',
          'Obsolete Category',
          { id: 'cat-elec', name: 'Electronics' }
        ]
      }
    }
  }

  const localWsMap = {
    'buy-and-sell': {
      records: {
        Products: [
          { id: 'P-CONFIRMED', title: 'Sugar 50kg (Stale Local)', currentStock: 20 },
          { id: 'P-QUEUED', title: 'Offline Queued Soap', currentStock: 10 },
          { id: 'P-PENDING', title: 'Offline Pending Oil', _pendingSync: true },
          { id: 'P-INFLIGHT', title: 'In-Flight Recent Record' },
          { id: 'P-EXPIRED-OPT', title: 'Stale Unqueued Orphan' },
          { id: 'P-DELETED', title: 'Ghost Deleted Item' }
        ]
      }
    }
  }

  const merged = mergeServerWorkspacesWithLocalState({
    serverWsMap,
    localWsMap,
    deletedIds,
    pendingMap,
    queuedAddIds,
    nowTs
  })

  const prods = merged['buy-and-sell'].records.Products
  const prodIds = prods.map((p) => p.id)

  // Confirmed server record wins & clears pendingMap entry
  assert.equal(prods.find((p) => p.id === 'P-CONFIRMED').title, 'Sugar 50kg (Server)')
  assert.equal(pendingMap.has('P-CONFIRMED'), false)

  // Unsynced offline records are preserved (never flash-disappear!)
  assert.ok(prodIds.includes('P-QUEUED'))
  assert.ok(prodIds.includes('P-PENDING'))
  assert.ok(prodIds.includes('P-INFLIGHT'))

  // Tombstoned deleted record & stale unqueued orphan are excluded
  assert.ok(!prodIds.includes('P-DELETED'))
  assert.ok(!prodIds.includes('P-EXPIRED-OPT'))

  // Inventory merges sibling Products without duplicating P-CONFIRMED
  const invIds = merged['buy-and-sell'].records.Inventory.map((p) => p.id)
  assert.equal(invIds.filter((id) => id === 'P-CONFIRMED').length, 1)

  // Tombstoned Category NEVER resurrects (case-insensitive)
  const catNames = merged['buy-and-sell'].records.Categories.map((c) => c.name)
  assert.ok(catNames.includes('Beverages'))
  assert.ok(catNames.includes('Electronics'))
  assert.ok(!catNames.some((n) => n.toLowerCase() === 'obsolete category'))
})
