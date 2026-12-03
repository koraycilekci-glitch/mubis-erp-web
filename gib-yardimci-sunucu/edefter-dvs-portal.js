'use strict'

function dvsEdefterGecis() {
  if (location.origin !== 'https://dijital.gib.gov.tr') throw new Error('DVS sayfası doğrulanamadı.')
  const temizle = value => String(value || '').replace(/\s+/g, ' ').trim()
  const katla = value => temizle(value).toLocaleLowerCase('tr-TR')
  const gorunur = element => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden'
  const elemanlar = secici => Array.from(document.querySelectorAll(secici)).filter(gorunur)
  const metin = element => temizle(element.innerText || element.textContent)
  const govde = temizle(document.body?.innerText)
  const tam = (element, deger) => katla(metin(element)) === katla(deger)
  // 2.8.357: DVS girisinden sonra "cep telefonu numarası güncelleme" ara
  // ekrani cikabiliyor (telefon-no-guncelle). Bu ekran gecmeden e-Defter
  // gecisi yapilamiyor.
  // 2.8.360: "VAZGEÇ" (type=reset) tiklamasi ekrani kapatmiyordu — MUI formu
  // reset edip kaliyor. Dogru yol: varsayili secili "Mevcut cep telefonu
  // numaram ile devam etmek istiyorum" radyosu ile #submit (ONAYLA).
  if (/cep telefonu/i.test(govde) && /devam etmek istiyorum|güncellemek istiyorum/i.test(govde)) {
    // 2.8.365: Ayni ekranda IKI telefon diyalogu (giris + yeni numara) ayni
    // id'lerle render ediliyor. Yanlis (kapali) olanin dugmesine basildigi icin
    // hicbir sey olmuyordu (agda istek yok). Bu yuzden yalnizca GERCEKTEN
    // tiklanabilir (merkezi elementFromPoint ile kendine/kendi cocuguna denk
    // gelen) oge secilir; olmazsa hicbir sey yapilmaz.
    // 2.8.389: BAZI mükelleflerde (ör. AHMET ATEŞ) ONAYLA/VAZGEÇ tıklamaları
    // MUI formunu ilerletmiyor; ekran kapanmıyor ve iş 40 sn sonra düşüyordu.
    // Artık birkaç denemeden sonra ANLAŞILIR bir hatayla erken çıkılır:
    // web arayüzü bu mükellefi ATLAR ve diğerlerine devam eder.
    const denemeNo = (window.__mubisTelDeneme || 0) + 1
    window.__mubisTelDeneme = denemeNo
    const gercekTiklanabilir = (desen) => elemanlar('button,a,[role="button"],input[type="button"],input[type="submit"]')
      .filter(element => !element.disabled && desen.test(katla(metin(element))))
      .filter(element => {
        const r = element.getBoundingClientRect()
        if (r.width < 4 || r.height < 4) return false
        const hedef = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
        return !!hedef && (hedef === element || element.contains(hedef))
      })
    if (denemeNo >= 4) {
      window.__mubisTelDeneme = 0
      throw new Error('Dijital Vergi Dairesi telefon güncelleme uyarısı geçilemedi; mükellef atlandı.')
    }
    // mevcut numara ile devam et (varsayilan) — degilse sec
    try {
      const mevcut = Array.from(document.querySelectorAll('input[type="radio"]'))
        .find(element => /mevcuttel/i.test(String(element.value || '')))
      if (mevcut && !mevcut.checked) mevcut.click()
    } catch { /* yoksay */ }
    if (denemeNo <= 2) {
      const onaylar = gercekTiklanabilir(/^onayla$/)
      if (onaylar.length >= 1) {
        try { onaylar[0].setAttribute('data-mubis-tik', '1') } catch { /* yoksay */ }
        return 'telefon-gonderildi'
      }
    }
    const vazgec = gercekTiklanabilir(/^vaz\s*ge[cç]$/)
    if (vazgec.length >= 1) {
      try { vazgec[0].setAttribute('data-mubis-tik', '1') } catch { /* yoksay */ }
      return 'telefon-atlandi'
    }
    return 'bekleniyor'
  }
  if (govde.includes('Yönlendirmeyi Onaylıyor Musunuz?') && govde.includes('e-Defter uygulamasına geçiş yapmak üzeresiniz.')) {
    const onaylar = elemanlar('a,button,[role="button"]').filter(element => tam(element, 'ONAYLA') && !element.disabled)
    if (onaylar.length !== 1) throw new Error('e-Defter geçiş onayı tekil doğrulanamadı.')
    try { onaylar[0].setAttribute('data-mubis-tik', '1') } catch { /* yoksay */ }
    return 'onaylandi'
  }
  const yapraklar = deger => elemanlar('*').filter(element => tam(element, deger) && !element.disabled && !Array.from(element.children || []).some(cocuk => tam(cocuk, deger)))
  // 2.8.353: "e-Defter" karti bazen tam metin yerine "e-Defter" + alt aciklama
  // veya farkli yazimla geliyor. Once tam esleme, olmazsa "icerir" eslemesi.
  let baglantilar = yapraklar('e-Defter').filter(element => {
    const rect = element.getBoundingClientRect()
    const hedef = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    return hedef && (hedef === element || element.contains(hedef))
  })
  if (!baglantilar.length) {
    const icerenler = elemanlar('a,button,[role="button"],div,span,h3,h4,li').filter(element => {
      const t = katla(metin(element))
      if (!t.includes('e-defter')) return false
      if (t.length > 120) return false
      if (element.disabled) return false
      const rect = element.getBoundingClientRect()
      if (!rect.width || !rect.height) return false
      const hedef = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      if (!hedef || !(hedef === element || element.contains(hedef))) return false
      // en icteki (en kisa metinli) oge
      return !Array.from(element.children || []).some(cocuk => katla(metin(cocuk)).includes('e-defter'))
    })
    baglantilar = icerenler.slice(0, 1)
  }
  if (baglantilar.length > 1) throw new Error('e-Defter geçiş bağlantısı tekil doğrulanamadı.')
  if (baglantilar.length === 1) {
    try { baglantilar[0].setAttribute('data-mubis-tik', '1') } catch { /* yoksay */ }
    return 'gecis-baslatildi'
  }
  if (govde.includes('Geçiş Yapılabilecek Uygulamalar')) {
    // "Hepsini gör" yazimi degisebiliyor -> icerir eslemesi
    const tamaminiGor = yapraklar('Hepsini gör').length ? yapraklar('Hepsini gör')
      : elemanlar('a,button,[role="button"]').filter(element => katla(metin(element)).includes('hepsini') && !element.disabled).slice(0, 1)
    if (tamaminiGor.length > 1) throw new Error('DVS uygulama listesi tekil doğrulanamadı.')
    if (tamaminiGor.length === 1) {
      try { tamaminiGor[0].setAttribute('data-mubis-tik', '1') } catch { /* yoksay */ }
      return 'uygulamalar-acildi'
    }
  }
  return 'bekleniyor'
}

