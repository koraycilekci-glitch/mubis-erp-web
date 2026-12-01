export function validateTamiPaymentLink(value) {
  let url
  try {
    url = new URL(String(value || '').trim())
  } catch {
    throw new Error('Geçerli bir Tami ödeme bağlantısı girin.')
  }
  const hostname = url.hostname.toLowerCase()
  if (url.protocol !== 'https:' || url.username || url.password || url.port ||
    (hostname !== 'tami.com.tr' && !hostname.endsWith('.tami.com.tr'))) {
    throw new Error('Bağlantı HTTPS ile başlayan bir tami.com.tr adresi olmalıdır.')
  }
  return url.href
}
