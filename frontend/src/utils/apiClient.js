import { reportSystemError } from './errorReporter.js'
import {
  getAccessToken,
  getRefreshToken,
  setAuthTokens,
  shouldSendBearerHeader,
  enableBearerFallback,
  isCookieAuthPreferred
} from './tokenVault.js'

export function isTokenValid(token) {
  if (!token || typeof token !== 'string') return false
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return false
    const base64Url = parts[1]
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/')
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    )
    const payload = JSON.parse(jsonPayload)
    if (!payload.exp) return true
    const now = Math.floor(Date.now() / 1000)
    return payload.exp > now
  } catch {
    return false
  }
}

const PRODUCTION_BACKEND_ORIGIN = 'https://exbos.onrender.com'

function isLocalHost(host) {
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host.startsWith('192.168.') ||
    host.startsWith('10.')
  )
}

export function resolveBackendOrigin() {
  const envBase = (import.meta?.env?.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '')
  if (envBase) {
    return envBase.replace(/\/api\/v1$/, '')
  }
  if (typeof window !== 'undefined' && window.location) {
    const host = window.location.hostname || '127.0.0.1'
    if (isLocalHost(host)) {
      return `http://${host}:5000`
    }
    return PRODUCTION_BACKEND_ORIGIN
  }
  return PRODUCTION_BACKEND_ORIGIN
}

export function resolveApiBase() {
  return `${resolveBackendOrigin()}/api/v1`
}

export function resolveStorageUrl(scopeParam = '') {
  return `${resolveBackendOrigin()}/api/storage${scopeParam}`
}

export function getAuthHeaders({ forceBearer = false } = {}) {
  const headers = { 'Content-Type': 'application/json' }
  const token = getAccessToken()
  if (token && (forceBearer || shouldSendBearerHeader())) {
    headers['Authorization'] = `Bearer ${token}`
  }
  return headers
}

const inFlightGetRequests = new Map()
let inFlightRefreshPromise = null

export async function tryRefreshAccessToken() {
  if (inFlightRefreshPromise) return inFlightRefreshPromise
  inFlightRefreshPromise = (async () => {
    try {
      const refreshHeaders = { 'Content-Type': 'application/json' }
      const memRefresh = getRefreshToken()
      if (memRefresh && !isCookieAuthPreferred()) {
        refreshHeaders['Authorization'] = `Bearer ${memRefresh}`
      }
      let res = await fetch(`${resolveApiBase()}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: refreshHeaders
      })
      if (res.status === 401 && memRefresh && isCookieAuthPreferred()) {
        enableBearerFallback()
        res = await fetch(`${resolveApiBase()}/auth/refresh`, {
          method: 'POST',
          credentials: 'include',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${memRefresh}`
          }
        })
      }
      if (!res.ok) return false
      const json = await res.json().catch(() => null)
      const newToken = json?.data?.access_token || json?.access_token
      if (newToken) {
        setAuthTokens(newToken)
        return true
      }
      return false
    } catch {
      return false
    } finally {
      inFlightRefreshPromise = null
    }
  })()
  return inFlightRefreshPromise
}

