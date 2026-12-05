import test from 'node:test'
import assert from 'node:assert/strict'

import { reportSystemError, installGlobalErrorReporter } from '../src/utils/errorReporter.js'
import { executePrintHtml, printThermalReceipt } from '../src/utils/printDocument.js'
import { generateBarcodeSvgMarkup } from '../src/utils/barcodeMarkup.js'
import { installDomTranslateGuard } from '../src/utils/domTranslateGuard.js'

function installMockDom() {
  const listeners = new Map()
  const elements = new Map()
  const bodyClasses = new Set()
  const rootClasses = new Set()

  const makeClassList = (set) => ({
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
    contains: (c) => set.has(c)
  })

  const documentMock = {
    title: 'ExBOS Dashboard',
    body: {
      classList: makeClassList(bodyClasses),
      appendChild: (el) => {
        if (el.id) elements.set(el.id, el)
        return el
      }
    },
    documentElement: { classList: makeClassList(rootClasses) },
    getElementById: (id) => elements.get(id) || null,
    createElement: (tag) => ({ tag, id: '', innerHTML: '' })
  }

  let printCalled = 0
  let focusCalled = 0
  const windowMock = {
    location: { href: 'https://exbos.pages.dev/dashboard', hostname: 'exbos.pages.dev' },
    addEventListener: (type, fn) => {
      if (!listeners.has(type)) listeners.set(type, [])
      listeners.get(type).push(fn)
    },
    removeEventListener: (type, fn) => {
      const list = listeners.get(type) || []
      listeners.set(type, list.filter((f) => f !== fn))
    },
    dispatchEventSimple: (type, ev) => {
      for (const fn of [...(listeners.get(type) || [])]) fn(ev)
    },
    focus: () => { focusCalled++ },
    print: () => { printCalled++ }
  }

  const lsMap = new Map()
  globalThis.localStorage = {
    getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => lsMap.set(k, String(v)),
    removeItem: (k) => lsMap.delete(k)
  }
  Object.defineProperty(globalThis, 'navigator', {
    value: { userAgent: 'ExBOS-UnitTest-UA', onLine: true },
    configurable: true,
    writable: true
  })
  globalThis.document = documentMock
  globalThis.window = windowMock
  return {
    documentMock,
    windowMock,
    bodyClasses,
    rootClasses,
    getPrintCalls: () => printCalled,
    getFocusCalls: () => focusCalled
  }
}

// ---------------------------------------------------------------------------
// 1. errorReporter.js (Deduplication, Recursion Guard, Global Listeners)
// ---------------------------------------------------------------------------
test('errorReporter deduplicates identical errors, blocks recursive telemetry, and installs global listeners once', async () => {
  const { windowMock } = installMockDom()
  globalThis.localStorage.setItem('exbos_user', JSON.stringify({ email: 'owner@kigali.rw', architectureId: 'buy-and-sell' }))

  const sentPayloads = []
  globalThis.fetch = async (url, opts) => {
    sentPayloads.push({ url, body: JSON.parse(opts.body) })
    return { ok: true, status: 201 }
  }

  // Recursive error from /health/report-error MUST be ignored
  reportSystemError({ source: 'api-5xx', message: 'Failed /health/report-error', endpoint: '/health/report-error', statusCode: 500 })
  assert.equal(sentPayloads.length, 0)

  // First unique error dispatches cleanly with user metadata and 500-char cap
  const longMsg = 'BoomError: ' + 'x'.repeat(700)
  reportSystemError({ source: 'frontend', message: longMsg, statusCode: 500, endpoint: '/sales' })
  assert.equal(sentPayloads.length, 1)
  assert.equal(sentPayloads[0].body.userEmail, 'owner@kigali.rw')
  assert.equal(sentPayloads[0].body.architectureId, 'buy-and-sell')
  assert.equal(sentPayloads[0].body.message.length, 500)

  // Identical error within 60s is deduplicated
  reportSystemError({ source: 'frontend', message: longMsg, statusCode: 500, endpoint: '/sales' })
  assert.equal(sentPayloads.length, 1)

  // installGlobalErrorReporter captures window error & unhandledrejection idempotently
  installGlobalErrorReporter()
  installGlobalErrorReporter()
  windowMock.dispatchEventSimple('error', { message: 'Uncaught ReferenceError: foo', error: new Error('foo') })
  windowMock.dispatchEventSimple('unhandledrejection', { reason: new Error('Unhandled Async Failure') })
  assert.equal(sentPayloads.length, 3)
  assert.equal(sentPayloads[1].body.source, 'window.onerror')
  assert.equal(sentPayloads[2].body.source, 'unhandledrejection')
})

