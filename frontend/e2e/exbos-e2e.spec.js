import { test, expect } from '@playwright/test'

test.describe('ExBOS Live Browser E2E & PWA Verification', () => {
  // Keep Playwright 100% fast & deterministic by stubbing external third-party hosts
  // (e.g. Google Fonts or sleeping remote Render APIs). Test-specific installMockExbosApi()
  // routes registered after beforeEach automatically take precedence (LIFO).
  test.beforeEach(async ({ page }) => {
    await page.route('**/*', (route) => {
      const reqUrl = route.request().url()
      if (
        reqUrl.startsWith('http://127.0.0.1') ||
        reqUrl.startsWith('http://localhost') ||
        reqUrl.startsWith('data:') ||
        reqUrl.startsWith('blob:')
      ) {
        return route.continue()
      }
      if (reqUrl.includes('/api/')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          headers: { 'Access-Control-Allow-Origin': '*' },
          body: JSON.stringify({ success: true, data: [] })
        })
      }
      return route.fulfill({ status: 200, contentType: 'text/css', body: '' })
    })
  })

  test('E2E-01: Landing page loads cleanly with zero uncaught page errors', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    await page.goto('/')
    await expect(page).toHaveTitle(/ExBOS|Excellence/i)
    await expect(page.locator('body')).toBeVisible()
    expect(pageErrors).toEqual([])
  })

  test('E2E-02: Login and Register pages render interactive auth forms', async ({ page }) => {
    await page.goto('/login', { waitUntil: 'networkidle' })
    await expect(page.locator('input[name="email"], input[type="email"]')).toBeVisible({ timeout: 12000 })
    await expect(page.locator('input[type="password"]')).toBeVisible({ timeout: 12000 })

    await page.goto('/register', { waitUntil: 'networkidle' })
    await expect(page.locator('input[name="email"], input[type="email"]')).toBeVisible({ timeout: 12000 })
    await expect(page.locator('input[type="tel"]')).toBeVisible({ timeout: 12000 })
  })

  test('E2E-03: Unauthenticated visit to /dashboard redirects cleanly to /login', async ({ page }) => {
    await page.goto('/dashboard')
    await page.waitForURL(/\/login/i, { timeout: 10000 })
    await expect(page.locator('input[name="email"], input[type="email"]')).toBeVisible()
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

    await page.goto('/', { waitUntil: 'networkidle' })
    const hasSwApi = await page.evaluate(() => 'serviceWorker' in navigator)
    expect(hasSwApi).toBe(true)
  })

  test('E2E-05: Mobile viewport (390x844) renders without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('/login', { waitUntil: 'networkidle' })
    await expect(page.locator('input[name="email"], input[type="email"]')).toBeVisible()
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
    await page.waitForTimeout(250)
    const homeText = await page.locator('body').innerText()
    expect(homeText).toMatch(/Ahabanza|Imikorere|Ibiciro|Injira/i)
    // Ensure zero leftover English landing-page strings remain in Kinyarwanda mode
    const forbiddenEnglish = [
      'Great businesses need more than great ideas',
      'Easy WhatsApp Entry',
      'Smart Stock Tracking',
      'Customer Records',
      'Clear Money Reports',
      '6 Business Types',
      'Business Type 0',
      'Solves:',
      'Solo trader getting off paper',
      'Busy single-shop or workshop',
      'Growing multi-branch SME',
      'First 3 Months',
      'First 3 months, then',
      'Main Features',
      'Business Guides & Tips',
      'ExBOS helps business owners'
    ]
    for (const phrase of forbiddenEnglish) {
      expect(homeText, `Untranslated English phrase leaked on Kinyarwanda landing page: "${phrase}"`).not.toContain(phrase)
    }

    await page.goto('/login', { waitUntil: 'networkidle' })
    await page.waitForTimeout(250)
    const loginText = await page.locator('body').innerText()
    expect(loginText).toMatch(/Injira|Imeri|Ijambobanga/i)
    expect(loginText).not.toContain('Enter your registered business email')
    expect(loginText).not.toContain('Andika your registered')
    expect(loginText).not.toContain("Don't have a business workspace yet?")
    expect(pageErrors).toEqual([])
  })

  async function installMockExbosApi(page, { isSuperAdmin = false, architectureId = 'buy-and-sell' } = {}) {
    const syncedSales = []
    const syncedTxs = []
    const createdProducts = []
    const completedInvites = []
    const ownerEmail = isSuperAdmin ? 'mugishaleobeni0@gmail.com' : 'e2e.owner@kigali.rw'

    const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url')
    const fakeJwt = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ownerEmail, exp: Math.floor(Date.now() / 1000) + 86400 })}.e2esig`

    const mockUser = {
      id: isSuperAdmin ? 'USR-E2E-ADMIN' : 'USR-E2E-1',
      email: ownerEmail,
      name: isSuperAdmin ? 'Platform Super Admin' : 'E2E Merchant',
      fullName: isSuperAdmin ? 'Platform Super Admin' : 'E2E Merchant',
      businessName: 'Kigali E2E Shop',
      architectureId,
      role: isSuperAdmin ? 'Super Admin' : 'Owner',
      isSuperAdmin,
      plan: 'Gold',
      planTier: 'Gold',
      accountStatus: 'Active',
      emailVerified: true,
      currency: 'RWF'
    }

    const emptyBuckets = () => ({
      Products: [],
      Inventory: [],
      Sales: [],
      Purchases: [],
      Expenses: [],
      Customers: [],
      Suppliers: [],
      Categories: [{ id: 'cat-1', name: 'Groceries', status: 'Active' }],
      RawMaterials: [],
      Recipes: [],
      Production: [],
      Services: [],
      Consumables: [],
      Staff: [],
      Jobs: [],
      ServiceJobs: [],
      Animals: [],
      Batches: [],
      Feeds: [],
      FeedingLogs: [],
      Gestations: [],
      HealthRecords: [],
      MenuItems: [],
      KitchenOrders: [],
      Ingredients: [],
      Rooms: [],
      GuestFolios: [],
      WasteLogs: [],
      HybridItems: [],
      MixedSales: [],
      Documents: [],
      SentHistory: [],
      TeamMembers: []
    })

    const baseBuyAndSell = {
      architectureId: 'buy-and-sell',
      businessName: 'Kigali E2E Shop',
      spendableRWF: 150000,
      monthlyRevenueRWF: 350000,
      netProfitRWF: 95000,
      metrics: { openingCashRWF: 50000, openingMomoRWF: 0, openingBankRWF: 0 },
      records: {
        ...emptyBuckets(),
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
        ]
      }
    }

    const makeEmptyWs = (arch, name, extra = {}) => ({
      architectureId: arch,
      businessName: name,
      spendableRWF: 100000,
      monthlyRevenueRWF: 0,
      netProfitRWF: 0,
      metrics: { openingCashRWF: 0, openingMomoRWF: 0, openingBankRWF: 0 },
      records: emptyBuckets(),
      ...extra
    })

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
      if (p.includes('/api/v1/workspaces/public-document/')) {
        return json({
          success: true,
          data: {
            document: {
              id: 'DOC-E2E-1',
              docNumber: 'INV-2026-0099',
              type: 'Invoice',
              title: 'Wholesale Rice Delivery',
              customerName: 'Jean Claude',
              amount: 130000,
              paidAmount: 130000,
              outstandingAmount: 0,
              status: 'Paid',
              date: '2026-12-05',
              items: [{ name: 'Sugar 50kg E2E', quantity: 2, unitPrice: 65000, total: 130000 }]
            },
            business: {
              businessName: 'Kigali E2E Shop',
              phone: '+250 788 000 111',
              location: 'Kigali, Rwanda'
            }
          }
        })
      }
      if (p.endsWith('/api/v1/branches/invite/INV-E2E-TOK') && method === 'GET') {
        return json({
          success: true,
          data: {
            branchId: 'br-remera',
            branchName: 'Remera Flagship Branch',
            businessName: 'Kigali E2E Shop',
            branchLocation: 'Remera, Kigali',
            suggestedName: 'Alice Manager',
            suggestedEmail: 'alice.mgr@kigali.rw',
            suggestedPhone: '+250788123456'
          }
        })
      }
      if (p.endsWith('/api/v1/branches/invite/INV-E2E-TOK/complete') && method === 'POST') {
        const body = req.postDataJSON() || {}
        completedInvites.push(body)
        return json({
          success: true,
          data: {
            access_token: fakeJwt,
            user: { ...mockUser, email: body.email || 'alice.mgr@kigali.rw', name: body.fullName || 'Alice Manager', role: 'Branch Manager' }
          }
        })
      }
      if (p.endsWith('/api/storage') && method === 'GET') {
        const wsCopy = JSON.parse(JSON.stringify(baseBuyAndSell))
        wsCopy.records.Sales = syncedSales.map((s) => s.body)
        wsCopy.records.Products = [...createdProducts, ...wsCopy.records.Products]
        wsCopy.records.Inventory = [...createdProducts, ...wsCopy.records.Inventory]
        return json({
          workspaces: {
            'buy-and-sell': wsCopy,
            'make-and-sell': makeEmptyWs('make-and-sell', 'Kigali Bakery Works', { activeTradePresetId: 'bakery' }),
            services: makeEmptyWs('services', 'Kigali Salon Studio', { activeServicePresetId: 'salon' }),
            agriculture: makeEmptyWs('agriculture', 'Aguka Livestock Farm', { activeAgriPresetId: 'pigs' }),
            'food-and-hospitality': makeEmptyWs('food-and-hospitality', 'Mille Collines Bistro', { activeFoodPresetId: 'combined' }),
            hybrid: makeEmptyWs('hybrid', 'TechPulse Hybrid Hub', { activeHybridPresetId: 'techRepair' })
          },
          transactions: syncedTxs.map((t) => t.body),
          user: mockUser,
          businesses: [],
          savedAt: Date.now()
        })
      }
      if (
        (p.includes('/api/v1/workspaces/buy-and-sell/records/Products') ||
          p.includes('/api/v1/workspaces/buy-and-sell/records/Inventory')) &&
        method === 'POST'
      ) {
        const body = req.postDataJSON() || {}
        if (!createdProducts.some((pr) => pr.id === body.id)) {
          createdProducts.push(body)
        }
        return json({ success: true, data: { record: body } }, 201)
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
      if (p.includes('/financial-intelligence')) {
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
      if (p.includes('/api/v1/super-admin/analytics')) {
        return json({
          success: true,
          data: {
            summary: { totalUsers: 12, activeUsers: 10, paidUsers: 4, paidMrrRWF: 180000, totalTransactions: 45 },
            architectureBreakdown: [],
            planBreakdown: [],
            topWorkingUsers: []
          }
        })
      }
      if (p.includes('/api/v1/super-admin/users')) {
        return json({ success: true, data: [mockUser] })
      }
      if (p.includes('/api/v1/super-admin/audit-logs')) {
        return json({ success: true, data: [] })
      }
      if (p.includes('/api/v1/super-admin/system-health')) {
        return json({ success: true, data: { dbOk: true, dbLatencyMs: 8, openErrors: 0, errorReports: [] } })
      }
      if (p.includes('/api/v1/super-admin/upgrade-requests')) {
        return json({ success: true, data: [], meta: { pendingCount: 0 } })
      }
      if (p.includes('/api/v1/super-admin/referrals/leaderboard')) {
        return json({ success: true, data: { leaderboard: [], program: {} } })
      }
      if (p.includes('/api/v1/super-admin/plan-limits')) {
        return json({ success: true, data: { limits: {} } })
      }
      if (p.includes('/api/v1/super-admin/pricing-plans')) {
        return json({ success: true, data: [] })
      }
      if (p.includes('/api/v1/super-admin/platinum-program')) {
        return json({ success: true, data: { active: true, requiredReferrals: 10 } })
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
        return json({ success: true, data: { packages: [], courses: [], bookings: [], completedLessonIds: [] } })
      }
      return json({ success: true, data: {} })
    })

    return { ownerEmail, syncedSales, syncedTxs, createdProducts, completedInvites }
  }

  async function loginViaUi(page, email) {
    await page.goto('/login', { waitUntil: 'networkidle' })
    await page.fill('input[name="email"], input[type="email"]', email)
    await page.fill('input[type="password"]', 'StrongE2EPass!2026')
    await page.click('button[type="submit"]')
    await page.waitForURL(/\/dashboard|\/super-admin/i, { timeout: 15000 })
  }

  test('E2E-07: Authenticated Buy & Sell login hydrates Dashboard & Inventory cleanly', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))
    const { ownerEmail } = await installMockExbosApi(page)

    await loginViaUi(page, ownerEmail)
    await expect(page.locator('body')).toContainText(/Kigali E2E Shop/i, { timeout: 10000 })

    await page.goto('/dashboard?arch=buy-and-sell&module=Products', { waitUntil: 'networkidle' })
    await expect(page.locator('body')).toContainText(/Sugar 50kg E2E/i, { timeout: 10000 })
    expect(pageErrors).toEqual([])
  })

  test('E2E-08: Real-browser Offline Mode survives reload, supports offline login, and auto-syncs queued Buy & Sell sale on reconnect', async ({ page, context }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))
    const { ownerEmail, syncedSales } = await installMockExbosApi(page)

    await loginViaUi(page, ownerEmail)
    await expect(page.locator('body')).toContainText(/Kigali E2E Shop/i, { timeout: 10000 })

    await page.waitForTimeout(500)
    const hasOfflineVerifier = await page.evaluate(() =>
      Boolean(localStorage.getItem('exbos_offline_auth_verifiers_v1'))
    )
    expect(hasOfflineVerifier).toBe(true)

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

    const isOfflineNow = await page.evaluate(() => navigator.onLine === false)
    expect(isOfflineNow).toBe(true)
    await expect(page.locator('body')).toContainText(/Kigali E2E Shop/i)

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

    await page.evaluate(() => {
      sessionStorage.clear()
      localStorage.removeItem('exbos_user')
    })
    await page.goto('/login', { waitUntil: 'networkidle' })
    await context.setOffline(true)
    await page.fill('input[name="email"], input[type="email"]', ownerEmail)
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

  test('E2E-10: All public SEO marketing & forgot-password routes load cleanly with zero JS errors', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    const publicRoutes = [
      '/features',
      '/business-models',
      '/business-models/buy-and-sell',
      '/business-models/make-and-sell',
      '/business-tools',
      '/pricing',
      '/about',
      '/forgot-password'
    ]
    for (const routePath of publicRoutes) {
      await page.goto(routePath, { waitUntil: 'networkidle' })
      await expect(page.locator('body')).toBeVisible()
      const textLen = await page.evaluate(() => document.body.innerText.trim().length)
      expect(textLen, `Route ${routePath} rendered blank body`).toBeGreaterThan(80)
    }
    expect(pageErrors).toEqual([])
  })

  test('E2E-11: Public Shared Document Viewer (/d/:docId) renders verified invoice & totals without login', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))
    await installMockExbosApi(page)

    await page.goto('/d/DOC-E2E-1', { waitUntil: 'networkidle' })
    await expect(page.locator('body')).toContainText(/Kigali E2E Shop/i, { timeout: 10000 })
    await expect(page.locator('body')).toContainText(/Sugar 50kg E2E/i)
    await expect(page.locator('body')).toContainText(/130,000/i)
    expect(pageErrors).toEqual([])
  })

  test('E2E-12: Branch Manager Self-Setup Invite (/branch-invite/:token) loads invite & validates/submits setup form', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))
    const { completedInvites } = await installMockExbosApi(page)

    await page.goto('/branch-invite/INV-E2E-TOK', { waitUntil: 'networkidle' })
    await expect(page.locator('body')).toContainText(/Remera Flagship Branch/i, { timeout: 10000 })

    const pwInputs = page.locator('input[type="password"]')
    await pwInputs.nth(0).fill('BranchStrong!2026')
    await pwInputs.nth(1).fill('BranchStrong!2026')
    await page.click('button[type="submit"]')

    await expect
      .poll(() => completedInvites.length, { timeout: 10000, message: 'Expected invite completion POST' })
      .toBe(1)
    expect(completedInvites[0].email).toBe('alice.mgr@kigali.rw')
    expect(pageErrors).toEqual([])
  })

  test('E2E-13: Interactive Buy & Sell UI product creation modal submits live POST and updates table', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))
    const { ownerEmail, createdProducts } = await installMockExbosApi(page)

    await loginViaUi(page, ownerEmail)
    await page.goto('/dashboard?arch=buy-and-sell&module=Products', { waitUntil: 'networkidle' })
    await expect(page.locator('body')).toContainText(/Sugar 50kg E2E/i, { timeout: 10000 })

    await page.getByRole('button', { name: /Add Product/i }).first().click()
    const modalForm = page.locator('form').last()
    await expect(modalForm).toBeVisible({ timeout: 8000 })

    // Fill Product Name (first text input inside form) & Purchase/Selling numeric inputs
    await modalForm.locator('input[type="text"]').first().fill('Cooking Oil 20L E2E')
    const numInputs = modalForm.locator('input[inputmode="numeric"]')
    await numInputs.nth(0).fill('28000')
    await numInputs.nth(1).fill('35000')

    await modalForm.locator('button[type="submit"]').click()

    await expect
      .poll(() => createdProducts.length, { timeout: 10000, message: 'Expected live product creation POST' })
      .toBe(1)
    expect(createdProducts[0].title).toContain('Cooking Oil 20L E2E')
    await expect(page.locator('body')).toContainText(/Cooking Oil 20L E2E/i, { timeout: 10000 })
    expect(pageErrors).toEqual([])
  })

  test('E2E-14: All 5 remaining business architectures render cleanly with zero JS runtime errors', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))
    const { ownerEmail } = await installMockExbosApi(page)

    await loginViaUi(page, ownerEmail)

    const otherArchitectures = [
      { id: 'make-and-sell', expected: /Make & Sell|Bakery|Production|Stock/i },
      { id: 'services', expected: /Service|Salon|Jobs|Bookings/i },
      { id: 'agriculture', expected: /Livestock|Agriculture|Aguka|Farm/i },
      { id: 'food-and-hospitality', expected: /Restaurant|Hospitality|Mille Collines|Rooms/i },
      { id: 'hybrid', expected: /Hybrid|TechPulse|Mixed|Activities/i }
    ]

    for (const arch of otherArchitectures) {
      await page.goto(`/dashboard?arch=${arch.id}&module=Overview`, { waitUntil: 'networkidle' })
      await expect(page.locator('body')).toContainText(arch.expected, { timeout: 12000 })
    }
    expect(pageErrors).toEqual([])
  })

  test('E2E-15: Authenticated Reports, Settings & Training Academy (with embedded User Guide Downloads) render cleanly', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))
    const { ownerEmail } = await installMockExbosApi(page)

    await loginViaUi(page, ownerEmail)

    await page.goto('/dashboard?arch=buy-and-sell&module=Reports', { waitUntil: 'networkidle' })
    await expect(page.locator('body')).toContainText(/Report|Profit|Sales|Stock/i, { timeout: 10000 })

    await page.goto('/dashboard?arch=buy-and-sell&module=Settings', { waitUntil: 'networkidle' })
    await expect(page.locator('body')).toContainText(/Settings|Profile|Branch|Tax|Plan/i, { timeout: 10000 })

    await page.goto('/dashboard?arch=buy-and-sell&module=Training', { waitUntil: 'networkidle' })
    await expect(page.getByTestId('user-guide-downloads')).toBeVisible({ timeout: 10000 })
    expect(pageErrors).toEqual([])
  })

  test('E2E-16: Super Admin route enforces non-admin redirect and loads Super Admin console for admin account', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    // 1. Standard merchant blocked from /super-admin -> redirected back to /dashboard
    const regular = await installMockExbosApi(page, { isSuperAdmin: false })
    await loginViaUi(page, regular.ownerEmail)
    await page.goto('/super-admin', { waitUntil: 'networkidle' })
    await page.waitForURL(/\/dashboard/i, { timeout: 10000 })

    // 2. Super Admin logs in and opens /super-admin cleanly
    await page.unroute('**/api/**')
    await page.evaluate(() => {
      sessionStorage.clear()
      localStorage.clear()
    })
    const admin = await installMockExbosApi(page, { isSuperAdmin: true })
    await loginViaUi(page, admin.ownerEmail)
    await page.goto('/super-admin', { waitUntil: 'networkidle' })
    await expect(page.locator('body')).toContainText(/Super Admin|Platform|Users|Overview/i, { timeout: 12000 })
    expect(pageErrors).toEqual([])
  })

  test('E2E-17: Authenticated Mobile Dashboard (390x844) renders without horizontal overflow', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))
    await page.setViewportSize({ width: 390, height: 844 })
    const { ownerEmail } = await installMockExbosApi(page)

    await loginViaUi(page, ownerEmail)
    await expect(page.locator('body')).toContainText(/Kigali E2E Shop/i, { timeout: 10000 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow).toBeLessThanOrEqual(8)
    expect(pageErrors).toEqual([])
  })

  test('E2E-18: Authenticated Kinyarwanda Dashboard translates live merchant UI cleanly with zero errors', async ({ page }) => {
    const pageErrors = []
    page.on('pageerror', (err) => pageErrors.push(err.message))
    await page.addInitScript(() => {
      window.localStorage.setItem('exbos_lang', 'rw')
    })
    const { ownerEmail } = await installMockExbosApi(page)

    await loginViaUi(page, ownerEmail)
    await expect(page.locator('body')).toContainText(/Kigali E2E Shop/i, { timeout: 10000 })
    await page.waitForTimeout(250)
    const bodyText = await page.locator('body').innerText()
    expect(bodyText).toMatch(/Ibicuruzwa|Ibyagurishijwe|Raporo|Igenamiterere|Incamake|Ububiko/i)
    for (const phrase of [
      'Real-time financial',
      'Stock Shelf',
      'In Till',
      'Cash + MoMo + Bank',
      'Branch activity pulse',
      'All Flows (In vs Out)',
      'Inflow Only',
      'Outflow Only',
      'Net Profit Velocity',
      'Net Profit Trend',
      'Executions'
    ]) {
      expect(bodyText, `Untranslated English phrase on Kinyarwanda Dashboard: "${phrase}"`).not.toContain(phrase)
    }

    // Verify browser auto-translate is disabled & DOM translate guard blocks Google Translate <font> insertBefore crashes
    const guardCheck = await page.evaluate(() => {
      const htmlTranslate = document.documentElement.getAttribute('translate')
      const hasNotranslateMeta = Boolean(document.querySelector('meta[name="google"][content="notranslate"]'))
      const strong = document.createElement('strong')
      const font = document.createElement('font')
      const text = document.createTextNode('0 RWF')
      font.appendChild(text)
      strong.appendChild(font)
      const plus = document.createTextNode('+')
      strong.insertBefore(plus, text)
      strong.removeChild(text)
      return { htmlTranslate, hasNotranslateMeta, firstText: strong.firstChild?.nodeValue }
    })
    expect(guardCheck.htmlTranslate).toBe('no')
    expect(guardCheck.hasNotranslateMeta).toBe(true)
    expect(guardCheck.firstText).toBe('+')
    expect(pageErrors).toEqual([])
  })
})
