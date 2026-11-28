/**
 * ExBOS Reports Dashboard Utility Functions
 * Date filtering, Excel-compatible CSV export, and real binary PDF 1.4 document generation
 */
import {
  EXBOS_LOGO_JPEG_B64,
  EXBOS_LOGO_WIDTH,
  EXBOS_LOGO_HEIGHT
} from './exbosLogoPdfAsset.js'

function decodeBase64ToBinaryString(b64) {
  if (typeof atob === 'function') {
    return atob(b64)
  }
  return Buffer.from(b64, 'base64').toString('binary')
}

/**
 * Checks if a given item date falls within the selected date filter
 */
export function isDateInFilter(dateStr, filter, customStart, customEnd) {
  if (!dateStr) return true
  const itemDate = new Date(dateStr)
  if (isNaN(itemDate.getTime())) return true

  const now = new Date()
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999)

  switch (filter) {
    case 'Today': {
      return itemDate >= todayStart && itemDate <= todayEnd
    }
    case 'Yesterday': {
      const yestStart = new Date(todayStart)
      yestStart.setDate(yestStart.getDate() - 1)
      const yestEnd = new Date(todayEnd)
      yestEnd.setDate(yestEnd.getDate() - 1)
      return itemDate >= yestStart && itemDate <= yestEnd
    }
    case '7 Days': {
      const past7 = new Date(todayStart)
      past7.setDate(past7.getDate() - 6)
      return itemDate >= past7 && itemDate <= todayEnd
    }
    case '30 Days': {
      const past30 = new Date(todayStart)
      past30.setDate(past30.getDate() - 29)
      return itemDate >= past30 && itemDate <= todayEnd
    }
    case 'This Month': {
      const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1)
      const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999)
      return itemDate >= startOfMonth && itemDate <= endOfMonth
    }
    case 'Custom': {
      if (!customStart && !customEnd) return true
      const start = customStart ? new Date(customStart) : new Date(0)
      const end = customEnd ? new Date(`${customEnd}T23:59:59`) : new Date(8640000000000000)
      return itemDate >= start && itemDate <= end
    }
    default:
      return true
  }
}

/**
 * Downloads a structured Excel-compatible CSV with UTF-8 BOM
 */
export function exportToCsv(filename, columns, rows, summaryTotals = null) {
  let csvContent = '\uFEFF' // UTF-8 BOM for Excel compatibility

  const safeCols = Array.isArray(columns) ? columns : []
  const safeRows = Array.isArray(rows) ? rows : []

  // Header row
  const headerLine = safeCols.map((c) => `"${String(c.header || c.label || '').replace(/"/g, '""')}"`).join(',')
  csvContent += headerLine + '\r\n'

  // Data rows
  safeRows.forEach((row) => {
    const line = safeCols
      .map((c) => {
        let val = typeof c.accessor === 'function' ? c.accessor(row) : row?.[c.accessor || c.key]
        if (val === undefined || val === null) val = ''
        return `"${String(val).replace(/"/g, '""')}"`
      })
      .join(',')
    csvContent += line + '\r\n'
  })

  // Summary row if provided
  if (summaryTotals && Array.isArray(summaryTotals)) {
    csvContent += '\r\n'
    const totalLine = summaryTotals.map((t) => `"${String(t || '').replace(/"/g, '""')}"`).join(',')
    csvContent += totalLine + '\r\n'
  }

  const cleanName = String(filename || 'ExBOS_Report').replace(/\.csv$/i, '')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.setAttribute('href', url)
  link.setAttribute('download', `${cleanName}.csv`)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

/**
 * Sanitize and escape a text string for PDF Type1 WinAnsi encoding
 */
function pdfEscape(raw) {
  const str = String(raw ?? '')
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2022/g, '*')
    .replace(/\u00B7/g, '-')
    .replace(/\u2192/g, '->')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, ' ')
  return str.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

/**
 * Builds a real binary PDF 1.4 document (Uint8Array) with vector header banner,
 * KPI summary cards, zebra-striped data table, and multi-page pagination.
 */
