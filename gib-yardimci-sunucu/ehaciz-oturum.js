'use strict'

const { ehacizOzelTarayiciAc } = require('./ehaciz-ozel-tarayici')

function yonlendirmeHedefi(adim) {
  if (location.origin !== 'https://dijital.gib.gov.tr') return null
  const norm = metin => String(metin || '').toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ').trim()
  const gorunur = el => !el.disabled && el.getAttribute('aria-disabled') !== 'true' && !el.closest('[aria-hidden="true"], [inert]') && el.getClientRects().length && getComputedStyle(el).visibility === 'visible'
  const metin = el => norm(el.value || el.innerText || el.textContent)
  const kontroller = 'a, button, input[type="button"], input[type="submit"], [role="button"], [onclick]'
  const secici = `${kontroller}, div, span, p, li, label, h1, h2, h3, h4, h5, h6`
  const yapraklar = (alan, eslesir) => {
    const adaylar = Array.from(alan.querySelectorAll(secici)).filter(el => gorunur(el) && eslesir(metin(el)))
    return adaylar.filter(el => !adaylar.some(diger => diger !== el && el.contains(diger)))
  }
  const baslikMetni = adim === 'kart' ? 'gecis yapilabilecek uygulamalar' : 'yonlendirmeyi onayliyor musunuz'
  const hedefler = new Set()
  for (const baslik of yapraklar(document, deger => deger.replace(/[?:]$/, '') === baslikMetni)) {
    for (let alan = baslik.parentElement; alan && alan !== document.body; alan = alan.parentElement) {
      if (adim === 'onay' && !yapraklar(alan, deger => deger === 'iptal et').length) continue
      const adaylar = yapraklar(alan, deger => adim === 'onay' ? deger === 'onayla' : /^(?:www )?internet vergi dairesi$/.test(deger))
      for (const aday of adaylar) {
        let hedef = aday
        if (adim === 'kart') {
          while (hedef.parentElement && hedef.parentElement !== alan && /^(?:www )?internet vergi dairesi$/.test(metin(hedef.parentElement))) hedef = hedef.parentElement
        }
        const kontrol = hedef.closest(kontroller)
        hedefler.add(kontrol && alan.contains(kontrol) ? kontrol : hedef)
      }
      if (adaylar.length) break
    }
  }
  return hedefler.size === 1 ? [...hedefler][0] : null
}

