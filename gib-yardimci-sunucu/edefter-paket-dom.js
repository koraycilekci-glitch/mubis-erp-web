'use strict'

function edefterPaketDom({ islem, donem } = {}) {
  if (location.origin !== 'https://edefter.gib.gov.tr' || location.pathname !== '/default/list-package') throw new Error('e-Defter paket sayfası doğrulanamadı.')
  const temizle = value => String(value || '').replace(/\s+/g, ' ').trim()
  const gorunur = element => element && element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden'
  const bul = secici => Array.from(document.querySelectorAll(secici)).filter(gorunur)
  const tek = (liste, hata) => { if (liste.length !== 1) throw new Error(hata); return liste[0] }
  const tikla = metin => tek(bul('button,a,[role="button"]').filter(element => temizle(element.innerText) === metin && !element.disabled), 'Paket sorgusu düğmesi doğrulanamadı.').click()
  const donemAlani = () => tek(bul('input').filter(element => /^(0[1-9]|1[0-2])\/\d{4}$/.test(element.value) || /dönem seçiniz/i.test(element.placeholder)), 'Paket sorgusu dönemi doğrulanamadı.')
  const tabloBul = () => tek(bul('table').filter(tablo => /Paket adı/.test(tablo.innerText) && /İşlem Numarası/.test(tablo.innerText)), 'Paket tablosu doğrulanamadı.')
  const sonraki = () => tek(bul('button,a').filter(element => /(?:p-paginator-next|ui-paginator-next)/.test(element.className)), 'Paket sayfalaması doğrulanamadı.')
  const engelli = element => element.disabled || element.getAttribute('aria-disabled') === 'true' || /(?:^|\s)(?:p-disabled|ui-state-disabled|disabled)(?:\s|$)/.test(element.className)
  if (islem === 'hazir') return Boolean(donemAlani() && tabloBul() && bul('button,a').some(element => temizle(element.innerText) === 'Paketleri Getir'))
  if (islem === 'donem-ac') {
    if (!/^(0[1-9]|1[0-2])\/20\d{2}$/.test(donem)) throw new Error('Paket sorgu dönemi geçersiz.')
    tikla('Defter')
    donemAlani().click()
    return true
  }
  if (islem === 'donem-sec') {
    if (donemAlani().value === donem && bul('button,a').some(element => temizle(element.innerText) === 'Paketleri Getir' && !element.disabled)) return true
    const takvim = tek(bul('.p-datepicker'), 'Paket sorgusu takvimi doğrulanamadı.')
    const yil = Number(temizle(takvim.querySelector('.p-datepicker-year')?.innerText))
    if (!Number.isInteger(yil) || yil < 2000 || yil > 2099) throw new Error('Takvim yılı doğrulanamadı.')
    const hedef = Number(donem.slice(3))
    if (yil !== hedef) {
      const dugme = takvim.querySelector(yil > hedef ? '.p-datepicker-prev' : '.p-datepicker-next')
      if (!dugme || engelli(dugme)) throw new Error('Takvim yılı seçilemedi.')
      dugme.click()
      return false
    }
    const adlar = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara']
    const ay = tek(Array.from(takvim.querySelectorAll('.p-monthpicker-month')).filter(element => temizle(element.innerText) === adlar[Number(donem.slice(0, 2)) - 1]), 'Takvim ayı doğrulanamadı.')
    if (engelli(ay)) throw new Error('Takvim ayı seçilemedi.')
    ay.click()
    return false
  }
  if (islem === 'sorgula') {
    if (donemAlani().value !== donem) throw new Error('Paket sorgusu dönemi değişti.')
    const tablo = tabloBul()
    window.__mubisEdefterOkuma?.observer?.disconnect()
    const durum = { degisiklik: 0 }
    durum.observer = new MutationObserver(() => { durum.degisiklik++ })
    durum.observer.observe(tablo, { subtree: true, childList: true, characterData: true })
    window.__mubisEdefterOkuma = durum
    tikla('Paketleri Getir')
    return true
  }
  if (islem === 'sonraki') {
    const dugme = sonraki()
    if (engelli(dugme)) throw new Error('Sonraki paket sayfası yok.')
    if (!window.__mubisEdefterOkuma) throw new Error('Paket sorgusu başlatılmadı.')
    window.__mubisEdefterOkuma.degisiklik = 0
    dugme.click()
    return true
  }
  if (islem !== 'oku') throw new Error('Paket sorgusu işlemi desteklenmiyor.')
  const secili = tek(bul('button,[role="button"]').filter(element => ['Defter', 'Envanter'].includes(temizle(element.innerText)) && (element.getAttribute('aria-pressed') === 'true' || element.getAttribute('aria-selected') === 'true' || /(?:^|\s)(?:p-highlight|p-togglebutton-checked|ui-state-active|active)(?:\s|$)/.test(element.className))), 'Defter türü doğrulanamadı.')
  const tablo = tabloBul()
  const basliklar = Array.from(tablo.querySelectorAll('thead th')).map(element => temizle(element.innerText))
  const beklenenBasliklar = ['Paket adı', 'İşlem Numarası', 'Belge Türü', 'Yükleme Zamanı', 'Durumu']
  const siralar = beklenenBasliklar.map(baslik => basliklar.indexOf(baslik))
  if (siralar.some(sira => sira < 0) || beklenenBasliklar.some(baslik => basliklar.filter(ad => ad === baslik).length !== 1)) throw new Error('Paket sütunları doğrulanamadı.')
  const rows = []
  let bosSatir = false
  for (const satir of tablo.querySelectorAll('tbody tr')) {
    const hucreler = Array.from(satir.querySelectorAll('td'))
    if (hucreler.length === 1 && /^Listelenecek paket yok\.?$/.test(temizle(satir.innerText))) { bosSatir = true; continue }
    if (hucreler.length !== basliklar.length) throw new Error('Paket satırı eksik okundu.')
    rows.push(Object.fromEntries(['packageName', 'operationNo', 'documentType', 'uploadedAt', 'status'].map((alan, indeks) => [alan, temizle(hucreler[siralar[indeks]].innerText)])))
  }
  if (bosSatir && rows.length) throw new Error('Paket listesi tutarsız.')
  const emptyVerified = rows.length === 0 && bosSatir
  const sayfalar = bul('[aria-current="page"],.p-paginator-page.p-highlight,.p-paginator-page.p-paginator-page-selected,.ui-paginator-page.ui-state-active')
  const page = emptyVerified && sayfalar.length === 0 ? 1 : Number(temizle(tek(sayfalar, 'Paket sayfası doğrulanamadı.').innerText))
  if (!Number.isInteger(page) || page < 1) throw new Error('Paket sayfası geçersiz.')
  const hasNext = !engelli(sonraki())
  if (emptyVerified && hasNext) throw new Error('Boş paket listesi tamamlanmadı.')
  return { period: donemAlani().value, kind: temizle(secili.innerText), rows, page, hasNext, emptyVerified, mutations: window.__mubisEdefterOkuma?.degisiklik || 0 }
}

module.exports = { edefterPaketDom }
