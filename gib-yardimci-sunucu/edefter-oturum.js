'use strict'

const { dvsEdefterGecis, edefterProfilOku } = require('./edefter-dvs-portal')
const { edefterPaketSurucusu } = require('./edefter-paket-surucusu')

function edefterOturumuOlustur({ context, dvsGirisYap, iptalKontrol = () => false, bekle = ms => new Promise(resolve => setTimeout(resolve, ms)) }) {
  if (!context || typeof context.newPage !== 'function' || typeof context.pages !== 'function' || typeof dvsGirisYap !== 'function' || typeof iptalKontrol !== 'function') throw new Error('DVS oturum sürücüsü doğrulanamadı.')
  let dvsSayfasi = null
  let defterSayfasi = null
  let kimlik = ''
  const kontrol = () => { if (iptalKontrol()) throw new Error('e-Defter sorgusu durduruldu.') }
  const defterKaynakli = sayfa => {
    try { return new URL(sayfa.url()).origin === 'https://edefter.gib.gov.tr' } catch { return false }
  }
  const adresiAc = async yol => {
    kontrol()
    if (!defterSayfasi || !defterKaynakli(defterSayfasi)) throw new Error('e-Defter oturumu doğrulanamadı.')
    await defterSayfasi.goto(`https://edefter.gib.gov.tr${yol}`, { waitUntil: 'domcontentloaded', timeout: 30000 })
    kontrol()
    const adres = new URL(defterSayfasi.url())
    if (adres.origin !== 'https://edefter.gib.gov.tr' || adres.pathname !== yol) throw new Error('e-Defter sayfasına geçiş doğrulanamadı.')
  }
  return {
    async girisYap() {
      kontrol()
      dvsSayfasi = await context.newPage()
      // 2.8.361: telefon guncelleme ekrani gecmezse nedenini gormek icin
      // DVS cagrilarinin hatalarini logla.
      try {
        dvsSayfasi.on('response', (r) => {
          try {
            const u = r.url() || ''
            if (!/gib\.gov\.tr/.test(u)) return
            const m = r.request().method()
            if (r.status() >= 400 || (m === 'POST' && /apigateway|telefon|phone/i.test(u))) {
              console.log('[edefter-dvs] HTTP', r.status(), m, u.slice(0, 130))
            }
          } catch { /* yoksay */ }
        })
        dvsSayfasi.on('requestfailed', (r) => {
          try {
            const u = r.url() || ''
            if (/gib\.gov\.tr/.test(u)) console.log('[edefter-dvs] istek hatasi', (r.failure() || {}).errorText || '?', u.slice(0, 130))
          } catch { /* yoksay */ }
        })
      } catch { /* yoksay */ }
      await dvsSayfasi.goto('https://dijital.gib.gov.tr/portal/login', { waitUntil: 'domcontentloaded', timeout: 30000 })
      kontrol()
      kimlik = String(await dvsGirisYap(dvsSayfasi) || '').trim()
      if (!/^\d{10,11}$/.test(kimlik)) throw new Error('DVS mükellef kimliği doğrulanamadı.')
      let gecisBekliyor = 0
      let sonTani = 0
      let telefonDeneme = 0
      for (let deneme = 0; deneme < 80; deneme++) {
        kontrol()
        const defterSayfalari = (await context.pages()).filter(defterKaynakli)
        if (defterSayfalari.length > 1) throw new Error('e-Defter oturumu tekil doğrulanamadı.')
        if (defterSayfalari.length === 1) {
          defterSayfasi = defterSayfalari[0]
          // 2.8.367: DVS -> e-Defter gecisinde oturum aktarimi (SSO) sayfa
          // acilir ACILMAZ tamamlanmiyor; erken navigasyon oturumu bozup
          // uygulamayi /global/login (Akıllı Kart/Şifre) ekranina dusuruyordu.
          // Ornek masaustu program da once "session-ready" bekliyor:
          // sifre alani YOK + "Bilgi Guncelle" baglantisi VAR.
          let oturumHazir = false
          for (let deneme = 0; deneme < 60; deneme++) {
            oturumHazir = await defterSayfasi.evaluate(() => {
              const gorunur = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
              const sifreVar = Array.from(document.querySelectorAll('input[type="password"]')).some(gorunur)
              const metin = el => String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim()
              const bilgiGuncelle = Array.from(document.querySelectorAll('a,button,[role="button"]')).some(el => gorunur(el) && metin(el) === 'Bilgi Güncelle')
              return !sifreVar && bilgiGuncelle
            }).catch(() => false)
            if (oturumHazir) break
            if (deneme % 10 === 0) console.log('[e-Defter oturum] aktarim bekleniyor', deneme, defterSayfasi.url())
            await bekle(1000)
          }
          if (!oturumHazir) {
            // TANI: oturum neden hazirlanamadi? (demo programin session-diagnostic'i gibi)
            try {
              const tani = await defterSayfasi.evaluate(() => ({
                path: location.pathname + location.search,
                title: document.title,
                sifreAlani: Array.from(document.querySelectorAll('input[type="password"]')).length,
                govdeBas: String(document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 400),
              })).catch(() => null)
              console.log('[e-Defter oturum tani]', JSON.stringify(tani))
            } catch { /* yoksay */ }
          }
          console.log('[e-Defter oturum] session-ready:', oturumHazir, defterSayfasi.url())
          return kimlik
        }
        let adres
        try { adres = new URL(dvsSayfasi.url()) } catch { throw new Error('DVS oturumu doğrulanamadı.') }
        if (adres.origin !== 'https://dijital.gib.gov.tr') throw new Error('DVS yönlendirmesi doğrulanamadı.')
        if (gecisBekliyor > 0) gecisBekliyor--
        else {
          const asama = await dvsSayfasi.evaluate(dvsEdefterGecis)
          // 2.8.358: DVS (Angular) JS click'i yok sayiyor — isaretlenen ogeye
          // GERCEK fare tiklamasi yapilir; tiklanamazsa JS click'e dusulur.
          if (asama && asama !== 'bekleniyor') {
            try {
              if (asama === 'telefon-gonderildi') {
                // 2.8.363: MUI formu JS click/requestSubmit ile ilerlemiyor.
                // Isaretli dugmeye odaklanip GERCEK Enter tusu gonderilir
                // (MUI butonlari Enter ile aktive olur).
                const h = await dvsSayfasi.$('[data-mubis-tik="1"]')
                if (h) {
                  await h.focus().catch(() => {})
                  await dvsSayfasi.keyboard.press('Enter').catch(() => {})
                } else {
                  await dvsSayfasi.keyboard.press('Enter').catch(() => {})
                }
                console.log('[e-Defter gecis] adim: telefon-gonderildi (Enter)')
              } else {
                const h = await dvsSayfasi.$('[data-mubis-tik="1"]')
                if (h) {
                  await h.click().catch(async () => { await dvsSayfasi.evaluate(() => { const e = document.querySelector('[data-mubis-tik="1"]'); if (e) e.click() }) })
                  await dvsSayfasi.evaluate(() => { const e = document.querySelector('[data-mubis-tik="1"]'); if (e) e.removeAttribute('data-mubis-tik') }).catch(() => {})
                  console.log(`[e-Defter gecis] adim: ${asama} (gercek tiklama)`)
                } else console.log(`[e-Defter gecis] adim: ${asama} (isaret yok -> JS click yapildi)`)
              }
            } catch { /* yoksay */ }
            // 2.8.359: telefon ekrani tiklamalara ragmen kapanmiyorsa
            // ayrintili DOM dokumu al (radio/buton yapisi).
            if (asama === 'telefon-atlandi' || asama === 'telefon-onaylandi' || asama === 'telefon-gonderildi') {
              telefonDeneme += 1
              if (telefonDeneme === 3) {
                try {
                  const dokum = await dvsSayfasi.evaluate(() => {
                    const gor = (el) => el.getClientRects().length > 0
                    const bilgi = (el) => ({
                      tag: el.tagName,
                      tip: el.type || '',
                      ad: el.name || '',
                      id: el.id || '',
                      sinif: String(el.className || '').slice(0, 60),
                      metin: String(el.innerText || el.value || '').replace(/\s+/g, ' ').trim().slice(0, 40),
                      href: el.getAttribute && (el.getAttribute('href') || ''),
                      onclick: el.getAttribute && String(el.getAttribute('onclick') || '').slice(0, 60),
                      secili: el.checked === true,
                      devredisi: !!el.disabled,
                    })
                    return {
                      url: location.href,
                      radyolar: Array.from(document.querySelectorAll('input[type=radio]')).filter(gor).map(bilgi),
                      girdiler: Array.from(document.querySelectorAll('input')).filter(gor).map(bilgi),
                      hataMetinleri: Array.from(document.querySelectorAll('[class*="error" i],[class*="helper" i],[class*="MuiFormHelperText"],[role="alert"]')).filter(gor).map((el) => String(el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 120)).filter(Boolean).slice(0, 6),
                      butonlar: Array.from(document.querySelectorAll('button,a,[role="button"],input[type=button],input[type=submit]')).filter(gor).map(bilgi).slice(0, 12),
                      formlar: Array.from(document.querySelectorAll('form')).map((f) => ({ action: f.getAttribute('action') || '', method: f.method })),
                    }
                  }).catch(() => null)
                  console.log('[e-Defter telefon tani]', JSON.stringify(dokum))
                } catch { /* yoksay */ }
              }
            }
            gecisBekliyor = 3
          }
          else if (!sonTani || Date.now() - sonTani > 8000) {
            sonTani = Date.now()
            // 2.8.353: TANI — gecis bulunamazsa sayfada ne var?
            try {
              const dokum = await dvsSayfasi.evaluate(() => {
                const gorunur = (el) => el.getClientRects().length > 0
                const metin = (el) => String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim()
                return {
                  url: location.href,
                  govdeBas: String(document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 900),
                  tiklanabilir: Array.from(document.querySelectorAll('a,button,[role="button"]')).filter(gorunur).map(metin).filter(Boolean).slice(0, 30)
                }
              }).catch(() => null)
              console.log('[e-Defter gecis tani]', JSON.stringify(dokum))
            } catch { /* yoksay */ }
          }
        }
        await bekle(500)
      }
      throw new Error('DVS üzerinden e-Defter geçişi tamamlanmadı.')
    },
    async profilOku() {
      await adresiAc('/default/user-profile')
      // 2.8.366: profil okunamadinca nedenini gormek icin son hata + sayfa
      // dokumu biriktirilir (eski kod 40 denemeyi sessizce yutuyordu).
      let sonHata = ''
      let sonDokum = null
      let girisEkraniTiklandi = false
      for (let deneme = 0; deneme < 40; deneme++) {
        kontrol()
        try { return await defterSayfasi.evaluate(edefterProfilOku) } catch (hata) {
          sonHata = hata?.message || String(hata)
          // 2.8.366: DVS gecisi sonrasinda uygulama kendi giris ekranina
          // (/global/login) dusuyorsa "Dijital Vergi Dairesi ile giris" secenegi
          // tiklanir (ayni tarayici baglaminda DVS oturumu acik oldugu icin SSO).
          try {
            const adres = new URL(defterSayfasi.url())
            if (adres.pathname === '/global/login' && !girisEkraniTiklandi) {
              const tiklanabilir = await defterSayfasi.evaluate(() => {
                const gorunur = el => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden'
                const metin = el => String(el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim()
                const adaylar = Array.from(document.querySelectorAll('a,button,[role="button"],li,div,span'))
                  .filter(gorunur)
                  .filter(el => /dijital vergi dairesi|dijital vergi|dvd/i.test(metin(el)) && metin(el).length <= 60)
                // en icteki (en kisa metinli) oge
                const kok = adaylar.filter(el => !adaylar.some(diger => diger !== el && diger.contains(el)))
                return {
                  metinler: Array.from(document.querySelectorAll('a,button,[role="button"]')).filter(gorunur).map(metin).filter(Boolean).slice(0, 25),
                  eslesen: kok.slice(0, 3).map(el => ({ etiket: metin(el), tag: el.tagName })),
                  isaret: kok.length === 1 ? (kok[0].setAttribute('data-mubis-tik', '1'), true) : false,
                }
              })
              console.log('[e-Defter giris ekrani]', JSON.stringify(tiklanabilir))
              if (tiklanabilir.isaret) {
                girisEkraniTiklandi = true
                const h = await defterSayfasi.$('[data-mubis-tik="1"]')
                if (h) {
                  await h.click().catch(async () => { await defterSayfasi.evaluate(() => { const e = document.querySelector('[data-mubis-tik="1"]'); if (e) e.click() }) })
                  await defterSayfasi.evaluate(() => { const e = document.querySelector('[data-mubis-tik="1"]'); if (e) e.removeAttribute('data-mubis-tik') }).catch(() => {})
                  console.log('[e-Defter giris ekrani] Dijital Vergi Dairesi secenegi tiklandi')
                }
              }
            }
          } catch { /* yoksay */ }
          if (deneme === 0 || deneme === 39) {
            try {
              sonDokum = await defterSayfasi.evaluate(() => ({
                url: location.href,
                etiketler: Array.from(document.querySelectorAll('label'))
                  .filter(el => el.getClientRects().length > 0)
                  .map(el => String(el.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 20),
                govdeBas: String(document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 500),
              })).catch(() => null)
            } catch { /* yoksay */ }
            console.log('[e-Defter profil tani]', deneme, JSON.stringify({ hata: sonHata, ...(sonDokum || {}) }))
          }
          await bekle(500)
        }
      }
      const ek = sonDokum ? ` (sayfa: ${sonDokum.url}; etiketler: ${(sonDokum.etiketler || []).join(' | ').slice(0, 200)})` : ''
      throw new Error(`e-Defter profili okunamadı${sonHata ? `: ${sonHata}` : ''}${ek}`)
    },
    async paketSayfasiniAc(ledgerKimlik) {
      await adresiAc('/default/list-package')
      // 2.8.375: Paket listesi VKN ile gelir (profilde yazan kimlik). DVS
      // girisi ise TC ile olabilir; surucuye MUTLAKA cozumlenmis e-Defter
      // kimligi verilir, yoksa "kimlik uyusmuyor" diye sonuc reddediliyordu.
      return edefterPaketSurucusu({ page: defterSayfasi, kimlik: ledgerKimlik || kimlik, iptalKontrol, bekle })
    },
  }
}

module.exports = { edefterOturumuOlustur }