// ---------------------------------------------------------------------------
// 2. printDocument.js (Isolated Print Mount, Thermal 58mm/80mm & Cleanup)
// ---------------------------------------------------------------------------
test('printDocument mounts isolated thermal receipt HTML (58mm/80mm), triggers print, and restores DOM on afterprint', async () => {
  const { documentMock, windowMock, bodyClasses, rootClasses, getPrintCalls, getFocusCalls } = installMockDom()

  printThermalReceipt(
    {
      id: 'RCP-2026-01',
      type: 'POS RECEIPT',
      date: '2026-12-05',
      recipientName: 'Jean Claude',
      amount: 65000,
      paymentMethod: 'MTN MoMo',
      ebmNumber: 'EBM-998877',
      items: [
        { name: 'Sugar 50kg', quantity: 1, unitPrice: 65000, total: 65000, serialNumber: 'SN-123', variant: 'White' }
      ]
    },
    { businessName: 'Kigali Prime Mart', phone: '+250788111222', address: 'Nyarugenge, Kigali' },
    '58mm'
  )

  const mount = documentMock.getElementById('exbos-print-mount')
  assert.ok(mount)
  assert.ok(mount.innerHTML.includes('width:58mm'))
  assert.ok(mount.innerHTML.includes('Kigali Prime Mart'))
  assert.ok(mount.innerHTML.includes('Jean Claude'))
  assert.ok(mount.innerHTML.includes('65,000 RWF'))
  assert.ok(mount.innerHTML.includes('EBM-998877'))
  assert.ok(mount.innerHTML.includes('SN-123'))
  assert.equal(bodyClasses.has('exbos-printing'), true)
  assert.equal(rootClasses.has('exbos-printing'), true)
  assert.equal(documentMock.title, 'POS RECEIPT-RCP-2026-01-58mm')

  // Wait > 120ms for setTimeout print trigger
  await new Promise((r) => setTimeout(r, 150))
  assert.equal(getFocusCalls(), 1)
  assert.equal(getPrintCalls(), 1)

  // afterprint restores title, removes printing classes, and clears mount
  windowMock.dispatchEventSimple('afterprint', {})
  assert.equal(bodyClasses.has('exbos-printing'), false)
  assert.equal(rootClasses.has('exbos-printing'), false)
  assert.equal(documentMock.title, 'ExBOS Dashboard')
  assert.equal(mount.innerHTML, '')

  // Direct executePrintHtml with 80mm default check
  executePrintHtml('<p>Audit Sheet</p>', 'Audit-1')
  assert.ok(mount.innerHTML.includes('Audit Sheet'))
  windowMock.dispatchEventSimple('afterprint', {})
})

// ---------------------------------------------------------------------------
// 3. barcodeUtils / barcodeMarkup (Deterministic SVG Barcode Generation)
// ---------------------------------------------------------------------------
test('generateBarcodeSvgMarkup generates valid deterministic SVG barcodes that scale with code length', () => {
  const shortSvg = generateBarcodeSvgMarkup('SKU-1')
  const longSvg = generateBarcodeSvgMarkup('EXBOS-6001234567890123')
  const defaultSvg = generateBarcodeSvgMarkup('')

  assert.ok(shortSvg.startsWith('<svg viewBox="0 0 '))
  assert.ok(shortSvg.endsWith('</svg>'))
  assert.ok(shortSvg.includes('fill="#ffffff"'))
  assert.ok(shortSvg.includes('fill="#000000"'))

  // Deterministic output
  assert.equal(generateBarcodeSvgMarkup('SKU-1'), shortSvg)
  // Fallback barcode matches explicit default
  assert.equal(defaultSvg, generateBarcodeSvgMarkup('600123456789'))

  // Longer barcode produces wider viewBox than shorter barcode
  const widthOf = (svg) => Number(svg.match(/viewBox="0 0 (\d+) 64"/)[1])
  assert.ok(widthOf(longSvg) > widthOf(shortSvg))
})

// ---------------------------------------------------------------------------
// 4. domTranslateGuard (Prevents React insertBefore/removeChild NotFoundError)
// ---------------------------------------------------------------------------
test('installDomTranslateGuard prevents NotFoundError when browser translate wraps text nodes in <font>', () => {
  class FakeNode {
    constructor(name) {
      this.name = name
      this.parentNode = null
      this.children = []
    }
    appendChild(child) {
      child.parentNode = this
      this.children.push(child)
      return child
    }
    insertBefore(newNode, refNode) {
      if (refNode && refNode.parentNode !== this) {
        throw new Error("NotFoundError: Failed to execute 'insertBefore' on 'Node'")
      }
      newNode.parentNode = this
      const idx = refNode ? this.children.indexOf(refNode) : this.children.length
      this.children.splice(idx, 0, newNode)
      return newNode
    }
    removeChild(child) {
      if (child.parentNode !== this) {
        throw new Error("NotFoundError: Failed to execute 'removeChild' on 'Node'")
      }
      const idx = this.children.indexOf(child)
      this.children.splice(idx, 1)
      child.parentNode = null
      return child
    }
  }

  assert.equal(installDomTranslateGuard(FakeNode), true)
  // Idempotent on second call
  assert.equal(installDomTranslateGuard(FakeNode), true)

  const strong = new FakeNode('strong')
  const outerFont = new FakeNode('font')
  const innerFont = new FakeNode('font')
  const rwfText = new FakeNode('text:0 RWF')
  strong.appendChild(outerFont)
  outerFont.appendChild(innerFont)
  innerFont.appendChild(rwfText)

  // React attempts strong.insertBefore(plusNode, rwfText) even though Google Translate wrapped rwfText in <font>
  const plusText = new FakeNode('text:+')
  assert.doesNotThrow(() => strong.insertBefore(plusText, rwfText))
  assert.deepEqual(strong.children.map((c) => c.name), ['text:+', 'font'])

  // React attempts strong.removeChild(rwfText) on a re-parented child -> safely no-ops without crashing
  assert.doesNotThrow(() => strong.removeChild(rwfText))

  // Completely detached referenceNode -> safely returns newNode without crashing
  const orphan = new FakeNode('orphan')
  const extra = new FakeNode('extra')
  assert.equal(strong.insertBefore(extra, orphan), extra)
})
