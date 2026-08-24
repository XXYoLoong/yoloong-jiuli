export function normalizeQrPayload(payload = {}) {
  const ticket = String(payload.qrcode || payload.qr_code || '')
  const rawImage = String(
    payload.qrcode_img_content
    || payload.qrcodeImgContent
    || payload.qrcode_image_url
    || '',
  ).trim()

  if (rawImage.startsWith('http://') || rawImage.startsWith('https://')) {
    return { ticket, imageUrl: rawImage, imageBase64: '' }
  }

  if (rawImage.startsWith('data:image/')) {
    return { ticket, imageUrl: rawImage, imageBase64: '' }
  }

  if (rawImage) {
    return { ticket, imageUrl: '', imageBase64: rawImage.replace(/\s/g, '') }
  }

  if (ticket) {
    return {
      ticket,
      imageUrl: `https://liteapp.weixin.qq.com/q/7GiQu1?qrcode=${encodeURIComponent(ticket)}&bot_type=3`,
      imageBase64: '',
    }
  }

  return { ticket, imageUrl: '', imageBase64: '' }
}

export async function buildQrImageDataUrl(text, QRCode) {
  const value = String(text || '').trim()
  if (!value) return ''
  return QRCode.toDataURL(value, { errorCorrectionLevel: 'M', margin: 1, width: 280 })
}