function ehacizOturumuOlustur({ launch, executablePath, girisYap, kimlikOku, turAc, listeOku, detayOku, iptalKontrol = () => false, bekle = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  if (typeof launch !== 'function' || typeof executablePath !== 'string' || [girisYap, kimlikOku, turAc, listeOku, detayOku, iptalKontrol, bekle].some(islev => typeof islev !== 'function')) throw new Error('Yalıtılmış e-Haciz sürücüsü hazır değil.')
  let ozelTarayici = null
  let context = null
  let dvs = null
  let internet = null
  let seciliTur = null
  const kontrol = () => { if (iptalKontrol()) throw new Error('e-Haciz sorgusu durduruldu.') }
  const kaynakMi = (sayfa, origin) => {
    try { return new URL(sayfa.url()).origin === origin } catch { return false }
  }
  const dvsDogrula = () => {
    kontrol()
    if (!dvs || !kaynakMi(dvs, 'https://dijital.gib.gov.tr')) throw new Error('DVS oturumu doğrulanamadı.')
  }
  const internetDogrula = () => {
    kontrol()
    if (!internet || !kaynakMi(internet, 'https://intvrg.gib.gov.tr')) throw new Error('İnternet Vergi Dairesi oturumu doğrulanamadı.')
  }
  const tikla = async adim => {
    dvsDogrula()
    const adaylar = []
    for (const frame of dvs.frames()) {
      const handle = await frame.evaluateHandle(yonlendirmeHedefi, adim).catch(() => null)
      if (!handle) continue
      const element = handle.asElement()
      if (element) adaylar.push(handle)
      else await handle.dispose()
    }
    try {
      if (adaylar.length !== 1) return false
      await adaylar[0].asElement().click()
      return true
    } finally {
      await Promise.all(adaylar.map(handle => handle.dispose()))
    }
  }
  const hedefiBul = async () => {
    kontrol()
    const sayfalar = await context.pages()
    const hedefler = sayfalar.filter(sayfa => kaynakMi(sayfa, 'https://intvrg.gib.gov.tr') && (sayfa === dvs || sayfa.target().opener() === dvs.target()))
    if (hedefler.length > 1) throw new Error('İnternet Vergi Dairesi oturumu tekil doğrulanamadı.')
    return hedefler[0] || null
  }
  return {
    async baslat() {
      kontrol()
      if (context || ozelTarayici) throw new Error('e-Haciz oturumu zaten başlatıldı.')
      ozelTarayici = await ehacizOzelTarayiciAc({ launch, executablePath })
      const browser = ozelTarayici.browser
      const contextOlustur = browser.createBrowserContext || browser.createIncognitoBrowserContext
      context = await contextOlustur.call(browser)
      if (!context || typeof context.newPage !== 'function' || typeof context.pages !== 'function' || typeof context.close !== 'function') throw new Error('Yalıtılmış tarayıcı oturumu doğrulanamadı.')
      dvs = await context.newPage()
      await dvs.goto('https://dijital.gib.gov.tr/portal/login', { waitUntil: 'domcontentloaded', timeout: 30000 })
      dvsDogrula()
      await girisYap(dvs)
      dvsDogrula()
    },
    async kimlikOku(asama) {
      if (asama === 'dvs') dvsDogrula()
      else if (asama === 'internet') internetDogrula()
      else throw new Error('Oturum aşaması doğrulanamadı.')
      const deger = await kimlikOku({ sayfa: asama === 'dvs' ? dvs : internet, asama })
      if (asama === 'dvs') dvsDogrula()
      else internetDogrula()
      return deger
    },
    async internetVergiDairesiAc() {
      dvsDogrula()
      let kartTiklandi = false
      for (let deneme = 0; deneme < 40 && !kartTiklandi; deneme++) {
        kartTiklandi = await tikla('kart')
        if (!kartTiklandi) await bekle(300)
      }
      if (!kartTiklandi) throw new Error('İnternet Vergi Dairesi kartı doğrulanamadı.')
      let onaylandi = false
      for (let deneme = 0; deneme < 100; deneme++) {
        internet = await hedefiBul()
        if (internet) return
        dvsDogrula()
        if (!onaylandi) onaylandi = await tikla('onay')
        await bekle(300)
      }
      throw new Error('İnternet Vergi Dairesi yönlendirmesi doğrulanamadı.')
    },
    async turAc(tur) {
      internetDogrula()
      if (!['arac', 'banka'].includes(tur)) throw new Error('Geçersiz haciz türü.')
      seciliTur = null
      await turAc({ sayfa: internet, tur })
      internetDogrula()
      seciliTur = tur
    },
    async listeOku(tur) {
      internetDogrula()
      if (seciliTur !== tur) throw new Error('Haciz türü doğrulanamadı.')
      const sonuc = await listeOku({ sayfa: internet, tur })
      internetDogrula()
      return sonuc
    },
    async detayOku(tur, bildiriNo) {
      internetDogrula()
      if (seciliTur !== tur || !String(bildiriNo || '').trim()) throw new Error('Haciz bildirisi doğrulanamadı.')
      const sonuc = await detayOku({ sayfa: internet, tur, bildiriNo })
      internetDogrula()
      return sonuc
    },
    async kapat() {
      let hata = false
      if (context) {
        try { await context.close() } catch { hata = true }
      }
      if (ozelTarayici) {
        try { await ozelTarayici.kapat(); ozelTarayici = null } catch { hata = true }
      }
      context = null
      dvs = null
      internet = null
      seciliTur = null
      if (hata) throw new Error('e-Haciz oturumu güvenli biçimde kapatılamadı.')
    }
  }
}

module.exports = { ehacizOturumuOlustur, yonlendirmeHedefi }
