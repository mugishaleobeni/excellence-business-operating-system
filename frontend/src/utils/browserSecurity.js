/**
 * ExBOS Production Browser Security Hardening
 *
 * - Redacts JWTs, Bearer tokens, and secrets from console output.
 * - Silences verbose console.log / debug / info / trace in production builds.
 * - Displays a standard self-XSS warning in DevTools Console (like Stripe / GitHub).
 */

const SECRET_PATTERNS = [
  /Bearer\s+[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+/gi,
  /eyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]{10,}/g,
  /(access_token|refresh_token|password|authorization)["'\s:=]+[^\s,"'}]+/gi
]

export function sanitizeArg(arg) {
  if (typeof arg === 'string') {
    let clean = arg
    for (const pat of SECRET_PATTERNS) {
      clean = clean.replace(pat, '[REDACTED]')
    }
    return clean
  }
  if (arg instanceof Error) {
    const cleanMsg = sanitizeArg(arg.message || '')
    if (cleanMsg !== arg.message) {
      const cloned = new Error(cleanMsg)
      cloned.name = arg.name
      return cloned
    }
  }
  return arg
}

export function initBrowserSecurity() {
  if (typeof window === 'undefined' || !import.meta.env?.PROD) return
  if (window.__EXBOS_SEC_INIT__) return
  window.__EXBOS_SEC_INIT__ = true

  try {
    const origWarn = console.warn.bind(console)
    const origError = console.error.bind(console)
    const origLog = console.log.bind(console)

    // Standard self-XSS warning before silencing verbose logs
    origLog(
      '%cSTOP!',
      'color:#ef4444;font-size:32px;font-weight:900;font-family:sans-serif;'
    )
    origLog(
      '%cThis browser console is restricted for ExBOS security. Never paste unknown code or share session details here.',
      'color:#9EDCFF;font-size:13px;font-family:sans-serif;'
    )

    const noop = () => {}
    console.log = noop
    console.debug = noop
    console.info = noop
    console.trace = noop
    console.table = noop

    console.warn = (...args) => origWarn(...args.map(sanitizeArg))
    console.error = (...args) => origError(...args.map(sanitizeArg))
  } catch {
    /* ignore locked console environments */
  }
}

