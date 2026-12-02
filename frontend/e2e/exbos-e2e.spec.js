import { test, expect } from '@playwright/test'

test.describe('ExBOS Live Browser E2E & PWA Verification', () => {
  test('E2E-01: Landing page loads cleanly with zero uncaught page errors', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    await page.goto('/')
    await expect(page).toHaveTitle(/ExBOS|Excellence/i)
    await expect(page.locator('body')).toBeVisible()
    expect(pageErrors).toEqual([])
  })

  test('E2E-02: Login and Register pages render interactive auth forms', async ({ page }) => {
    await page.goto('/login')
    await expect(page.locator('input[type="email"]')).toBeVisible()
    await expect(page.locator('input[type="password"]')).toBeVisible()

    await page.goto('/register')
    await expect(page.locator('input[type="email"]')).toBeVisible()
    await expect(page.locator('input[type="tel"]')).toBeVisible()
  })

  test('E2E-03: Unauthenticated visit to /dashboard redirects cleanly to /login', async ({ page }) => {
    await page.goto('/dashboard')
    await page.waitForURL(/\/login/i, { timeout: 10000 })
    await expect(page.locator('input[type="email"]')).toBeVisible()
  })

  test('E2E-04: PWA manifest, 192x192 & 512x512 icons, and Service Worker are served cleanly', async ({ request, page }) => {
    const manifestRes = await request.get('/manifest.webmanifest')
    expect(manifestRes.status()).toBe(200)
    const manifest = await manifestRes.json()
    expect(manifest.display).toBe('standalone')
    expect(manifest.start_url).toBe('/dashboard')
    expect(manifest.icons.some((i) => i.sizes === '192x192' && i.purpose === 'any')).toBe(true)
    expect(manifest.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true)

    const icon192 = await request.get('/logo/icon-192.png')
    expect(icon192.status()).toBe(200)
    const icon512 = await request.get('/logo/icon-512.png')
    expect(icon512.status()).toBe(200)

    const swRes = await request.get('/sw.js')
    expect(swRes.status()).toBe(200)
    const swText = await swRes.text()
    expect(swText).toContain("url.pathname.startsWith('/api')")

    // Verify serviceWorker API is available in live browser context
    await page.goto('/')
    const hasSwApi = await page.evaluate(() => 'serviceWorker' in navigator)
    expect(hasSwApi).toBe(true)
  })

  test('E2E-05: Mobile viewport (390x844) renders without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/login', { waitUntil: 'networkidle' })
    await expect(page.locator('input[type="email"]')).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(4)
  })

  test('E2E-06: Kinyarwanda language mode (rw) translates live DOM cleanly with zero errors', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    await page.addInitScript(() => {
      window.localStorage.setItem('exbos_lang', 'rw')
    })
    await page.goto('/', { waitUntil: 'networkidle' })
    const homeText = await page.locator('body').innerText()
    expect(homeText).toMatch(/Ahabanza|Imikorere|Ibiciro|Injira/i)

    await page.goto('/login', { waitUntil: 'networkidle' })
    const loginText = await page.locator('body').innerText()
    expect(loginText).toMatch(/Injira|Imeyili|Ijambo ry'ibanga/i)
    expect(pageErrors).toEqual([])
  })
})
