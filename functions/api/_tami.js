const ORTAMLAR = {
  sandbox: {
    tokenUrl: 'https://sandbox-paymentapi.tami.com.tr/hosted/create-one-time-hosted-token',
    odemeUrl: 'https://sandbox-portal.tami.com.tr/hostedPaymentPage'
  },
  production: {
    tokenUrl: 'https://paymentapi.tami.com.tr/hosted/create-one-time-hosted-token',
    odemeUrl: 'https://portal.tami.com.tr/hostedPaymentPage'
  }
}

const GERI_DONUS_ADRESLERI = new Set([
  'mubiserp.com', 'www.mubiserp.com', 'mubiserp.com.tr', 'www.mubiserp.com.tr'
])

function geriDonusAdresi(value) {
  let adres
  try {
    adres = new URL(value)
  } catch {
    throw new Error('Geçerli bir ödeme dönüş adresi gerekli.')
  }
  if (adres.protocol !== 'https:' || adres.username || adres.password || adres.port ||
      !GERI_DONUS_ADRESLERI.has(adres.hostname) || adres.pathname !== '/api/tami-callback' ||
      adres.search || adres.hash) {
    throw new Error('Ödeme dönüş adresi izin verilen MUBİS adreslerinden biri olmalı.')
  }
  return adres.href
}

export async function yetkiBasligi(merchantNumber, terminalNumber, secretKey) {
  const mesaj = new TextEncoder().encode(`${merchantNumber}${terminalNumber}${secretKey}`)
  const ozet = new Uint8Array(await crypto.subtle.digest('SHA-256', mesaj))
  const hash = btoa(String.fromCharCode(...ozet))
  return `${merchantNumber}:${terminalNumber}:${hash}`
}

export async function tamiOrtakOdemeTokeni({ ortam, merchantNumber, terminalNumber, secretKey, amount, orderId, mobilePhoneNumber, callbackUrl, fetchFn = fetch }) {
  const ayar = Object.hasOwn(ORTAMLAR, ortam) ? ORTAMLAR[ortam] : null
  if (!ayar || !/^\d+$/.test(String(merchantNumber || '')) || !/^\d+$/.test(String(terminalNumber || '')) ||
      typeof secretKey !== 'string' || !secretKey.trim()) {
    throw new Error('Tami ortamı veya işyeri bilgileri eksik.')
  }
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 ||
      !Number.isSafeInteger(Math.round(amount * 100)) || Math.abs(amount * 100 - Math.round(amount * 100)) > 1e-7) {
    throw new Error('Ödeme tutarı pozitif ve en fazla iki ondalıklı olmalı.')
  }
  if (typeof orderId !== 'string' || !/^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,34}[A-Za-z0-9])$/.test(orderId) || /[-_]{2}/.test(orderId)) {
    throw new Error('Geçerli bir sipariş numarası gerekli.')
  }
  if (typeof mobilePhoneNumber !== 'string' || !/^905\d{9}$/.test(mobilePhoneNumber)) {
    throw new Error('Müşteri telefonu 905XXXXXXXXX biçiminde olmalı.')
  }
  const donus = geriDonusAdresi(callbackUrl)
  const yanit = await fetchFn(ayar.tokenUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'correlationId': crypto.randomUUID(),
      'PG-Auth-Token': await yetkiBasligi(merchantNumber, terminalNumber, secretKey)
    },
    body: JSON.stringify({ amount, orderId, successCallbackUrl: donus, failCallbackUrl: donus, mobilePhoneNumber }),
    signal: AbortSignal.timeout(15000)
  })
  if (!yanit.ok) throw new Error('Tami ödeme oturumu oluşturulamadı.')
  let veri
  try {
    veri = await yanit.json()
  } catch {
    throw new Error('Tami ödeme oturumu yanıtı okunamadı.')
  }
  if (typeof veri?.oneTimeToken !== 'string' || veri.oneTimeToken.length > 2048 ||
      !/^[A-Za-z0-9+/=_-]+$/.test(veri.oneTimeToken)) {
    throw new Error('Tami geçerli bir ödeme oturumu döndürmedi.')
  }
  const odeme = new URL(ayar.odemeUrl)
  odeme.searchParams.set('token', veri.oneTimeToken)
  return { paymentUrl: odeme.href }
}
