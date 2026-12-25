'use strict'

function gibMenuHedefi(adim) {
  if (location.origin !== 'https://intvrg.gib.gov.tr') return null
  const norm = metin => String(metin || '').trim().toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ')
  const gorunur = element => element && !element.disabled && element.getAttribute('aria-disabled') !== 'true' && !element.closest('[aria-hidden="true"], [inert]') && element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
  const adlar = { menu: 'e-haciz bildirileri sorgulama', arac: 'araclara uygulanan elektronik hacizler', banka: 'banka hesaplarina uygulanan elektronik hacizler' }
  if (!adlar[adim]) return null
  if (adim === 'menu' && ![...document.querySelectorAll('h1,h2,h3,h4,h5,h6,div,span')].some(element => gorunur(element) && norm(element.innerText) === 'mukellef islemleri')) return null
  const adaylar = [...document.querySelectorAll('a,button,[role="button"],[onclick]')].filter(element => gorunur(element) && norm(element.innerText || element.value || element.getAttribute('aria-label')) === adlar[adim])
  const yapraklar = adaylar.filter(element => !adaylar.some(diger => diger !== element && element.contains(diger)))
  return yapraklar.length === 1 ? yapraklar[0] : null
}

function gibListeGorunumu(tur) {
  if (location.origin !== 'https://intvrg.gib.gov.tr' || !['arac', 'banka'].includes(tur) || document.readyState !== 'complete') return null
  const norm = metin => String(metin || '').trim().toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ')
  const gorunur = element => element && !element.closest('[aria-hidden="true"], [inert]') && element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
  const baslik = tur === 'arac' ? 'araclara uygulanan elektronik hacizler' : 'banka hesaplarina uygulanan elektronik hacizler'
  if (![...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]')].some(element => gorunur(element) && norm(element.innerText) === baslik)) return null
  if ([...document.querySelectorAll('[aria-busy="true"], [role="progressbar"]')].some(gorunur)) return null
  const gereken = ['vergi dairesi adi', 'haciz bildirisi no', 'haciz bildirisi tutari (tl)', 'detay', ...(tur === 'banka' ? ['haciz durumu'] : [])]
  const tablolar = [...document.querySelectorAll('table')].filter(gorunur).map(tablo => ({ tablo, basliklar: [...tablo.querySelectorAll('thead th')].map(element => element.innerText.trim()) })).filter(({ basliklar }) => gereken.every(ad => basliklar.map(norm).filter(metin => metin === ad).length === 1))
  if (tablolar.length !== 1) return null
  const { tablo, basliklar } = tablolar[0]
  const sayaclar = [...new Set([...document.querySelectorAll('td,th,div,span,p')].filter(gorunur).map(element => element.innerText.trim().replace(/\s+/g, ' ')).filter(metin => /^toplam\s+\d+\s+kay[ıi]t(?:\s+bulunmaktad[ıi]r)?[.!]?$/i.test(metin)))]
  if (sayaclar.length !== 1) return null
  const detayIndeksi = basliklar.map(norm).indexOf('detay')
  const satirlar = [...tablo.querySelectorAll('tbody tr')].filter(gorunur).map(satir => {
    const hucreler = [...satir.querySelectorAll(':scope > td, :scope > th')]
    const detay = hucreler[detayIndeksi]
    const baglantilar = detay ? [...detay.querySelectorAll('a,button,[role="button"],[onclick]')].filter(element => gorunur(element) && norm(element.innerText || element.value || element.getAttribute('aria-label')) === 'detay') : []
    return { hucreler: hucreler.map(element => element.innerText.trim()), detayErisilebilir: baglantilar.length === 1 }
  })
  return { sayfaTamamlandi: true, baslik, sutunlar: basliklar, satirlar, sayacMetni: sayaclar[0], bosDogrulandi: false }
}

async function tekHedef(sayfa, eylem, deger) {
  const adaylar = []
  for (const frame of sayfa.frames()) {
    const handle = await frame.evaluateHandle(eylem, deger).catch(() => null)
    if (!handle) continue
    if (handle.asElement()) adaylar.push(handle)
    else await handle.dispose()
  }
  if (adaylar.length !== 1) {
    await Promise.all(adaylar.map(handle => handle.dispose()))
    return null
  }
  return adaylar[0]
}

async function ehacizTurAc({ sayfa, tur, bekle = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  if (!sayfa || !['arac', 'banka'].includes(tur)) throw new Error('Haciz menüsü doğrulanamadı.')
  let turHedefi = await tekHedef(sayfa, gibMenuHedefi, tur)
  if (!turHedefi) {
    const menu = await tekHedef(sayfa, gibMenuHedefi, 'menu')
    if (!menu) throw new Error('e-Haciz menüsü doğrulanamadı.')
    try { await menu.asElement().click() } finally { await menu.dispose() }
    for (let deneme = 0; deneme < 40 && !turHedefi; deneme++) {
      await bekle(250)
      turHedefi = await tekHedef(sayfa, gibMenuHedefi, tur)
    }
  }
  if (!turHedefi) throw new Error('Haciz türü menüsü doğrulanamadı.')
  try { await turHedefi.asElement().click() } finally { await turHedefi.dispose() }
}

async function ehacizListeOku({ sayfa, tur, bekle = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  if (!sayfa || !['arac', 'banka'].includes(tur)) throw new Error('Haciz listesi doğrulanamadı.')
  for (let deneme = 0; deneme < 80; deneme++) {
    const gorunumler = []
    for (const frame of sayfa.frames()) {
      const gorunum = await frame.evaluate(gibListeGorunumu, tur).catch(() => null)
      if (gorunum) gorunumler.push(gorunum)
    }
    if (gorunumler.length === 1) return gorunumler[0]
    if (gorunumler.length > 1) throw new Error('Haciz listesi tekil doğrulanamadı.')
    await bekle(250)
  }
  throw new Error('Haciz listesi doğrulanamadı.')
}

module.exports = { gibMenuHedefi, gibListeGorunumu, ehacizTurAc, ehacizListeOku }
