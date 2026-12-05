/**
 * ExBOS Pure Offline Sync, Queue & Reconciliation Engine.
 *
 * Zero React dependencies — shared directly by ExbosContext.jsx in production
 * and unit-tested deterministically under Node (`node --test`).
 */

import {
  idbSet,
  generateQueueId,
  readFailedOfflineActions,
  writeFailedOfflineActions
} from './offlineStorage.js'

export function normalizeScope(scope) {
  return String(scope || '').trim().toLowerCase()
}

export function getScopedCacheKey(scope) {
  const s = normalizeScope(scope)
  return s ? `exbos_offline_cache_${s}` : ''
}

export function getOfflineQueueKey(scope) {
  const s = normalizeScope(scope)
  return s ? `exbos_offline_queue_${s}` : 'exbos_offline_queue'
}

export function readScopedOfflineCache(scope) {
  const key = getScopedCacheKey(scope)
  if (!key) return null
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (parsed && typeof parsed === 'object') return parsed
  } catch {
    /* ignore corrupt cache */
  }
  return null
}

export function writeScopedOfflineCache(scope, wsData, txData) {
  const key = getScopedCacheKey(scope)
  if (!key) return null
  const payload = {
    workspaces: wsData,
    transactions: txData,
    cachedAt: new Date().toISOString()
  }
  // Primary large-capacity store: IndexedDB (hundreds of MB, non-blocking)
  idbSet(key, payload).catch(() => {})
  // Fast synchronous boot mirror: localStorage (gracefully handles 5MB quota)
  try {
    localStorage.setItem(key, JSON.stringify(payload))
  } catch {
    // IndexedDB already holds the full snapshot if localStorage exceeds 5MB quota
  }
  return payload
}

export function getOfflineQueueFromStore(scope) {
  try {
    const key = getOfflineQueueKey(scope)
    const q = localStorage.getItem(key)
    if (q) {
      const parsed = JSON.parse(q)
      return Array.isArray(parsed) ? parsed : []
    }
    // One-time migration from legacy unscoped queue if present
    if (key !== 'exbos_offline_queue') {
      const legacy = localStorage.getItem('exbos_offline_queue')
      if (legacy) {
        const parsedLegacy = JSON.parse(legacy)
        if (Array.isArray(parsedLegacy) && parsedLegacy.length > 0) {
          localStorage.setItem(key, JSON.stringify(parsedLegacy))
          localStorage.removeItem('exbos_offline_queue')
          return parsedLegacy
        }
      }
    }
    return []
  } catch {
    return []
  }
}

export function saveOfflineQueueToStore(q, scope, { onQuotaError } = {}) {
  const safeList = Array.isArray(q) ? q : []
  const key = getOfflineQueueKey(scope)
  idbSet(key, safeList).catch(() => {})
  try {
    localStorage.setItem(key, JSON.stringify(safeList))
  } catch (err) {
    if (typeof onQuotaError === 'function') {
      onQuotaError(err)
    }
  }
  return safeList
}

export function enqueueOfflineActionToStore(action, scope, { onQuotaError } = {}) {
  const normScope = normalizeScope(scope)
  const queue = getOfflineQueueFromStore(normScope)
  const item = {
    ...action,
    queueId: action.queueId || generateQueueId(),
    scopeKey: action.scopeKey ? normalizeScope(action.scopeKey) : normScope,
    queuedAt: action.queuedAt || Date.now()
  }
  queue.push(item)
  saveOfflineQueueToStore(queue, normScope, { onQuotaError })
  return { item, queue }
}

export function retryFailedOfflineActionInStore(queueId, scope, { onQuotaError } = {}) {
  const normScope = normalizeScope(scope)
  const currentFailed = readFailedOfflineActions(normScope)
  const target = currentFailed.find((item) => item.queueId === queueId)
  if (!target) {
    return { retried: false, failedList: currentFailed, queue: getOfflineQueueFromStore(normScope) }
  }
  const nextFailed = currentFailed.filter((item) => item.queueId !== queueId)
  writeFailedOfflineActions(normScope, nextFailed)
  const { failedAt, failureReason, failureStatus, ...cleanAction } = target
  const { item, queue } = enqueueOfflineActionToStore(
    { ...cleanAction, queueId: generateQueueId() },
    normScope,
    { onQuotaError }
  )
  return { retried: true, item, failedList: nextFailed, queue }
}

export function dismissFailedOfflineActionInStore(queueId, scope) {
  const normScope = normalizeScope(scope)
  const nextFailed = readFailedOfflineActions(normScope).filter((item) => item.queueId !== queueId)
  writeFailedOfflineActions(normScope, nextFailed)
  return nextFailed
}

/**
 * Merge authoritative server workspace snapshots with local optimistic records
 * while strictly suppressing deleted tombstones (Products & Categories).
 */