export function buildRealPdfBytes({
  title = 'Executive Financial Report',
  period = 'All Time',
  businessName = 'ExBOS Enterprise',
  metaLines = [],
  summaryCards = [],
  columns = [],
  rows = [],
  footerLines = []
}) {
  const PAGE_W = 595.28 // A4 width in pt
  const PAGE_H = 841.89 // A4 height in pt
  const MARGIN_X = 36

  const safeCols =
    Array.isArray(columns) && columns.length > 0
      ? columns
      : [
          { header: 'Item / Description', key: 'title' },
          { header: 'Amount', key: 'amountRWF' },
          { header: 'Status', key: 'status' }
        ]
  const safeRows = Array.isArray(rows) ? rows : []
  const safeCards = Array.isArray(summaryCards) ? summaryCards.filter(Boolean) : []
  const safeMeta = Array.isArray(metaLines) ? metaLines.filter(Boolean) : []
  const safeFooter = Array.isArray(footerLines) ? footerLines.filter(Boolean) : []

  const CONTENT_W = PAGE_W - MARGIN_X * 2
  const colCount = Math.max(1, safeCols.length)
  const colWidth = CONTENT_W / colCount
  const maxCharsPerCol = Math.max(10, Math.floor((colWidth - 10) / 4.6))

  // Calculate how many rows fit on Page 1 vs subsequent pages
  const ROW_H = 20
  const page1TopStart =
    PAGE_H -
    102 -
    (safeMeta.length > 0 ? safeMeta.length * 13 + 8 : 0) -
    (safeCards.length > 0 ? Math.ceil(safeCards.length / 4) * 46 + 14 : 0) -
    28
  const page1MaxRows = Math.max(8, Math.floor((page1TopStart - 75) / ROW_H))
  const nextPagesMaxRows = Math.floor((PAGE_H - 150) / ROW_H)

  const rowChunks = []
  if (safeRows.length === 0) {
    rowChunks.push([])
  } else {
    rowChunks.push(safeRows.slice(0, page1MaxRows))
    let offset = page1MaxRows
    while (offset < safeRows.length) {
      rowChunks.push(safeRows.slice(offset, offset + nextPagesMaxRows))
      offset += nextPagesMaxRows
    }
  }

  const totalPages = rowChunks.length
  const pageStreams = []
  const generatedStr = new Date().toISOString().slice(0, 16).replace('T', ' ')

  rowChunks.forEach((chunk, pageIdx) => {
    const ops = []
    let curY = PAGE_H - 32

    // 1. Top Navy Banner (#06143D) with Official ExBOS Logo & Seal
    const bannerH = pageIdx === 0 ? 68 : 48
    const bannerY = PAGE_H - 24 - bannerH
    ops.push('0.024 0.078 0.239 rg')
    ops.push(`${MARGIN_X} ${bannerY.toFixed(2)} ${CONTENT_W.toFixed(2)} ${bannerH} re f`)
    // Sapphire accent strip (#218DFF)
    ops.push('0.129 0.553 1.000 rg')
    ops.push(`${MARGIN_X} ${bannerY.toFixed(2)} ${CONTENT_W.toFixed(2)} 3 re f`)

    // Draw Embedded ExBOS Brand Logo (/ImLogo) on Left of Banner
    const logoSize = pageIdx === 0 ? 46 : 32
    const logoX = MARGIN_X + 12
    const logoY = bannerY + (bannerH - logoSize) / 2 + 1
    // Subtle sapphire frame around logo badge
    ops.push('0.129 0.553 1.000 RG')
    ops.push('0.8 w')
    ops.push(`${(logoX - 1.5).toFixed(2)} ${(logoY - 1.5).toFixed(2)} ${(logoSize + 3).toFixed(2)} ${(logoSize + 3).toFixed(2)} re S`)
    ops.push('q')
    ops.push(`${logoSize.toFixed(2)} 0 0 ${logoSize.toFixed(2)} ${logoX.toFixed(2)} ${logoY.toFixed(2)} cm`)
    ops.push('/ImLogo Do')
    ops.push('Q')

    const textStartX = logoX + logoSize + 12

    // Official Verified Stamp Pill on Top Right of Banner
    if (pageIdx === 0) {
      const badgeW = 118
      const badgeH = 18
      const badgeX = MARGIN_X + CONTENT_W - badgeW - 12
      const badgeY = bannerY + bannerH - badgeH - 10
      ops.push('0.045 0.165 0.420 rg')
      ops.push('0.129 0.553 1.000 RG')
      ops.push('0.7 w')
      ops.push(`${badgeX.toFixed(2)} ${badgeY.toFixed(2)} ${badgeW} ${badgeH} re B`)
      ops.push('0.62 0.86 1.00 rg')
      ops.push('BT')
      ops.push('/F2 7 Tf')
      ops.push(`${(badgeX + 8).toFixed(2)} ${(badgeY + 6).toFixed(2)} Td`)
      ops.push('(OFFICIAL AUDITED REPORT) Tj')
      ops.push('ET')
    }

    // Header Text inside Banner (offset right of Logo)
    ops.push('0.62 0.86 1.00 rg')
    ops.push('BT')
    ops.push(`/F2 8 Tf`)
    ops.push(`${textStartX.toFixed(2)} ${(bannerY + bannerH - 16).toFixed(2)} Td`)
    ops.push(`(EXCELLENCE BUSINESS OPERATING SYSTEM \\(ExBOS\\)  |  ${pdfEscape(String(businessName || 'Enterprise').toUpperCase())}) Tj`)
    ops.push('ET')

    ops.push('1 1 1 rg')
    ops.push('BT')
    ops.push(`/F2 ${pageIdx === 0 ? '14' : '11'} Tf`)
    ops.push(`${textStartX.toFixed(2)} ${(bannerY + bannerH - (pageIdx === 0 ? 35 : 32)).toFixed(2)} Td`)
    ops.push(`(${pdfEscape(title)}${pageIdx > 0 ? ' (Continued)' : ''}) Tj`)
    ops.push('ET')

    if (pageIdx === 0) {
      ops.push('0.78 0.88 0.98 rg')
      ops.push('BT')
      ops.push('/F1 8.5 Tf')
      ops.push(`${textStartX.toFixed(2)} ${(bannerY + 11).toFixed(2)} Td`)
      ops.push(`(Period: ${pdfEscape(period)}   |   Generated: ${pdfEscape(generatedStr)}   |   Total Records: ${safeRows.length}) Tj`)
      ops.push('ET')
    }

    curY = bannerY - 14

    // 2. Optional Document Meta Lines (e.g. Invoice #, Recipient, TIN, Due Date) on Page 1
    if (pageIdx === 0 && safeMeta.length > 0) {
      const metaBoxH = safeMeta.length * 13 + 10
      const metaBoxY = curY - metaBoxH
      ops.push('0.96 0.97 0.99 rg')
      ops.push('0.82 0.86 0.92 RG')
      ops.push('0.7 w')
      ops.push(`${MARGIN_X} ${metaBoxY.toFixed(2)} ${CONTENT_W.toFixed(2)} ${metaBoxH} re B`)

      safeMeta.forEach((mLine, mIdx) => {
        const lineY = curY - 14 - mIdx * 13
        ops.push('0.08 0.13 0.24 rg')
        ops.push('BT')
        ops.push('/F1 8.5 Tf')
        ops.push(`${MARGIN_X + 10} ${lineY.toFixed(2)} Td`)
        ops.push(`(${pdfEscape(mLine)}) Tj`)
        ops.push('ET')
      })
      curY = metaBoxY - 12
    }

    // 3. Summary Metric Cards on Page 1
    if (pageIdx === 0 && safeCards.length > 0) {
      const cardsPerRow = Math.min(4, safeCards.length)
      const cardGap = 8
      const cardW = (CONTENT_W - cardGap * (cardsPerRow - 1)) / cardsPerRow
      const cardH = 38

      safeCards.forEach((card, cIdx) => {
        const rIdx = Math.floor(cIdx / cardsPerRow)
        const colIdx = cIdx % cardsPerRow
        const cX = MARGIN_X + colIdx * (cardW + cardGap)
        const cY = curY - (rIdx + 1) * cardH - rIdx * 6

        ops.push('0.95 0.97 1.00 rg')
        ops.push('0.75 0.83 0.95 RG')
        ops.push('0.8 w')
        ops.push(`${cX.toFixed(2)} ${cY.toFixed(2)} ${cardW.toFixed(2)} ${cardH} re B`)

        ops.push('0.28 0.35 0.48 rg')
        ops.push('BT')
        ops.push('/F2 7.5 Tf')
        ops.push(`${(cX + 8).toFixed(2)} ${(cY + 24).toFixed(2)} Td`)
        ops.push(`(${pdfEscape(String(card.title || '').toUpperCase().slice(0, 26))}) Tj`)
        ops.push('ET')

        ops.push('0.04 0.12 0.32 rg')
        ops.push('BT')
        ops.push('/F2 10 Tf')
        ops.push(`${(cX + 8).toFixed(2)} ${(cY + 9).toFixed(2)} Td`)
        ops.push(`(${pdfEscape(String(card.value ?? '0 RWF').slice(0, 24))}) Tj`)
        ops.push('ET')
      })

      const totalCardRows = Math.ceil(safeCards.length / cardsPerRow)
      curY -= totalCardRows * cardH + (totalCardRows - 1) * 6 + 14
    }

    // 4. Table Header Bar
    const thY = curY - 22
    ops.push('0.04 0.15 0.38 rg')
    ops.push(`${MARGIN_X} ${thY.toFixed(2)} ${CONTENT_W.toFixed(2)} 22 re f`)

    safeCols.forEach((col, cIdx) => {
      const cellX = MARGIN_X + cIdx * colWidth + 6
      const headerLabel = String(col.header || col.label || col.key || '').toUpperCase().slice(0, maxCharsPerCol)
      ops.push('1 1 1 rg')
      ops.push('BT')
      ops.push('/F2 8 Tf')
      ops.push(`${cellX.toFixed(2)} ${(thY + 7).toFixed(2)} Td`)
      ops.push(`(${pdfEscape(headerLabel)}) Tj`)
      ops.push('ET')
    })

    curY = thY

    // 5. Table Data Rows
    if (chunk.length === 0) {
      const emptyY = curY - 26
      ops.push('0.97 0.98 0.99 rg')
      ops.push('0.85 0.88 0.92 RG')
      ops.push(`${MARGIN_X} ${emptyY.toFixed(2)} ${CONTENT_W.toFixed(2)} 26 re B`)
      ops.push('0.35 0.42 0.52 rg')
      ops.push('BT')
      ops.push('/F1 8.5 Tf')
      ops.push(`${MARGIN_X + 12} ${(emptyY + 9).toFixed(2)} Td`)
      ops.push('(No records found for the selected filter period.) Tj')
      ops.push('ET')
      curY = emptyY
    } else {
      chunk.forEach((row, rIdx) => {
        const rowY = curY - ROW_H
        if (rIdx % 2 === 0) {
          ops.push('1 1 1 rg')
        } else {
          ops.push('0.965 0.975 0.99 rg')
        }
        ops.push('0.86 0.89 0.93 RG')
        ops.push('0.4 w')
        ops.push(`${MARGIN_X} ${rowY.toFixed(2)} ${CONTENT_W.toFixed(2)} ${ROW_H} re B`)

        safeCols.forEach((col, cIdx) => {
          let rawVal = typeof col.accessor === 'function' ? col.accessor(row) : row?.[col.accessor || col.key]
          if (rawVal === undefined || rawVal === null || rawVal === '') rawVal = '-'
          const textVal = String(rawVal).replace(/\s+/g, ' ').trim().slice(0, maxCharsPerCol)
          const cellX = MARGIN_X + cIdx * colWidth + 6
          ops.push('0.09 0.13 0.22 rg')
          ops.push('BT')
          ops.push('/F1 8 Tf')
          ops.push(`${cellX.toFixed(2)} ${(rowY + 6).toFixed(2)} Td`)
          ops.push(`(${pdfEscape(textVal)}) Tj`)
          ops.push('ET')
        })
        curY = rowY
      })
    }

    // 6. Optional Footer Notes on Last Page
    if (pageIdx === totalPages - 1 && safeFooter.length > 0 && curY > 90) {
      curY -= 14
      safeFooter.forEach((fLine) => {
        if (curY < 52) return
        ops.push('0.20 0.26 0.36 rg')
        ops.push('BT')
        ops.push('/F1 8 Tf')
        ops.push(`${MARGIN_X} ${curY.toFixed(2)} Td`)
        ops.push(`(${pdfEscape(fLine.slice(0, 105))}) Tj`)
        ops.push('ET')
        curY -= 12
      })
    }

    // 7. Page Footer Line with Mini ExBOS Logo Seal
    ops.push('0.80 0.84 0.90 RG')
    ops.push('0.6 w')
    ops.push(`${MARGIN_X} 38 m ${(PAGE_W - MARGIN_X).toFixed(2)} 38 l S`)

    ops.push('q')
    ops.push(`14 0 0 14 ${MARGIN_X.toFixed(2)} 20 cm`)
    ops.push('/ImLogo Do')
    ops.push('Q')

    ops.push('0.30 0.37 0.48 rg')
    ops.push('BT')
    ops.push('/F2 7.5 Tf')
    ops.push(`${(MARGIN_X + 20).toFixed(2)} 24 Td`)
    ops.push(`(Verified by Excellence Business Operating System \\(ExBOS\\)  |  ${pdfEscape(businessName)}  |  Page ${pageIdx + 1} of ${totalPages}) Tj`)
    ops.push('ET')

    pageStreams.push(ops.join('\n'))
  })

  // Assemble PDF 1.4 objects
  // Object 1: Catalog, Object 2: Pages, Object 3: Font Helvetica (/F1), Object 4: Font Helvetica-Bold (/F2), Object 5: ExBOS Logo Image XObject (/ImLogo)
  // For each page i (0..totalPages-1): Page object = 6 + i*2, Content stream object = 7 + i*2
  const logoBinaryStr = decodeBase64ToBinaryString(EXBOS_LOGO_JPEG_B64)
  const objects = []
  const pageObjIds = pageStreams.map((_, i) => 6 + i * 2)

  objects.push({ id: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' })
  objects.push({
    id: 2,
    body: `<< /Type /Pages /Kids [${pageObjIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${totalPages} >>`
  })
  objects.push({
    id: 3,
    body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'
  })
  objects.push({
    id: 4,
    body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>'
  })
  objects.push({
    id: 5,
    body: `<< /Type /XObject /Subtype /Image /Width ${EXBOS_LOGO_WIDTH} /Height ${EXBOS_LOGO_HEIGHT} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${logoBinaryStr.length} >>\nstream\n${logoBinaryStr}\nendstream`
  })

  pageStreams.forEach((streamStr, i) => {
    const pageObjId = 6 + i * 2
    const contentObjId = 7 + i * 2
    objects.push({
      id: pageObjId,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W.toFixed(2)} ${PAGE_H.toFixed(2)}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> /XObject << /ImLogo 5 0 R >> >> /Contents ${contentObjId} 0 R >>`
    })
    objects.push({
      id: contentObjId,
      body: `<< /Length ${streamStr.length} >>\nstream\n${streamStr}\nendstream`
    })
  })

  let pdfStr = '%PDF-1.4\n'
  const offsets = [0]
  objects.forEach((obj) => {
    offsets[obj.id] = pdfStr.length
    pdfStr += `${obj.id} 0 obj\n${obj.body}\nendobj\n`
  })

  const xrefOffset = pdfStr.length
  const totalObjCount = objects.length + 1
  pdfStr += `xref\n0 ${totalObjCount}\n`
  pdfStr += '0000000000 65535 f \n'
  for (let i = 1; i < totalObjCount; i++) {
    const offStr = String(offsets[i] || 0).padStart(10, '0')
    pdfStr += `${offStr} 00000 n \n`
  }
  pdfStr += `trailer\n<< /Size ${totalObjCount} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`

  const bytes = new Uint8Array(pdfStr.length)
  for (let i = 0; i < pdfStr.length; i++) {
    bytes[i] = pdfStr.charCodeAt(i) & 0xff
  }
  return bytes
}

/**
 * Downloads a real binary .pdf report file (application/pdf)
 */
export function exportToTextPdf(filename, title, period, businessName, summaryCards, columns, rows, extraOptions = {}) {
  const pdfBytes = buildRealPdfBytes({
    title: title || 'Business Report',
    period: period || 'All Time',
    businessName: businessName || 'ExBOS Enterprise',
    summaryCards: Array.isArray(summaryCards) ? summaryCards : [],
    columns: Array.isArray(columns) ? columns : [],
    rows: Array.isArray(rows) ? rows : [],
    metaLines: extraOptions.metaLines || [],
    footerLines: extraOptions.footerLines || []
  })

  const cleanName = String(filename || 'ExBOS_Report').replace(/\.(pdf|txt)$/i, '')
  const blob = new Blob([pdfBytes], { type: 'application/pdf' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.setAttribute('href', url)
  link.setAttribute('download', `${cleanName}.pdf`)
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
