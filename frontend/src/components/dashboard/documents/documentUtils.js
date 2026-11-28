/**
 * ExBOS Documents & Sharing Utility Library
 * Secure links, document generation, communication formatters, and default templates
 */
import { formatRWF } from '../../../utils/currencyWords'
import { exportToTextPdf } from '../reports/reportUtils'

export const DEFAULT_DOCUMENT_TEMPLATE = {
  businessName: 'Excellence BOS Enterprise',
  tagline: 'Professional Multi-Architecture SME System',
  logo: '',
  email: 'billing@exbosbusiness.rw',
  phone: '+250 788 000 000',
  address: 'KG 11 Ave, Nyarugenge Commercial Hub, Kigali, Rwanda',
  taxId: 'TIN-109283741',
  headerNote: 'Official Business Document · Excellence BOS Verified',
  footerNote: 'Thank you for your business. Payment is due according to agreed credit terms. Goods once sold in good condition are subject to standard warranty.',
  paymentInstructions: 'Bank of Kigali (BK): 00040-0694820-22 | MTN MoMo Business: *182*8*1*880099# | Airtel Money: 0730000000',
  signatoryName: 'Jean-Claude Nshuti',
  signatoryTitle: 'Managing Director & Authorized Signatory'
}

/**
 * Generate a live public view link pointing to this ExBOS origin (/d/:docId)
 */
export function generateSecureLink(docId) {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://exbos.pages.dev'
  return `${origin}/d/${encodeURIComponent(docId || 'DOC')}`
}

/**
 * Format WhatsApp message with document details and secure access link
 */
export function formatWhatsAppMessage(doc, businessInfo, secureLink) {
  const type = doc.type || 'Document'
  const recipient = doc.recipientName || 'Valued Partner'
  const bName = businessInfo?.businessName || 'ExBOS Business'
  const amountStr = formatRWF(doc.amount || 0)
  const balanceStr = doc.outstandingAmount > 0 ? formatRWF(doc.outstandingAmount) : '0 RWF'

  let text = `Hello *${recipient}*,\n\n`
  text += `Here is your official *${type} (${doc.id})* from *${bName}*.\n\n`
  text += `• *Document*: ${type} #${doc.id}\n`
  text += `• *Total Amount*: ${amountStr}\n`

  if (doc.outstandingAmount > 0) {
    text += `• *Outstanding Balance*: ${balanceStr}\n`
    if (doc.dueDate) text += `• *Due Date*: ${doc.dueDate}\n`
  }

  text += `\nView, verify, or download your official document here:\n${secureLink}\n\n`
  text += `_Payment Instructions:_ ${businessInfo?.paymentInstructions || 'Direct Cash / MTN MoMo Business / Bank Transfer'}\n\n`
  text += `Thank you for partnering with *${bName}*.`

  return text
}

/**
 * Format Payment Reminder message for unpaid invoices
 */
export function formatPaymentReminderMessage(invoice, businessInfo, secureLink) {
  const recipient = invoice.recipientName || 'Valued Customer'
  const bName = businessInfo?.businessName || 'ExBOS Business'
  const outstandingStr = formatRWF(invoice.outstandingAmount || invoice.amount || 0)

  let text = `*PAYMENT REMINDER — ${bName.toUpperCase()}*\n\n`
  text += `Dear *${recipient}*,\n\n`
  text += `This is a friendly reminder regarding unpaid *Invoice #${invoice.id}*.\n\n`
  text += `• *Invoice ID*: ${invoice.id}\n`
  text += `• *Outstanding Balance*: *${outstandingStr}*\n`
  if (invoice.dueDate) text += `• *Payment Due Date*: ${invoice.dueDate}\n`

  text += `\nView invoice statement online:\n${secureLink}\n\n`
  text += `_Payment Channels:_ ${businessInfo?.paymentInstructions || 'MTN MoMo Business / Bank Transfer'}\n\n`
  text += `If payment has already been sent, please kindly ignore this reminder.\n\n`
  text += `Best regards,\n*${bName}*`

  return text
}

/**
 * Download official business document (Invoice, Receipt, Quotation, Statement) as a real binary .pdf file
 */
export function downloadDocumentFile(doc, template = DEFAULT_DOCUMENT_TEMPLATE) {
  const bName = template.businessName || 'EXCELLENCE BOS ENTERPRISE'
  const docType = doc.type || 'Official Document'
  const docDate = doc.date || new Date().toISOString().slice(0, 10)
  const items =
    doc.items && doc.items.length > 0
      ? doc.items
      : [
          {
            name: doc.title || 'Standard Commercial Order',
            quantity: 1,
            unit: 'pcs',
            unitPrice: doc.amount || 0,
            total: doc.amount || 0
          }
        ]

  const metaLines = [
    `Document #: ${doc.id || 'DOC-001'}   |   Type: ${docType}   |   Date: ${docDate}   |   Status: ${doc.status || 'Active'}`,
    `Recipient: ${doc.recipientName || 'Customer / Partner'}${doc.recipientPhone ? ` (${doc.recipientPhone})` : ''}${doc.recipientEmail ? ` · ${doc.recipientEmail}` : ''}`,
    `Company Address: ${template.address || 'Kigali, Rwanda'}   |   Phone: ${template.phone || 'N/A'}   |   TIN: ${template.taxId || 'N/A'}`
  ]
  if (doc.dueDate || doc.validUntil) {
    metaLines.push(`Due / Valid Until: ${doc.dueDate || doc.validUntil}`)
  }

  const summaryCards = [
    { title: 'Total Amount', value: formatRWF(doc.amount || 0, false) }
  ]
  if (doc.paidAmount !== undefined) {
    summaryCards.push({ title: 'Amount Paid', value: formatRWF(doc.paidAmount || 0, false) })
    summaryCards.push({ title: 'Outstanding Balance', value: formatRWF(doc.outstandingAmount || 0, false) })
  }

  const columns = [
    { header: 'Item Description', accessor: (r) => r.name || r.product || 'Item' },
    { header: 'Qty & Unit', accessor: (r) => `${r.quantity || 1} ${r.unit || 'pcs'}` },
    { header: 'Unit Price (RWF)', accessor: (r) => formatRWF(r.unitPrice || 0, false) },
    { header: 'Line Total (RWF)', accessor: (r) => formatRWF(r.total || (Number(r.quantity || 1) * Number(r.unitPrice || 0)), false) }
  ]

  const footerLines = [
    `Payment Instructions: ${template.paymentInstructions || 'Direct Cash / Bank / MoMo'}`,
    `Authorized Signatory: ${template.signatoryName || 'Authorized Signatory'} - ${template.signatoryTitle || 'Management'}`,
    template.footerNote || 'Thank you for your business.'
  ]
  if (doc.notes) {
    footerLines.unshift(`Notes: ${doc.notes}`)
  }

  const safeFileName = `${doc.id || 'DOC'}_${docType.replace(/\s+/g, '_')}`
  exportToTextPdf(safeFileName, `${docType} #${doc.id || ''}`, docDate, bName, summaryCards, columns, items, {
    metaLines,
    footerLines
  })
}