export function mergeServerWorkspacesWithLocalState({
  serverWsMap,
  localWsMap,
  cleanBase = {},
  deletedIds = new Set(),
  pendingMap = new Map(),
  queuedAddIds = new Set(),
  nowTs = Date.now()
}) {
  const mergedOut = { ...cleanBase, ...(localWsMap || {}) }

  Object.keys(serverWsMap || {}).forEach((archKey) => {
    const sWs = serverWsMap[archKey]
    if (!sWs || typeof sWs !== 'object') return
    const lWs = mergedOut[archKey] || cleanBase[archKey] || {}
    const sRecs = sWs.records || {}
    const lRecs = lWs.records || {}
    const allBuckets = new Set([...Object.keys(lRecs), ...Object.keys(sRecs), 'Inventory', 'Products'])
    const nextRecords = {}

    allBuckets.forEach((bName) => {
      const serverArr = Array.isArray(sRecs[bName]) ? sRecs[bName] : []
      const extraProductArr =
        bName === 'Inventory'
          ? [
              ...(Array.isArray(sRecs['Products']) ? sRecs['Products'] : []),
              ...(Array.isArray(sRecs['FinishedGoods']) ? sRecs['FinishedGoods'] : []),
              ...(Array.isArray(sRecs['Stock']) ? sRecs['Stock'] : [])
            ]
          : []
      const seen = new Set()
      const combined = []

      // Server (MongoDB Atlas) is the source of truth for confirmed records
      for (const item of [...serverArr, ...extraProductArr]) {
        if (!item || (typeof item !== 'object' && typeof item !== 'string')) continue
        if (typeof item === 'string' && bName === 'Categories') {
          const cLow = item.trim().toLowerCase()
          if (!cLow || deletedIds.has(`cat-name:${cLow}`) || seen.has(`cat-name:${cLow}`)) continue
          seen.add(`cat-name:${cLow}`)
          combined.push({ id: `cat-${cLow.replace(/[^a-z0-9]/g, '-')}`, name: item.trim(), status: 'Active' })
          continue
        }
        if (typeof item !== 'object') continue
        const idStr = String(item.id || '')
        const catNameLow =
          bName === 'Categories'
            ? String(item.name || item.title || item.category || '').trim().toLowerCase()
            : ''
        if (!idStr || seen.has(idStr) || deletedIds.has(idStr)) continue
        if (catNameLow && (deletedIds.has(`cat-name:${catNameLow}`) || seen.has(`cat-name:${catNameLow}`))) continue
        seen.add(idStr)
        if (catNameLow) seen.add(`cat-name:${catNameLow}`)
        // Server has confirmed this item; clear any pending optimistic hold
        if (pendingMap.has(idStr) && !queuedAddIds.has(idStr)) {
          pendingMap.delete(idStr)
        }
        combined.push(item)
      }

      // Preserve any locally added / unsynced / in-flight optimistic records that have not
      // yet appeared in the server snapshot so newly added products NEVER flash and disappear!
      const localArr = Array.isArray(lRecs[bName]) ? lRecs[bName] : []
      const preservedLocal = []
      for (const lItem of localArr) {
        if (!lItem || typeof lItem !== 'object') continue
        const idStr = String(lItem.id || '')
        const catNameLow =
          bName === 'Categories'
            ? String(lItem.name || lItem.title || lItem.category || '').trim().toLowerCase()
            : ''
        if (!idStr || seen.has(idStr) || deletedIds.has(idStr)) continue
        if (catNameLow && (deletedIds.has(`cat-name:${catNameLow}`) || seen.has(`cat-name:${catNameLow}`))) continue
        const pendingTs = pendingMap.get(idStr)
        const isRecentOptimistic = Boolean(pendingTs && nowTs - pendingTs < 45000)
        if (lItem._pendingSync || queuedAddIds.has(idStr) || isRecentOptimistic) {
          seen.add(idStr)
          if (catNameLow) seen.add(`cat-name:${catNameLow}`)
          preservedLocal.push(lItem)
        }
      }
      nextRecords[bName] = [...preservedLocal, ...combined]
    })

    mergedOut[archKey] = {
      ...lWs,
      ...sWs,
      metrics: { ...(lWs.metrics || {}), ...(sWs.metrics || {}) },
      records: nextRecords
    }
  })

  return mergedOut
}

/**
 * Flush queued offline mutations for a tenant scope in strict per-record FIFO order.
 * Supports all 12 offline action types with X-Idempotency-Key replay safety,
 * 401 session-expired pause, 404 idempotent deletes, and Failed Sync quarantine for 4xx errors.
 */
