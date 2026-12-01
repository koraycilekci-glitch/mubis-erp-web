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
  if (govde.includes('Yönlendirmeyi Onaylıyor Musunuz?') && govde.includes('e-Defter uygulamasına geçiş yapmak üzeresiniz.')) {
    const onaylar = elemanlar('a,button,[role="button"]').filter(element => tam(element, 'ONAYLA') && !element.disabled)
    if (onaylar.length !== 1) throw new Error('e-Defter geçiş onayı tekil doğrulanamadı.')
    onaylar[0].click()
    return 'onaylandi'
  }
  const yapraklar = deger => elemanlar('*').filter(element => tam(element, deger) && !element.disabled && !Array.from(element.children || []).some(cocuk => tam(cocuk, deger)))
  const baglantilar = yapraklar('e-Defter').filter(element => {
    const rect = element.getBoundingClientRect()
    const hedef = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    return hedef && (hedef === element || element.contains(hedef))
  })
  if (baglantilar.length > 1) throw new Error('e-Defter geçiş bağlantısı tekil doğrulanamadı.')
  if (baglantilar.length === 1) {
    baglantilar[0].click()
    return 'gecis-baslatildi'
  }
  if (govde.includes('Geçiş Yapılabilecek Uygulamalar')) {
    const tamaminiGor = yapraklar('Hepsini gör')
    if (tamaminiGor.length > 1) throw new Error('DVS uygulama listesi tekil doğrulanamadı.')
    if (tamaminiGor.length === 1) {
      tamaminiGor[0].click()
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
