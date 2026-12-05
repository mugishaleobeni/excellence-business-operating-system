import { resolveApiBase } from './apiClient.js'

/**
 * Format standard scannable product information for any camera / QR code scanner
 */
export function formatProductQrData(product = {}, businessName = '') {
  if (!product) return 'ExBOS Product'

  const title = product.title || product.name || 'Unnamed Product'
  const sku = product.sku || product.barcode || 'N/A'
  const category =
    typeof product.category === 'object'
      ? product.category?.name || 'General'
      : product.category || 'General'
  const price =
    product.sellingPriceRWF !== undefined
      ? Number(product.sellingPriceRWF).toLocaleString()
      : product.amountRWF
        ? Number(product.amountRWF).toLocaleString()
        : '0'
  const cost =
    product.unitCostRWF !== undefined || product.purchasePriceRWF !== undefined
      ? Number(product.unitCostRWF ?? product.purchasePriceRWF).toLocaleString()
      : null
  const stock = product.quantity !== undefined ? product.quantity : product.currentStock || 0
  const unit = product.unit || 'units'
  const biz = businessName || product.businessName || 'ExBOS Rwanda'

  let text = `ExBOS PRODUCT VERIFIED\n`
  text += `Name: ${title}\n`
  text += `SKU: ${sku}\n`
  text += `Category: ${category}\n`
  text += `Price: ${price} RWF\n`
  if (cost) {
    text += `Unit Cost: ${cost} RWF\n`
  }
  text += `Stock: ${stock} ${unit}\n`
  text += `Business: ${biz}`

  return text
}

/**
 * Build URL to backend vector QR Code endpoint
 */
export function getQrCodeSvgUrl(text, boxSize = 8, border = 2) {
  const enc = encodeURIComponent(String(text || '').trim())
  return `${resolveApiBase()}/workspaces/qrcode?text=${enc}&box_size=${boxSize}&border=${border}&format=svg`
}

export function getQrCodePngUrl(text, boxSize = 8, border = 2) {
  const enc = encodeURIComponent(String(text || '').trim())
  return `${resolveApiBase()}/workspaces/qrcode?text=${enc}&box_size=${boxSize}&border=${border}&format=png`
}