function edefterProfilOku() {
  if (location.origin !== 'https://edefter.gib.gov.tr' || location.pathname !== '/default/user-profile') throw new Error('e-Defter profil sayfası doğrulanamadı.')
  const temizle = value => String(value || '').replace(/\s+/g, ' ').trim()
  const gorunur = element => element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden'
  const etiketler = Array.from(document.querySelectorAll('label')).filter(gorunur)
  const alan = ad => {
    const eslesenler = etiketler.filter(element => temizle(element.innerText) === ad)
    if (eslesenler.length !== 1) throw new Error('e-Defter profil alanı tekil doğrulanamadı.')
    const etiket = eslesenler[0]
    const adaylar = etiket.control ? [etiket.control] : etiket.htmlFor ? [document.getElementById(etiket.htmlFor)] : Array.from(etiket.parentElement.querySelectorAll('input,select,[role="combobox"]'))
    const tekil = [...new Set(adaylar.filter(Boolean))]
    if (tekil.length !== 1) throw new Error('e-Defter profil alanı okunamadı.')
    return tekil[0]
  }
  const kimlikAlani = document.getElementById('tcknVkn') || alan('VKN/TCKN')
  const tercihEtiketleri = etiketler.filter(element => temizle(element.innerText) === 'Paket Yükleme Dönem Tercihi')
  if (tercihEtiketleri.length !== 1) throw new Error('e-Defter dönem tercihi tekil doğrulanamadı.')
  let secim = null
  let parent = tercihEtiketleri[0].parentElement
  for (let indeks = 0; parent && indeks < 4; indeks++, parent = parent.parentElement) {
    const listeler = Array.from(parent.querySelectorAll('p-dropdown'))
    if (listeler.length > 1) break
    if (listeler.length === 1) { secim = listeler[0].querySelector('.p-dropdown-label'); break }
  }
  secim ||= alan('Paket Yükleme Dönem Tercihi')
  const value = secim.tagName === 'SELECT' ? secim.selectedOptions?.[0]?.text : secim.value || secim.innerText
  return { identity: temizle(kimlikAlani.value || kimlikAlani.innerText), value: temizle(value) }
}

module.exports = { dvsEdefterGecis, edefterProfilOku }