export async function flushOfflineQueueEngine({
  scope,
  api,
  isOnline = () => (typeof navigator === 'undefined' ? true : navigator.onLine !== false),
  getQueue = (s) => getOfflineQueueFromStore(s),
  saveQueue = (q, s) => saveOfflineQueueToStore(q, s),
  readFailed = (s) => readFailedOfflineActions(s),
  writeFailed = (s, list) => writeFailedOfflineActions(s, list)
}) {
  const normScope = normalizeScope(scope)
  const rawQueue = getQueue(normScope)
  if (!rawQueue || rawQueue.length === 0) {
    return {
      empty: true,
      processedCount: 0,
      authRequired: false,
      newlyFailed: [],
      remainingQueue: [],
      failedList: readFailed(normScope)
    }
  }

  // Ensure every legacy queued item has a stable queueId for safe merge reconciliation
  const queue = rawQueue.map((item, idx) =>
    item.queueId ? item : { ...item, queueId: `legacy_${idx}_${item.queuedAt || Date.now()}` }
  )

  const processedQueueIds = new Set()
  const failedRecordIds = new Set()
  const newlyFailed = []
  let processedCount = 0
  let authRequired = false

  for (const item of queue) {
    // Safety guard: never replay another user's queued mutation into the active account
    if (item.scopeKey && normScope && normalizeScope(item.scopeKey) !== normScope) {
      continue
    }

    const itemRecordId = String(
      item.recordId ||
        item.entry?.id ||
        item.txId ||
        item.commitmentId ||
        item.shiftId ||
        item.payload?.id ||
        ''
    )
    // Preserve strict FIFO dependency order per record: if an earlier action on this record failed,
    // hold subsequent updates/deletes for the same record in the queue.
    if (itemRecordId && failedRecordIds.has(itemRecordId)) {
      continue
    }

    try {
      let res
      if (item.type === 'add') {
        res = await api.addModuleRecord(item.archId, item.moduleName, item.entry, item.queueId)
      } else if (item.type === 'add_tx') {
        res = await api.createTransaction(item.payload, item.queueId)
      } else if (item.type === 'update') {
        res = await api.updateModuleRecord(item.archId, item.moduleName, item.recordId, item.updatedFields, item.queueId)
      } else if (item.type === 'delete') {
        res = await api.deleteModuleRecord(item.archId, item.moduleName, item.recordId, item.queueId)
      } else if (item.type === 'delete_tx') {
        res = await api.deleteTransaction(item.txId, item.queueId)
      } else if (item.type === 'workspace') {
        res = await api.patchWorkspace(item.archId, item.payload)
      } else if (item.type === 'commitment_add') {
        res = await api.createCommitment(item.payload, item.queueId)
      } else if (item.type === 'commitment_update') {
        res = await api.updateCommitment(item.commitmentId, item.payload, item.queueId)
      } else if (item.type === 'commitment_delete') {
        res = await api.deleteCommitment(item.commitmentId, item.queueId)
      } else if (item.type === 'commitment_pay') {
        res = await api.payCommitment(item.commitmentId, item.payload, item.queueId)
      } else if (item.type === 'shift_open') {
        res = await api.openShift(item.payload, item.queueId)
      } else if (item.type === 'shift_close') {
        res = await api.closeShift(item.shiftId, item.payload, item.queueId)
      }

      // Treat 404 on delete/delete_tx/commitment_delete as already deleted on server (idempotent success)
      const isIdempotentDelete =
        (item.type === 'delete' || item.type === 'delete_tx' || item.type === 'commitment_delete') &&
        res?.status === 404

      if (res?.ok || isIdempotentDelete) {
        processedCount++
        processedQueueIds.add(item.queueId)
      } else if (res?.status === 401) {
        // Critical data-safety guard: JWT expired while offline.
        // Stop flushing immediately and KEEP all remaining items safely in the queue!
        authRequired = true
        break
      } else if (res?.status === 0 || res?.status >= 500 || !isOnline()) {
        if (itemRecordId) failedRecordIds.add(itemRecordId)
      } else {
        // 400 / 402 / 403 / 422 — never silently drop; move to Failed Sync list with reason
        processedQueueIds.add(item.queueId)
        newlyFailed.push({
          ...item,
          failedAt: Date.now(),
          failureStatus: res?.status || 400,
          failureReason:
            res?.data?.error ||
            res?.data?.message ||
            res?.error ||
            `Rejected by server (HTTP ${res?.status || 400})`
        })
      }
    } catch {
      if (itemRecordId) failedRecordIds.add(itemRecordId)
    }
  }

  let mergedFailed = readFailed(normScope)
  if (newlyFailed.length > 0) {
    mergedFailed = [...mergedFailed, ...newlyFailed]
    writeFailed(normScope, mergedFailed)
  }

  // Re-read latest queue and remove ONLY items confirmed processed or moved to failed list
  const latestQueue = getQueue(normScope).map((item, idx) =>
    item.queueId ? item : { ...item, queueId: `legacy_${idx}_${item.queuedAt || Date.now()}` }
  )
  const remainingQueue = latestQueue.filter((item) => !processedQueueIds.has(item.queueId))
  saveQueue(remainingQueue, normScope)

  return {
    empty: false,
    processedCount,
    authRequired,
    newlyFailed,
    remainingQueue,
    failedList: mergedFailed
  }
}
