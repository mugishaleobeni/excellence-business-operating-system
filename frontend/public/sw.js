const CACHE_NAME = 'exbos-pwa-v8'
const APP_SHELL = ['/', '/index.html', '/manifest.webmanifest', '/logo/exboslogo.png', '/logo/icon-192.png', '/logo/icon-512.png']
const PRECACHE_CHUNKS = []

async function precacheBundles(cache) {
  if (!Array.isArray(PRECACHE_CHUNKS) || PRECACHE_CHUNKS.length === 0) return
  const CONCURRENCY = 6
  for (let i = 0; i < PRECACHE_CHUNKS.length; i += CONCURRENCY) {
    const batch = PRECACHE_CHUNKS.slice(i, i + CONCURRENCY)
    await Promise.allSettled(
      batch.map(async (assetUrl) => {
        try {
          const existing = await cache.match(assetUrl)
          if (existing) return
          const resp = await fetch(assetUrl, { cache: 'reload' })
          const ct = (resp.headers.get('content-type') || '').toLowerCase()
          if (resp && resp.status === 200 && !ct.includes('text/html')) {
            await cache.put(assetUrl, resp)
          }
        } catch {
          /* ignore individual chunk failure on flaky networks */
        }
      })
    )
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        await cache.addAll(APP_SHELL).catch(() => {})
        await precacheBundles(cache)
      })
      .catch(() => {})
  )
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k))
      )
    )
  )
  self.clients.claim()
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)

  // Never cache backend API calls or cross-origin requests — always hit live network
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api')) {
    return
  }

  // Content-hashed static assets (/assets/*): Cache-First for instant offline loads,
  // but NEVER cache HTML fallback responses (text/html) as JS/CSS chunks!
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached
        return fetch(request).then((resp) => {
          const ct = (resp.headers.get('content-type') || '').toLowerCase()
          const isValidAsset =
            resp &&
            resp.status === 200 &&
            !ct.includes('text/html')
          if (isValidAsset) {
            const copy = resp.clone()
            caches.open(CACHE_NAME).then((c) => c.put(request, copy)).catch(() => {})
          }
          return resp
        })
      })
    )
    return
  }

  // Navigation / HTML: Network-First with offline fallback to cached app shell
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((resp) => {
          if (resp && resp.status === 200) {
            const copy = resp.clone()
            caches.open(CACHE_NAME).then((c) => c.put('/index.html', copy)).catch(() => {})
          }
          return resp
        })
        .catch(() => caches.match('/index.html'))
    )
  }
})

