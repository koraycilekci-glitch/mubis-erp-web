'use strict'

function manuelGirisFormunuTani() {
  if (location.origin !== 'https://dijital.gib.gov.tr' || !/^\/portal\/login\/?$/.test(location.pathname)) return null
  const gorunur = element => element && !element.disabled && !element.readOnly && element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
  const formlar = [...document.querySelectorAll('form#loginForm')].filter(gorunur)
  if (formlar.length !== 1) return null
  const form = formlar[0]
  const hedefGuvenli = (hedef, target) => {
    try { return new URL(hedef || location.href, location.href).origin === 'https://dijital.gib.gov.tr' && (!target || target.toLowerCase() === '_self') } catch { return false }
  }
  if (!hedefGuvenli(form.getAttribute('action'), form.getAttribute('target'))) return null
  const kullanicilar = [...form.querySelectorAll('input#userid[name="userid"][type="text"]')].filter(gorunur)
  const parolalar = [...form.querySelectorAll('input#sifre[name="sifre"][type="password"]')].filter(gorunur)
  const kodlar = [...form.querySelectorAll('input#dk[name="dk"][type="text"]')].filter(gorunur)
  const dugmeler = [...form.querySelectorAll('button[type="submit"], input[type="submit"]')].filter(gorunur)
  const resimler = [...form.querySelectorAll('img[alt="captchaImg"]')].filter(gorunur)
  const alanlar = [...form.querySelectorAll('input')].filter(gorunur).filter(element => ['text', 'number', 'tel', 'password'].includes(element.type))
  if (kullanicilar.length !== 1 || parolalar.length !== 1 || kodlar.length !== 1 || dugmeler.length !== 1 || resimler.length !== 1 || alanlar.length !== 3 || !hedefGuvenli(dugmeler[0].getAttribute('formaction'), dugmeler[0].getAttribute('formtarget'))) return null
  const resim = resimler[0]
  if (!resim.complete || !resim.naturalWidth || !resim.naturalHeight || !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(resim.getAttribute('src') || '') || (resim.getAttribute('src') || '').length > 300000) return null
  const metin = String(dugmeler[0].innerText || dugmeler[0].value || '').trim().toLocaleLowerCase('tr').replace(/\s+/g, ' ')
  return metin === 'giriş yap' ? { form, kullanici: kullanicilar[0], parola: parolalar[0], kod: kodlar[0], resim, dugme: dugmeler[0] } : null
}

async function kullaniciDogrulamasiIste({ dogrulamaIste, gorsel, timeoutMs, signal }) {
  const controller = new AbortController()
  let timer
  let iptal
  try {
    const sonaErdi = new Promise((resolve, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error('Doğrulama süresi doldu.')) }, timeoutMs)
      if (signal) {
        iptal = () => { controller.abort(); reject(new Error('Doğrulama durduruldu.')) }
        if (signal.aborted) iptal()
        else signal.addEventListener('abort', iptal, { once: true })
      }
    })
    const kod = await Promise.race([Promise.resolve().then(() => {
      if (controller.signal.aborted) throw new Error('Doğrulama durduruldu.')
      return dogrulamaIste({ gorsel, signal: controller.signal })
    }), sonaErdi])
    if (controller.signal.aborted || typeof kod !== 'string' || !/^[A-Za-z0-9]{1,32}$/.test(kod)) throw new Error('Doğrulama kodu geçersiz.')
    return kod
  } finally {
    clearTimeout(timer)
    if (signal && iptal) signal.removeEventListener('abort', iptal)
    controller.abort()
  }
}