export async function apiRequest(endpoint, { method = 'GET', body = null, timeoutMs = 25000, idempotencyKey = null } = {}) {
  // Fast-fail immediately when the browser is offline — zero delay and zero raw "Failed to fetch"
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      ok: false,
      status: 0,
      offline: true,
      error: 'You are currently offline. Your work is saved on this device and will sync automatically when you reconnect.'
    }
  }

  const isGet = method === 'GET' && body === null
  const dedupeKey = isGet ? `${resolveApiBase()}${endpoint}` : null
  if (dedupeKey && inFlightGetRequests.has(dedupeKey)) {
    return inFlightGetRequests.get(dedupeKey)
  }

  const runRequest = async () => {
    const fetchWithTimeout = async (url, options, ms) => {
      if (typeof AbortController === 'undefined' || !ms) {
        return fetch(url, options)
      }
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(new Error('Request timed out')), ms)
      try {
        return await fetch(url, { ...options, signal: controller.signal })
      } finally {
        clearTimeout(timer)
      }
    }

    try {
      const reqHeaders = getAuthHeaders()
      if (idempotencyKey) {
        reqHeaders['X-Idempotency-Key'] = String(idempotencyKey)
      }
      const options = {
        method,
        credentials: 'include',
        headers: reqHeaders
      }
      if (body !== null) {
        options.body = JSON.stringify(body)
      }
      const apiBase = resolveApiBase()
      let response
      try {
        response = await fetchWithTimeout(`${apiBase}${endpoint}`, options, timeoutMs)
      } catch (firstErr) {
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          throw firstErr
        }
        const firstMsg = String(firstErr?.message || firstErr || '').toLowerCase()
        const wasTimeout =
          firstErr?.name === 'AbortError' ||
          firstMsg.includes('abort') ||
          firstMsg.includes('timed out')
        if (typeof window !== 'undefined' && isLocalHost(window.location?.hostname || '') && !wasTimeout) {
          // Fallback to Vite proxy on localhost if direct port 5000 is unreachable
          response = await fetchWithTimeout(`/api/v1${endpoint}`, options, timeoutMs)
        } else if (method === 'GET' && !wasTimeout) {
          // Retry once ONLY on fast transient connection reset — NEVER retry after a timeout!
          await new Promise((r) => setTimeout(r, 400))
          response = await fetchWithTimeout(`${apiBase}${endpoint}`, options, Math.min(timeoutMs, 10000))
        } else {
          throw firstErr
        }
      }
      if (
        response.status === 401 &&
        !String(endpoint || '').startsWith('/auth/login') &&
        !String(endpoint || '').startsWith('/auth/register') &&
        !String(endpoint || '').startsWith('/auth/refresh')
      ) {
        // If browser blocked cross-origin HttpOnly cookie, transparently fall back to in-memory token
        if (isCookieAuthPreferred() && getAccessToken()) {
          enableBearerFallback()
          const fallbackHeaders = getAuthHeaders({ forceBearer: true })
          if (idempotencyKey) fallbackHeaders['X-Idempotency-Key'] = String(idempotencyKey)
          response = await fetchWithTimeout(
            `${apiBase}${endpoint}`,
            { ...options, headers: fallbackHeaders },
            timeoutMs
          )
        }
        if (response.status === 401) {
          const refreshed = await tryRefreshAccessToken()
          if (refreshed) {
            const retryHeaders = getAuthHeaders()
            if (idempotencyKey) retryHeaders['X-Idempotency-Key'] = String(idempotencyKey)
            response = await fetchWithTimeout(
              `${apiBase}${endpoint}`,
              { ...options, headers: retryHeaders },
              timeoutMs
            )
          } else if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('exbos:session-expired'))
          }
        }
      }
      const data = await response.json().catch(() => null)
      if (response.status === 403 && typeof window !== 'undefined') {
        const code = data?.details?.code || data?.code || ''
        if (code === 'ACCOUNT_SUSPENDED' || code === 'ACCOUNT_DELETED') {
          window.dispatchEvent(
            new CustomEvent('exbos:account-suspended', {
              detail: {
                code,
                reason: data?.details?.reason || data?.error || 'Your account has been suspended by ExBOS Super Admin.'
              }
            })
          )
        }
      }
      if (response.status === 402 && typeof window !== 'undefined') {
        const detail =
          (data?.details && typeof data.details === 'object' ? data.details : null) || {
            code: 'PLAN_LIMIT_REACHED',
            message: data?.error || data?.message || 'Upgrade your ExBOS plan to unlock this feature.',
            requiredPlan: 'Silver'
          }
        window.dispatchEvent(new CustomEvent('exbos:plan-limit', { detail }))
      }
      if (response.status >= 500 && !String(endpoint || '').includes('/health/report-error')) {
        try {
          reportSystemError({
            source: 'api-5xx',
            message: data?.error || data?.message || `HTTP ${response.status} on ${endpoint}`,
            statusCode: response.status,
            endpoint
          })
        } catch {
          /* ignore reporting errors */
        }
      }
      return {
        ok: response.ok,
        status: response.status,
        data,
        error: !response.ok ? data?.error || data?.message || 'Request failed' : null
      }
    } catch (err) {
      const rawMsg = String(err?.message || err || '')
      const lower = rawMsg.toLowerCase()
      const isOfflineErr =
        (typeof navigator !== 'undefined' && navigator.onLine === false) ||
        lower.includes('failed to fetch') ||
        lower.includes('networkerror') ||
        lower.includes('load failed') ||
        lower.includes('network request failed') ||
        lower.includes('internet_disconnected')
      const isTimeout = err?.name === 'AbortError' || lower.includes('abort') || lower.includes('timed out')
      const friendly = isOfflineErr
        ? 'You are currently offline. Your work is saved on this device and will sync automatically when you reconnect.'
        : isTimeout
        ? 'Connection is slow or offline. Changes are saved locally and will sync automatically once connected.'
        : rawMsg || 'Connection interrupted. Please try again.'
      return { ok: false, status: 0, offline: isOfflineErr || isTimeout, error: friendly }
    }
  }

  const promise = runRequest()
  if (dedupeKey) {
    inFlightGetRequests.set(dedupeKey, promise)
    promise.finally(() => {
      if (inFlightGetRequests.get(dedupeKey) === promise) {
        inFlightGetRequests.delete(dedupeKey)
      }
    })
  }
  return promise
}

