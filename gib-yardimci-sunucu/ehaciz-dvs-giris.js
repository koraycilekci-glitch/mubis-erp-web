'use strict'

class DvsDogrulamaGerekliHatasi extends Error {
  constructor() {
    super('DVS girişi doğrulanamadı: GİB doğrulama kodu istiyor; güvenli kullanıcı doğrulaması gerekiyor.')
    this.name = 'DvsDogrulamaGerekliHatasi'
  }
}

function dvsGirisFormunuTani() {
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
  const dugmeler = [...form.querySelectorAll('button[type="submit"], input[type="submit"]')].filter(gorunur)
  const digerAlanlar = [...form.querySelectorAll('input')].filter(gorunur).filter(element => !kullanicilar.includes(element) && !parolalar.includes(element) && ['text', 'number', 'tel', 'password'].includes(element.type))
  if (kullanicilar.length !== 1 || parolalar.length !== 1 || dugmeler.length !== 1 || digerAlanlar.length || !hedefGuvenli(dugmeler[0].getAttribute('formaction'), dugmeler[0].getAttribute('formtarget'))) return null
  const metin = String(dugmeler[0].innerText || dugmeler[0].value || '').trim().toLocaleLowerCase('tr').replace(/\s+/g, ' ')
  return metin === 'giriş yap' ? { form, kullanici: kullanicilar[0], parola: parolalar[0], dugme: dugmeler[0] } : null
}

async function ehacizDvsGirisYap({ page, kullanici, parola }) {
  if (!page || typeof kullanici !== 'string' || !kullanici.trim() || typeof parola !== 'string' || !parola) throw new Error('DVS giriş bilgileri veya tarayıcı hazır değil.')
  try {
    await page.waitForFunction(dvsGirisFormunuTani, { timeout: 20000 })
    const handle = await page.evaluateHandle(dvsGirisFormunuTani)
    try {
      const dolduruldu = await handle.evaluate((alanlar, bilgiler) => {
        if (location.origin !== 'https://dijital.gib.gov.tr' || !/^\/portal\/login\/?$/.test(location.pathname) || !alanlar || alanlar.form !== document.querySelector('form#loginForm')) return false
        if (!alanlar.form.contains(alanlar.kullanici) || !alanlar.form.contains(alanlar.parola) || !alanlar.form.contains(alanlar.dugme)) return false
        const hedefGuvenli = (hedef, target) => {
          try { return new URL(hedef || location.href, location.href).origin === 'https://dijital.gib.gov.tr' && (!target || target.toLowerCase() === '_self') } catch { return false }
        }
        if (!hedefGuvenli(alanlar.form.getAttribute('action'), alanlar.form.getAttribute('target')) || !hedefGuvenli(alanlar.dugme.getAttribute('formaction'), alanlar.dugme.getAttribute('formtarget'))) return false
        const gorunur = element => element && !element.disabled && !element.readOnly && element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible'
        if (![alanlar.kullanici, alanlar.parola, alanlar.dugme].every(gorunur)) return false
        if ([...alanlar.form.querySelectorAll('input')].some(element => gorunur(element) && element !== alanlar.kullanici && element !== alanlar.parola && ['text', 'number', 'tel', 'password'].includes(element.type))) return false
        const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
        if (!setter) return false
        for (const [alan, deger] of [[alanlar.kullanici, bilgiler.kullanici], [alanlar.parola, bilgiler.parola]]) {
          setter.call(alan, deger)
          alan.dispatchEvent(new Event('input', { bubbles: true }))
          alan.dispatchEvent(new Event('change', { bubbles: true }))
        }
        return alanlar.kullanici.value === bilgiler.kullanici && alanlar.parola.value === bilgiler.parola
      }, { kullanici: kullanici.trim(), parola })
      if (!dolduruldu) throw new Error('DVS giriş formu doğrulanamadı.')
      const dugmeHandle = await handle.getProperty('dugme')
      try {
        const dugme = dugmeHandle.asElement()
        if (!dugme) throw new Error('DVS giriş düğmesi doğrulanamadı.')
        await dugme.click()
      } finally {
        await dugmeHandle.dispose()
      }
    } finally {
      await handle.dispose()
    }
    await page.waitForFunction(() => {
      if (location.origin !== 'https://dijital.gib.gov.tr' || !/^\/portal\/(?!login(?:\/|$))/.test(location.pathname)) return false
      return ![...document.querySelectorAll('input[type="password"]')].some(element => element.getClientRects().length > 0)
    }, { timeout: 30000 })
  } catch {
    const kodGerekli = await page.evaluate(() => {
      if (location.origin !== 'https://dijital.gib.gov.tr' || !/^\/portal\/login\/?$/.test(location.pathname)) return false
      const alan = document.querySelector('form#loginForm input#dk[name="dk"]')
      return !!alan && !alan.disabled && !alan.readOnly && alan.getClientRects().length > 0 && getComputedStyle(alan).visibility === 'visible'
    }).catch(() => false)
    if (kodGerekli) throw new DvsDogrulamaGerekliHatasi()
    throw new Error('DVS girişi doğrulanamadı; ek doğrulama veya güncel giriş bilgileri gerekebilir.')
  }
}

module.exports = { DvsDogrulamaGerekliHatasi, dvsGirisFormunuTani, ehacizDvsGirisYap }