async function ehacizDvsManuelGirisYap({ page, kullanici, parola, dogrulamaIste, signal, timeoutMs = 120000 }) {
  if (!page || typeof kullanici !== 'string' || !kullanici.trim() || typeof parola !== 'string' || !parola || typeof dogrulamaIste !== 'function' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 300000 || (signal && (typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function'))) throw new Error('Güvenli kullanıcı doğrulaması hazır değil.')
  let handle
  let resimHandle
  let gorsel
  let kod
  try {
    handle = await page.waitForFunction(manuelGirisFormunuTani, { timeout: 20000 })
    resimHandle = await handle.getProperty('resim')
    const resim = resimHandle.asElement()
    if (!resim) throw new Error('Doğrulama görseli yok.')
    const kaynak = await resim.evaluate(element => {
      const boyut = element.getBoundingClientRect()
      if (location.origin !== 'https://dijital.gib.gov.tr' || !/^\/portal\/login\/?$/.test(location.pathname) || !element.isConnected || element.closest('form#loginForm') !== document.querySelector('form#loginForm') || boyut.width < 1 || boyut.height < 1 || boyut.width > 600 || boyut.height > 200) return null
      return element.getAttribute('src')
    })
    if (!kaynak) throw new Error('Doğrulama görseli doğrulanamadı.')
    gorsel = Buffer.from(await resim.screenshot({ type: 'png' }))
    if (await resim.evaluate((element, onceki) => element.isConnected && location.origin === 'https://dijital.gib.gov.tr' && /^\/portal\/login\/?$/.test(location.pathname) && element.getAttribute('src') === onceki, kaynak) !== true) throw new Error('Doğrulama görseli değişti.')
    if (!gorsel.length || gorsel.length > 300000) throw new Error('Doğrulama görseli geçersiz.')
    kod = await kullaniciDogrulamasiIste({ dogrulamaIste, gorsel, timeoutMs, signal })
    if (signal?.aborted) throw new Error('Doğrulama durduruldu.')
    const dolduruldu = await handle.evaluate((alanlar, bilgiler) => {
      if (location.origin !== 'https://dijital.gib.gov.tr' || !/^\/portal\/login\/?$/.test(location.pathname) || !alanlar || alanlar.form !== document.querySelector('form#loginForm')) return false
      const { form, kullanici, parola, kod, resim, dugme } = alanlar
      if (![kullanici, parola, kod, resim, dugme].every(element => form.contains(element))) return false
      const gorunur = element => element && !element.disabled && !element.readOnly && element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
      if (![form, kullanici, parola, kod, resim, dugme].every(gorunur) || resim.getAttribute('src') !== bilgiler.kaynak || !resim.complete || !resim.naturalWidth || !resim.naturalHeight) return false
      const hedefGuvenli = (hedef, target) => {
        try { return new URL(hedef || location.href, location.href).origin === 'https://dijital.gib.gov.tr' && (!target || target.toLowerCase() === '_self') } catch { return false }
      }
      if (!hedefGuvenli(form.getAttribute('action'), form.getAttribute('target')) || !hedefGuvenli(dugme.getAttribute('formaction'), dugme.getAttribute('formtarget'))) return false
      if (document.querySelectorAll('form#loginForm').length !== 1 || form.querySelectorAll('img[alt="captchaImg"]').length !== 1 || [...form.querySelectorAll('input')].filter(element => gorunur(element) && ['text', 'number', 'tel', 'password'].includes(element.type)).some(element => ![kullanici, parola, kod].includes(element))) return false
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
      if (!setter) return false
      for (const [alan, deger] of [[kullanici, bilgiler.kullanici], [parola, bilgiler.parola], [kod, bilgiler.kod]]) {
        setter.call(alan, deger)
        alan.dispatchEvent(new Event('input', { bubbles: true }))
        alan.dispatchEvent(new Event('change', { bubbles: true }))
      }
      if (location.origin !== 'https://dijital.gib.gov.tr' || !/^\/portal\/login\/?$/.test(location.pathname) || form !== document.querySelector('form#loginForm') || ![kullanici, parola, kod, resim, dugme].every(element => form.contains(element) && gorunur(element)) || kullanici.value !== bilgiler.kullanici || parola.value !== bilgiler.parola || kod.value !== bilgiler.kod || resim.getAttribute('src') !== bilgiler.kaynak || !hedefGuvenli(form.getAttribute('action'), form.getAttribute('target')) || !hedefGuvenli(dugme.getAttribute('formaction'), dugme.getAttribute('formtarget')) || [...form.querySelectorAll('input')].filter(element => gorunur(element) && ['text', 'number', 'tel', 'password'].includes(element.type)).some(element => ![kullanici, parola, kod].includes(element))) return false
      dugme.click()
      return true
    }, { kullanici: kullanici.trim(), parola, kod, kaynak })
    kod = null
    if (!dolduruldu || signal?.aborted) throw new Error('DVS giriş formu değişti.')
    const sonuc = await page.waitForFunction(() => {
      if (location.origin !== 'https://dijital.gib.gov.tr' || !/^\/portal\/(?!login(?:\/|$))/.test(location.pathname)) return false
      return ![...document.querySelectorAll('input[type="password"]')].some(element => element.getClientRects().length > 0)
    }, { timeout: 30000 })
    await sonuc.dispose()
  } catch {
    throw new Error('DVS kullanıcı doğrulaması tamamlanamadı; kodu ve oturumu yeniden kontrol edin.')
  } finally {
    kod = null
    if (gorsel) gorsel.fill(0)
    if (resimHandle) await resimHandle.dispose().catch(() => {})
    if (handle) await handle.dispose().catch(() => {})
  }
}

module.exports = { manuelGirisFormunuTani, ehacizDvsManuelGirisYap }
