/**
 * ExBOS Browser Security — Private In-Memory Token Vault
 *
 * Security guarantees:
 * 1. JWT access & refresh tokens are NEVER written to localStorage or sessionStorage.
 *    DevTools -> Application -> Local Storage / Session Storage contains ZERO JWT tokens.
 * 2. Primary authentication uses HttpOnly Secure cookies (`exbos_sid` / `exbos_rid`)
 *    sent automatically via `credentials: 'include'`, keeping the raw Authorization
 *    header hidden from Network request headers whenever cookies are accepted.
 * 3. In-memory closure fallback only activates transparently if a browser blocks
 *    cross-site cookies (e.g. Safari ITP / strict incognito).
 * 4. Automatically purges any legacy plaintext `exbos_access_token` / `exbos_refresh_token`
 *    entries left in localStorage by earlier versions.
 */

let _accessToken = null
let _refreshToken = null
let _preferCookieAuth = true

const SESSION_FLAG_KEY = 'exbos_auth_active'

// Purge any legacy plaintext tokens from localStorage immediately on module load
try {
  if (typeof window !== 'undefined' && window.localStorage) {
    window.localStorage.removeItem('exbos_access_token')
    window.localStorage.removeItem('exbos_refresh_token')
  }
} catch {
  /* ignore storage restrictions */
}

export function setAuthTokens(accessToken = null, refreshToken = null) {
  if (accessToken) _accessToken = String(accessToken)
  if (refreshToken) _refreshToken = String(refreshToken)
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.removeItem('exbos_access_token')
      window.localStorage?.removeItem('exbos_refresh_token')
      if (accessToken || refreshToken) {
        window.sessionStorage?.setItem(SESSION_FLAG_KEY, '1')
      }
    }
  } catch {
    /* ignore */
  }
}

export function getAccessToken() {
  return _accessToken
}

export function getRefreshToken() {
  return _refreshToken
}

export function shouldSendBearerHeader() {
  return !_preferCookieAuth && Boolean(_accessToken)
}

export function enableBearerFallback() {
  _preferCookieAuth = false
}

export function isCookieAuthPreferred() {
  return _preferCookieAuth
}

export function markSessionActive() {
  try {
    if (typeof window !== 'undefined') {
      window.sessionStorage?.setItem(SESSION_FLAG_KEY, '1')
    }
  } catch {
    /* ignore */
  }
}

export function hasActiveSession() {
  if (_accessToken) return true
  try {
    if (typeof window !== 'undefined') {
      return window.sessionStorage?.getItem(SESSION_FLAG_KEY) === '1'
    }
  } catch {
    /* ignore */
  }
  return false
}

export function clearAuthTokens() {
  _accessToken = null
  _refreshToken = null
  _preferCookieAuth = true
  try {
    if (typeof window !== 'undefined') {
      window.localStorage?.removeItem('exbos_access_token')
      window.localStorage?.removeItem('exbos_refresh_token')
      window.sessionStorage?.removeItem(SESSION_FLAG_KEY)
    }
  } catch {
    /* ignore */
  }
}

