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
    await page.goto('/', { waitUntil: 'networkidle' })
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

  async function installMockExbosApi(page) {
    const syncedSales = []
    const syncedTxs = []
    const ownerEmail = 'e2e.owner@kigali.rw'

    // Create a valid-format unsigned JWT with far-future exp so client-side isTokenValid() passes
    const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
    const fakeJwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ownerEmail, exp: Math.floor(Date.now() / 1000) + 86400 })}.e2esig`

    const mockUser = {
      id: 'USR-E2E-1',
      email: ownerEmail,
      name: 'E2E Merchant',
      fullName: 'E2E Merchant',
      businessName: 'Kigali E2E Shop',
      architectureId: 'buy-and-sell',
      role: 'Owner',
      plan: 'Gold',
      planTier: 'Gold',
      accountStatus: 'Active',
      emailVerified: true,
      currency: 'RWF'
    }

    const baseWorkspace = {
      architectureId: 'buy-and-sell',
      businessName: 'Kigali E2E Shop',
      spendableRWF: 150000,
      monthlyRevenueRWF: 350000,
      netProfitRWF: 95000,
      metrics: { openingCashRWF: 50000, openingMomoRWF: 0, openingBankRWF: 0 },
      records: {
        Products: [
          {
            id: 'PRD-E2E-1',
            title: 'Sugar 50kg E2E',
            branchId: 'main',
            quantity: 20,
            currentStock: 20,
            purchasePriceRWF: 50000,
            sellingPriceRWF: 65000,
            status: 'Active'
          }
        ],
        Inventory: [
          {
            id: 'PRD-E2E-1',
            title: 'Sugar 50kg E2E',
            branchId: 'main',
            quantity: 20,
            currentStock: 20,
            purchasePriceRWF: 50000,
            sellingPriceRWF: 65000,
            status: 'Active'
          }
        ],
        Sales: [],
        Purchases: [],
        Expenses: [],
        Customers: [],
        Suppliers: [],
        Categories: [{ id: 'cat-1', name: 'Groceries', status: 'Active' }]
      }
    }

    await page.route('**/api/**', async (route) => {
      const req = route.request()
      const url = new URL(req.url())
      const method = req.method()
      const p = url.pathname

      const json = (body, status = 200) =>
        route.fulfill({
          status,
          contentType: 'application/json',
          headers: {
            'Access-Control-Allow-Origin': 'http://127.0.0.1:4173',
            'Access-Control-Allow-Credentials': 'true'
          },
          body: JSON.stringify(body)
        })

      if (method === 'OPTIONS') {
        return route.fulfill({
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': 'http://127.0.0.1:4173',
            'Access-Control-Allow-Credentials': 'true',
            'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Idempotency-Key'
          }
        })
      }

      if (p.endsWith('/api/v1/health')) {
        return json({ success: true, data: { status: 'ok', database: 'connected' } })
      }
      if (p.endsWith('/api/v1/auth/login') && method === 'POST') {
        return json({
          success: true,
          data: { access_token: fakeJwt, refresh_token: fakeJwt, user: mockUser }
        })
      }
      if (p.endsWith('/api/v1/auth/me')) {
        return json({ success: true, data: { user: mockUser } })
      }
      if (p.endsWith('/api/storage') && method === 'GET') {
        const wsCopy = JSON.parse(JSON.stringify(baseWorkspace))
        wsCopy.records.Sales = syncedSales.map((s) => s.body)
        return json({
          workspaces: { 'buy-and-sell': wsCopy },
          transactions: syncedTxs.map((t) => t.body),
          user: mockUser,
          businesses: [],
          savedAt: Date.now()
        })
      }
      if (p.includes('/api/v1/workspaces/buy-and-sell/records/Sales') && method === 'POST') {
        const body = req.postDataJSON() || {}
        const idemKey = req.headers()['x-idempotency-key'] || ''
        if (!syncedSales.some((s) => s.body.id === body.id)) {
          syncedSales.push({ body, idemKey })
        }
        return json({ success: true, data: { record: body } }, 201)
      }
      if (p.endsWith('/api/v1/transactions') && method === 'POST') {
        const body = req.postDataJSON() || {}
        const idemKey = req.headers()['x-idempotency-key'] || ''
        if (!syncedTxs.some((t) => t.body.id === body.id)) {
          syncedTxs.push({ body, idemKey })
        }
        return json({ success: true, data: { transaction: body } }, 201)
      }
      if (p.includes('/api/v1/workspaces/buy-and-sell/financial-intelligence')) {
        return json({
          success: true,
          data: {
            totalSalesRevenueRWF: 350000,
            actualPaymentsReceivedRWF: 350000,
            grossProfitRWF: 120000,
            netProfitRWF: 95000,
            operatingExpensesRWF: 25000,
            reconciledLiquidCashRWF: 150000,
            inventoryValueAtCostRWF: 1000000
          }
        })
      }
      if (p.endsWith('/api/v1/branches') && method === 'GET') {
        return json({
          success: true,
          data: {
            branches: [{ id: 'main', name: 'Kigali E2E Shop HQ', isMain: true, status: 'Active' }]
          }
        })
      }
      if (p.includes('/api/v1/branches/notifications')) {
        return json({ success: true, data: { notifications: [] } })
      }
      if (p.includes('/api/v1/super-admin/plan-limits')) {
        return json({ success: true, data: { limits: {} } })
      }
      if (p.includes('/api/v1/super-admin/pricing-plans')) {
        return json({ success: true, data: [] })
      }
      if (p.includes('/api/v1/super-admin/broadcast')) {
        return json({ success: true, data: null })
      }
      if (p.includes('/api/v1/shifts')) {
        return json({ success: true, data: { activeShift: null, shifts: [] } })
      }
      if (p.includes('/api/v1/commitments')) {
        return json({ success: true, data: { employees: [], fixedBills: [], commitments: [], breakEven: null } })
      }
      if (p.includes('/api/v1/trash')) {
        return json({ success: true, data: { items: [] } })
      }
      if (p.includes('/api/v1/training')) {
        return json({ success: true, data: { packages: [], courses: [], bookings: [] } })
      }
      return json({ success: true, data: {} })
    })

    return { ownerEmail, syncedSales, syncedTxs }
  }

  test('E2E-07: Authenticated Buy & Sell login hydrates Dashboard & Inventory cleanly', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))
    const { ownerEmail } = await installMockExbosApi(page)

    await page.goto('/login', { waitUntil: 'networkidle' })
    await page.fill('input[type="email"]', ownerEmail)
    await page.fill('input[type="password"]', 'StrongE2EPass!2026')
    await page.click('button[type="submit"]')

    await page.waitForURL(/\/dashboard/i, { timeout: 15000 })
    await expect(page.locator('body')).toContainText(/Kigali E2E Shop/i, { timeout: 10000 })

    // Navigate directly to Buy & Sell Products module and confirm seeded product renders
    await page.goto('/dashboard?arch=buy-and-sell&module=Products', { waitUntil: 'networkidle' })
    await expect(page.locator('body')).toContainText(/Sugar 50kg E2E/i, { timeout: 10000 })
    expect(pageErrors).toEqual([])
  })

  test('E2E-08: Real-browser Offline Mode survives reload, supports offline login, and auto-syncs queued Buy & Sell sale on reconnect', async ({ page, context }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))
    const { ownerEmail, syncedSales } = await installMockExbosApi(page)

    // 1. Online login populates salted SHA-256 offline verifier + local/IndexedDB cache + SW registration
    await page.goto('/login', { waitUntil: 'networkidle' })
    await page.fill('input[type="email"]', ownerEmail)
    await page.fill('input[type="password"]', 'StrongE2EPass!2026')
    await page.click('button[type="submit"]')
    await page.waitForURL(/\/dashboard/i, { timeout: 15000 })
    await expect(page.locator('body')).toContainText(/Kigali E2E Shop/i, { timeout: 10000 })

    // Give offline cache & verifier a beat to persist
    await page.waitForTimeout(500)
    const hasOfflineVerifier = await page.evaluate(() =>
      Boolean(localStorage.getItem('exbos_offline_auth_verifiers_v1'))
    )
    expect(hasOfflineVerifier).toBe(true)

    // 2. Toggle real Chromium network offline -> enqueue an offline Buy & Sell sale -> verify queue persists
    await context.setOffline(true)
    await page.evaluate((scope) => {
      window.dispatchEvent(new Event('offline'))
      const qKey = `exbos_offline_queue_${scope}`
      const queued = [
        {
          queueId: 'q_e2e_offline_sale_1',
          scopeKey: scope,
          queuedAt: Date.now(),
          type: 'add',
          archId: 'buy-and-sell',
          moduleName: 'Sales',
          entry: {
            id: 'SALE-E2E-OFF-1',
            productId: 'PRD-E2E-1',
            title: 'Sugar 50kg E2E',
            quantity: 2,
            unitPriceRWF: 65000,
            amountRWF: 130000,
            paidAmountRWF: 130000,
            paymentMethod: 'Cash',
            status: 'Paid in Full'
          }
        }
      ]
      localStorage.setItem(qKey, JSON.stringify(queued))
    }, ownerEmail)

    // Verify browser truly reports navigator.onLine === false and cached data stays visible
    const isOfflineNow = await page.evaluate(() => navigator.onLine === false)
    expect(isOfflineNow).toBe(true)
    await expect(page.locator('body')).toContainText(/Kigali E2E Shop/i)

    // 3. Reconnect real Chromium network -> ExBOS auto-flushes queued sale with X-Idempotency-Key!
    await context.setOffline(false)
    await page.evaluate(() => window.dispatchEvent(new Event('online')))

    await expect
      .poll(() => syncedSales.length, { timeout: 12000, message: 'Expected queued offline sale to auto-sync on reconnect' })
      .toBe(1)
    expect(syncedSales[0].body.id).toBe('SALE-E2E-OFF-1')
    expect(syncedSales[0].idemKey).toBe('q_e2e_offline_sale_1')

    await expect
      .poll(
        () => page.evaluate((scope) => JSON.parse(localStorage.getItem(`exbos_offline_queue_${scope}`) || '[]').length, ownerEmail),
        { timeout: 10000 }
      )
      .toBe(0)

    // 4. Returning-User Offline Login: clear active session, go offline on /login, sign in with cached password -> /dashboard opens!
    await page.evaluate(() => {
      sessionStorage.clear()
      localStorage.removeItem('exbos_user')
    })
    await page.goto('/login', { waitUntil: 'networkidle' })
    await context.setOffline(true)
    await page.fill('input[type="email"]', ownerEmail)
    await page.fill('input[type="password"]', 'StrongE2EPass!2026')
    await page.click('button[type="submit"]')

    await page.waitForURL(/\/dashboard/i, { timeout: 15000 })
    await expect(page.locator('body')).toContainText(/Kigali E2E Shop/i, { timeout: 10000 })
    await context.setOffline(false)
    expect(pageErrors).toEqual([])
  })

  test('E2E-09: Public /resources page serves downloadable English & Kinyarwanda User Guide Books', async ({ page, request }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    await page.goto('/resources', { waitUntil: 'networkidle' })
    await expect(page.getByTestId('user-guide-downloads')).toBeVisible()
    await expect(page.getByTestId('guide-book-en')).toBeVisible()
    await expect(page.getByTestId('guide-book-rw')).toBeVisible()

    const expectedPaths = [
      '/guides/ExBOS_User_Guide_Simple_English.pdf',
      '/guides/ExBOS_User_Guide_Simple_English.docx',
      '/guides/ExBOS_User_Guide_Simple_English.odt',
      '/guides/ExBOS_User_Guide_Kinyarwanda.pdf',
      '/guides/ExBOS_User_Guide_Kinyarwanda.docx',
      '/guides/ExBOS_User_Guide_Kinyarwanda.odt'
    ]
    for (const guidePath of expectedPaths) {
      const resp = await request.head(guidePath)
      expect(resp.status(), `Guide download missing: ${guidePath}`).toBe(200)
    }
    expect(pageErrors).toEqual([])
  })
})