function getActiveScopeQuery() {
  try {
    const saved = localStorage.getItem('exbos_user')
    if (saved) {
      const parsed = JSON.parse(saved)
      const scopeEmail = parsed?.ownerScopeKey || parsed?.email
      if (scopeEmail) {
        return `?scopeKey=${encodeURIComponent(String(scopeEmail).toLowerCase())}`
      }
    }
  } catch {
    /* ignore */
  }
  return ''
}

function withScope(path) {
  const scopeQuery = getActiveScopeQuery()
  if (!scopeQuery) return path
  return path.includes('?') ? `${path}&${scopeQuery.slice(1)}` : `${path}${scopeQuery}`
}

export const exbosApi = {
  health: () => apiRequest('/health', { timeoutMs: 15000 }),
  sendVerification: (payload) =>
    apiRequest('/auth/send-verification', { method: 'POST', body: payload }),
  verifyEmail: (payload) =>
    apiRequest('/auth/verify-email', { method: 'POST', body: payload }),
  getVerificationStatus: (email) =>
    apiRequest(`/auth/verification-status?email=${encodeURIComponent(email || '')}`),
  login: (payload) => apiRequest('/auth/login', { method: 'POST', body: payload }),
  logoutSession: () => apiRequest('/auth/logout', { method: 'POST' }),
  register: (payload) => apiRequest('/auth/register', { method: 'POST', body: payload }),
  getMe: () => apiRequest('/auth/me'),
  updateProfile: (payload) => apiRequest('/auth/me', { method: 'PATCH', body: payload }),
  forgotPassword: (email, channel = 'email', phone = '') =>
    apiRequest('/auth/forgot-password', {
      method: 'POST',
      body: phone ? { email, channel, phone } : { email, channel }
    }),
  resetPassword: (payload) =>
    apiRequest('/auth/reset-password', { method: 'POST', body: payload }),
  deleteAccount: (payload = {}) =>
    apiRequest('/auth/delete-account', { method: 'DELETE', body: payload }),
  addBusinessArchitecture: (architectureId) =>
    apiRequest('/auth/architectures', { method: 'POST', body: { architectureId } }),
  replaceBusinessArchitecture: (deleteArchitectureId, newArchitectureId, confirmText = 'DELETE') =>
    apiRequest('/auth/architectures/replace', {
      method: 'POST',
      body: { deleteArchitectureId, newArchitectureId, confirmText }
    }),
  deleteBusinessArchitecture: (architectureId, confirmText = 'DELETE') =>
    apiRequest(`/auth/architectures/${encodeURIComponent(architectureId)}`, {
      method: 'DELETE',
      body: { confirmText }
    }),
  patchWorkspace: (archId, payload) =>
    apiRequest(withScope(`/workspaces/${archId}`), { method: 'PATCH', body: payload }),
  getPaginatedCatalog: (archId, { page = 1, limit = 50, q = '', category = '', branchId = '', stockStatus = 'all' } = {}) => {
    const params = new URLSearchParams()
    params.set('page', String(page))
    params.set('limit', String(limit))
    if (q) params.set('q', q)
    if (category && category !== 'all') params.set('category', category)
    if (branchId && branchId !== 'all') params.set('branchId', branchId)
    if (stockStatus && stockStatus !== 'all') params.set('stockStatus', stockStatus)
    return apiRequest(withScope(`/workspaces/${archId}/catalog?${params.toString()}`))
  },
  addModuleRecord: (archId, moduleName, payload, idempotencyKey = null) =>
    apiRequest(withScope(`/workspaces/${archId}/records/${moduleName}`), {
      method: 'POST',
      body: payload,
      idempotencyKey
    }),
  updateModuleRecord: (archId, moduleName, recordId, payload, idempotencyKey = null) =>
    apiRequest(withScope(`/workspaces/${archId}/records/${moduleName}/${recordId}`), {
      method: 'PATCH',
      body: payload,
      idempotencyKey
    }),
  deleteModuleRecord: (archId, moduleName, recordId, idempotencyKey = null) =>
    apiRequest(withScope(`/workspaces/${archId}/records/${moduleName}/${recordId}`), {
      method: 'DELETE',
      idempotencyKey
    }),
  createTransaction: (payload, idempotencyKey = null) =>
    apiRequest(withScope('/transactions'), { method: 'POST', body: payload, idempotencyKey }),
  editTransaction: (txId, payload) =>
    apiRequest(withScope(`/transactions/${txId}`), { method: 'PATCH', body: payload }),
  deleteTransaction: (txId, idempotencyKey = null) =>
    apiRequest(withScope(`/transactions/${txId}`), { method: 'DELETE', idempotencyKey }),
  saveAnalysis: (payload) =>
    apiRequest('/tools/analyses', { method: 'POST', body: payload }),
  getIntegrationsStatus: () => apiRequest(withScope('/integrations/status')),
  testGmailConnection: (payload) =>
    apiRequest(withScope('/integrations/gmail/test'), { method: 'POST', body: payload }),
  sendReportEmail: (payload) =>
    apiRequest(withScope('/integrations/gmail/send-report'), { method: 'POST', body: payload }),
  getGoogleDriveAuthUrl: (redirectUri = '') => {
    const uri =
      redirectUri ||
      (typeof window !== 'undefined' ? `${window.location.origin}/dashboard` : '')
    const qs = uri ? `?redirectUri=${encodeURIComponent(uri)}` : ''
    return apiRequest(withScope(`/integrations/google-drive/auth-url${qs}`))
  },
  exchangeGoogleDriveCode: (payload) => {
    const uri =
      payload?.redirectUri ||
      (typeof window !== 'undefined' ? `${window.location.origin}/dashboard` : '')
    return apiRequest(withScope('/integrations/google-drive/oauth-callback'), {
      method: 'POST',
      body: { ...payload, redirectUri: uri }
    })
  },
  exportReportToGoogleDrive: (payload) =>
    apiRequest(withScope('/integrations/google-drive/export-report'), { method: 'POST', body: payload }),
  disconnectGoogleDrive: () =>
    apiRequest(withScope('/integrations/google-drive/disconnect'), { method: 'POST' }),
  disconnectGmail: () =>
    apiRequest(withScope('/integrations/gmail/disconnect'), { method: 'POST' }),
  getTeamMembers: () => apiRequest(withScope('/auth/team')),
  inviteTeamMember: (payload = {}) =>
    apiRequest(withScope('/auth/team/invite'), {
      method: 'POST',
      body: {
        ...payload,
        appOrigin: typeof window !== 'undefined' ? window.location.origin : 'https://exbos.pages.dev'
      }
    }),
  removeTeamMember: (email) =>
    apiRequest(withScope(`/auth/team/${encodeURIComponent(email)}`), { method: 'DELETE' }),
  requestSubscriptionUpgrade: (payload = {}) =>
    apiRequest(withScope('/auth/subscription/request-upgrade'), {
      method: 'POST',
      body: payload
    }),
  getMySubscriptionRequests: () =>
    apiRequest(withScope('/auth/subscription/requests')),
  getPublicDocument: (docId) =>
    apiRequest(`/workspaces/public-document/${encodeURIComponent(docId)}`),
  whatsappStatus: () => apiRequest(withScope('/whatsapp/status')),
  whatsappConnect: (payload = {}) =>
    apiRequest(withScope('/whatsapp/connect'), { method: 'POST', body: payload }),
  whatsappSimulate: (payload = {}) =>
    apiRequest(withScope('/whatsapp/simulate'), { method: 'POST', body: payload }),
  whatsappGetUnpaid: (archId) =>
    apiRequest(withScope(`/whatsapp/unpaid?archId=${encodeURIComponent(archId || 'buy-and-sell')}`)),
  whatsappSendReminders: (payload = {}) =>
    apiRequest(withScope('/whatsapp/reminders/send'), { method: 'POST', body: payload }),
  whatsappVerifyPayment: (payload = {}) =>
    apiRequest(withScope('/whatsapp/reminders/verify'), { method: 'POST', body: payload }),
  whatsappGetConfig: () => apiRequest(withScope('/whatsapp/config')),
  whatsappUpdateConfig: (payload = {}) =>
    apiRequest(withScope('/whatsapp/config'), { method: 'PATCH', body: payload }),
  whatsappAddRecipient: (payload = {}) =>
    apiRequest(withScope('/whatsapp/recipients'), { method: 'POST', body: payload }),
  whatsappRemoveRecipient: (phone) =>
    apiRequest(withScope(`/whatsapp/recipients/${encodeURIComponent(phone)}`), { method: 'DELETE' }),
  whatsappTestSend: (payload = {}) =>
    apiRequest(withScope('/whatsapp/test-send'), { method: 'POST', body: payload }),
  whatsappSendDailySummary: (payload = {}) =>
    apiRequest(withScope('/whatsapp/daily-summary'), { method: 'POST', body: payload }),
  getBranches: () => apiRequest(withScope('/branches')),
  createBranch: (payload = {}) =>
    apiRequest(withScope('/branches'), { method: 'POST', body: payload }),
  updateBranch: (branchId, payload = {}) =>
    apiRequest(withScope(`/branches/${branchId}`), { method: 'PATCH', body: payload }),
  deleteBranch: (branchId) =>
    apiRequest(withScope(`/branches/${branchId}`), { method: 'DELETE' }),
  assignBranchManager: (branchId, payload = {}) =>
    apiRequest(withScope(`/branches/${branchId}/assign-manager`), { method: 'POST', body: payload }),
  updateBranchManager: (branchId, payload = {}) =>
    apiRequest(withScope(`/branches/${encodeURIComponent(branchId)}/manager`), {
      method: 'PUT',
      body: payload
    }),
  setBranchManagerStatus: (branchId, status, reason = '') =>
    apiRequest(withScope(`/branches/${encodeURIComponent(branchId)}/manager/status`), {
      method: 'PUT',
      body: { status, reason }
    }),
  deleteBranchManager: (branchId) =>
    apiRequest(withScope(`/branches/${encodeURIComponent(branchId)}/manager`), {
      method: 'DELETE'
    }),
  createBranchManagerInvite: (branchId, payload = {}) =>
    apiRequest(withScope(`/branches/${encodeURIComponent(branchId)}/manager-invite`), {
      method: 'POST',
      body: payload
    }),
  getBranchManagerInvite: (token) =>
    apiRequest(`/branches/invite/${encodeURIComponent(token)}`),
  completeBranchManagerInvite: (token, payload = {}) =>
    apiRequest(`/branches/invite/${encodeURIComponent(token)}/complete`, {
      method: 'POST',
      body: payload
    }),
  getBranchNotifications: () => apiRequest(withScope('/branches/notifications')),
  markBranchNotificationRead: (notifId) =>
    apiRequest(withScope(`/branches/notifications/${encodeURIComponent(notifId)}/read`), {
      method: 'PATCH'
    }),
  verifyOwnerBranchSwitch: (payload = {}) =>
    apiRequest(withScope('/branches/verify-owner-switch'), { method: 'POST', body: payload }),
  transferBranchStock: (branchId, payload = {}) =>
    apiRequest(withScope(`/branches/${encodeURIComponent(branchId)}/transfer-stock`), {
      method: 'POST',
      body: payload
    }),
  getBranchTransfers: (branchId) =>
    apiRequest(withScope(`/branches/${encodeURIComponent(branchId)}/transfers`)),
  getBranchAnalytics: (archId) =>
    apiRequest(withScope(`/branches/analytics?archId=${encodeURIComponent(archId || 'buy-and-sell')}`)),
  getBranchIntelligence: ({ archId = 'buy-and-sell', period = 'all', dayOfWeek = 'all' } = {}) =>
    apiRequest(
      withScope(
        `/branches/intelligence?archId=${encodeURIComponent(archId)}&period=${encodeURIComponent(period)}&dayOfWeek=${encodeURIComponent(dayOfWeek)}`
      )
    ),
  superAdminGetAnalytics: () => apiRequest('/super-admin/analytics'),
  superAdminGetUsers: (params = {}) => {
    const qs = new URLSearchParams()
    if (params.search) qs.set('search', params.search)
    if (params.plan && params.plan !== 'all') qs.set('plan', params.plan)
    if (params.status && params.status !== 'all') qs.set('status', params.status)
    if (params.role && params.role !== 'all') qs.set('role', params.role)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return apiRequest(`/super-admin/users${suffix}`)
  },
  superAdminUpdateUserAccess: (email, payload = {}) =>
    apiRequest(`/super-admin/users/${encodeURIComponent(email)}/access`, {
      method: 'PATCH',
      body: payload
    }),
  superAdminUpdateUserSubscription: (email, payload = {}) =>
    apiRequest(`/super-admin/users/${encodeURIComponent(email)}/subscription`, {
      method: 'PATCH',
      body: payload
    }),
  superAdminGetAuditLogs: (limit = 100) =>
    apiRequest(`/super-admin/audit-logs?limit=${limit}`),
  superAdminUpdatePricingPlan: (planId, payload = {}) =>
    apiRequest(`/super-admin/pricing-plans/${encodeURIComponent(planId)}`, {
      method: 'PUT',
      body: payload
    }),
  superAdminUpdatePlatinumProgram: (payload = {}) =>
    apiRequest('/super-admin/platinum-program', {
      method: 'PUT',
      body: payload
    }),
  superAdminPublishBroadcast: (payload = {}) =>
    apiRequest('/super-admin/broadcast', {
      method: 'POST',
      body: payload
    }),
  superAdminGetSystemHealth: () => apiRequest('/super-admin/system-health'),
  superAdminRunDiagnostics: () =>
    apiRequest('/super-admin/system-health/run-diagnostics', { method: 'POST' }),
  superAdminResolveErrorReport: (reportId, status = 'resolved') =>
    apiRequest(`/super-admin/error-reports/${encodeURIComponent(reportId)}`, {
      method: 'PATCH',
      body: { status }
    }),
  superAdminClearResolvedErrors: () =>
    apiRequest('/super-admin/error-reports/clear-resolved', { method: 'DELETE' }),
  superAdminGetUpgradeRequests: (status = 'all') =>
    apiRequest(`/super-admin/upgrade-requests?status=${encodeURIComponent(status)}`),
  superAdminReviewUpgradeRequest: (reqId, payload = {}) =>
    apiRequest(`/super-admin/upgrade-requests/${encodeURIComponent(reqId)}/review`, {
      method: 'POST',
      body: payload
    }),
  superAdminRevokePayment: (email, payload = {}) =>
    apiRequest(`/super-admin/users/${encodeURIComponent(email)}/revoke-payment`, {
      method: 'POST',
      body: payload
    }),
  superAdminDeleteUser: (email, payload = {}) =>
    apiRequest(`/super-admin/users/${encodeURIComponent(email)}`, {
      method: 'DELETE',
      body: payload
    }),
  superAdminGetPricingPlans: () => apiRequest('/super-admin/pricing-plans'),
  superAdminGetPlanLimits: () => apiRequest('/super-admin/plan-limits'),
  superAdminUpdatePlanLimits: (planKey, payload = {}) =>
    apiRequest(`/super-admin/plan-limits/${encodeURIComponent(planKey)}`, {
      method: 'PUT',
      body: payload
    }),
  superAdminResetPlanLimits: () =>
    apiRequest('/super-admin/plan-limits/reset', { method: 'POST' }),
  validateReferralCode: (code, email = '') => {
    const qs = new URLSearchParams({ code: String(code || '').trim() })
    if (email) qs.set('email', String(email).trim().toLowerCase())
    return apiRequest(`/auth/referral/validate?${qs.toString()}`)
  },
  getMyReferralSummary: () => apiRequest('/auth/referral/summary'),
  superAdminGetReferralLeaderboard: () => apiRequest('/super-admin/referrals/leaderboard'),
  superAdminMarkReferralRewardDelivered: (email) =>
    apiRequest(`/super-admin/referrals/${encodeURIComponent(email)}/mark-reward-delivered`, {
      method: 'POST'
    }),
  listTrashItems: (action = '') =>
    apiRequest(action ? `/trash?action=${encodeURIComponent(action)}` : '/trash'),
  restoreTrashItem: (trashId) =>
    apiRequest(`/trash/${encodeURIComponent(trashId)}/restore`, { method: 'POST' }),
  deleteTrashItemForever: (trashId) =>
    apiRequest(`/trash/${encodeURIComponent(trashId)}`, { method: 'DELETE' }),
  emptyTrash: () => apiRequest('/trash/empty', { method: 'DELETE' }),
  getTaxProfile: (branchId = 'main') =>
    apiRequest(withScope(`/tax/profile${branchId ? `?branchId=${encodeURIComponent(branchId)}` : ''}`)),
  updateTaxProfile: (payload = {}) =>
    apiRequest(withScope('/tax/profile'), { method: 'PUT', body: payload }),
  getTaxSummary: (params = {}) => {
    const qs = new URLSearchParams()
    if (params.startDate) qs.set('startDate', params.startDate)
    if (params.endDate) qs.set('endDate', params.endDate)
    if (params.branchId && params.branchId !== 'all') qs.set('branchId', params.branchId)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    return apiRequest(withScope(`/tax/summary${suffix}`))
  },
  downloadTaxExport: async (exportType, params = {}) => {
    const qs = new URLSearchParams()
    if (params.startDate) qs.set('startDate', params.startDate)
    if (params.endDate) qs.set('endDate', params.endDate)
    if (params.branchId && params.branchId !== 'all') qs.set('branchId', params.branchId)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    const path = withScope(`/tax/export/${encodeURIComponent(exportType)}${suffix}`)
    const authHeaders = getAuthHeaders()
    const headers = authHeaders.Authorization ? { Authorization: authHeaders.Authorization } : {}
    const res = await fetch(`${resolveApiBase()}${path}`, {
      method: 'GET',
      headers
    })
    if (!res.ok) {
      let data = {}
      try {
        data = await res.json()
      } catch {
        data = {}
      }
      const err = new Error(data?.error || `Export failed (${res.status})`)
      err.status = res.status
      err.details = data?.details
      if (res.status === 402 && typeof window !== 'undefined') {
        const denial = Array.isArray(data?.details) && data.details[0] ? data.details[0] : data
        window.dispatchEvent(
          new CustomEvent('exbos:plan-limit', {
            detail: {
              feature: denial?.feature || 'allowRraTaxPack',
              currentPlan: denial?.currentPlan || 'Free',
              requiredPlan: denial?.requiredPlan || 'Bronze',
              message: err.message
            }
          })
        )
      }
      throw err
    }
    const blob = await res.blob()
    const url = window.URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `rra-${exportType}-${params.startDate || 'period'}.csv`
    document.body.appendChild(a)
    a.click()
    a.remove()
    window.URL.revokeObjectURL(url)
    return { ok: true }
  },
  sendTaxPackToAccountant: (payload = {}) =>
    apiRequest(withScope('/tax/send-to-accountant'), { method: 'POST', body: payload }),

  // Staff Training & Academy (Free-to-Paid Engine)
  getTrainingCatalog: () => apiRequest('/training/catalog'),
  getTrainingCourses: (archId = '') =>
    apiRequest(`/training/courses${archId ? `?archId=${encodeURIComponent(archId)}` : ''}`),
  updateTrainingProgress: (payload = {}) =>
    apiRequest('/training/progress', { method: 'POST', body: payload }),
  getMyTrainingBookings: () => apiRequest('/training/bookings'),
  createTrainingBooking: (payload = {}) =>
    apiRequest('/training/bookings', { method: 'POST', body: payload }),
  superAdminGetTrainingOverview: () => apiRequest('/training/admin/overview'),
  superAdminUpdateTrainingConfig: (payload = {}) =>
    apiRequest('/training/admin/config', { method: 'PUT', body: payload }),
  superAdminUpdateTrainingBooking: (bookingId, payload = {}) =>
    apiRequest(`/training/admin/bookings/${encodeURIComponent(bookingId)}`, {
      method: 'PUT',
      body: payload
    }),
  superAdminUpsertTrainingCourse: (payload = {}) =>
    apiRequest('/training/admin/courses', { method: 'POST', body: payload }),
  superAdminDeleteTrainingCourse: (courseId) =>
    apiRequest(`/training/admin/courses/${encodeURIComponent(courseId)}`, {
      method: 'DELETE'
    }),

  // Bulk CSV Product Import, Cashier Shifts (Z-Report) & Daily WhatsApp Digest
  bulkImportProducts: (archId, payload = {}) =>
    apiRequest(withScope(`/workspaces/${encodeURIComponent(archId || 'buy-and-sell')}/records/Inventory/bulk`), {
      method: 'POST',
      body: payload,
      timeoutMs: 60000
    }),
  getShifts: (branchId = '') =>
    apiRequest(`/shifts${branchId ? `?branchId=${encodeURIComponent(branchId)}` : ''}`),
  openShift: (payload = {}, idempotencyKey = null) =>
    apiRequest('/shifts/open', { method: 'POST', body: payload, idempotencyKey }),
  closeShift: (shiftId, payload = {}, idempotencyKey = null) =>
    apiRequest(`/shifts/${encodeURIComponent(shiftId)}/close`, { method: 'POST', body: payload, idempotencyKey }),
  getDigestSettings: () => apiRequest('/shifts/digest/settings'),
  updateDigestSettings: (payload = {}) =>
    apiRequest('/shifts/digest/settings', { method: 'PUT', body: payload }),
  sendDigestNow: (payload = {}) =>
    apiRequest('/shifts/digest/send-now', { method: 'POST', body: payload }),

  // Monthly Employee Payroll, Rent & Fixed Bills + Live Break-Even Engine
  getCommitments: ({ archId = 'buy-and-sell', branchId = 'main', month = '' } = {}) => {
    const qs = new URLSearchParams()
    if (archId) qs.set('archId', archId)
    if (branchId) qs.set('branchId', branchId)
    if (month) qs.set('month', month)
    return apiRequest(`/commitments?${qs.toString()}`)
  },
  createCommitment: (payload = {}, idempotencyKey = null) =>
    apiRequest('/commitments', { method: 'POST', body: payload, idempotencyKey }),
  updateCommitment: (id, payload = {}, idempotencyKey = null) =>
    apiRequest(`/commitments/${encodeURIComponent(id)}`, { method: 'PUT', body: payload, idempotencyKey }),
  deleteCommitment: (id, idempotencyKey = null) =>
    apiRequest(`/commitments/${encodeURIComponent(id)}`, { method: 'DELETE', idempotencyKey }),
  payCommitment: (id, payload = {}, idempotencyKey = null) =>
    apiRequest(`/commitments/${encodeURIComponent(id)}/pay`, { method: 'POST', body: payload, idempotencyKey })
}

export const apiClient = exbosApi
export default exbosApi

