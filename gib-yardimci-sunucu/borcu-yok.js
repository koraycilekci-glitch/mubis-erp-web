'use strict'
// SGK e-Borcu Yoktur + Dijital Vergi Dairesi (DVS) mükellefiyet/borç durum
// yazısı otomasyonu. index.js icindeki ISLER tablosundan cagrilir; tarayici,
// WAF ve captcha yardimcilari disaridan enjekte edilir (index.js global).
//
// Tasarim ilkeleri:
//  * Metin tabanli, yaprak eleman secimi (ehaciz-gib-menu.js ile ayni yaklasim)
//  * Her adimda bulunamayan eleman icin ANLASILIR hata (sessiz basarisizlik yok)
//  * Indirilen PDF base64 olarak dondurulur; kaydetme cagirana aittir.

const fs = require('fs')
const path = require('path')

const bekle = ms => new Promise(r => setTimeout(r, ms))

function normal(metin) {
  return String(metin || '')
    .toLocaleLowerCase('tr')
    .replace(/\s+/g, ' ')
    .trim()
}

function dosyaAdiTemizle(metin, varsayilan = 'belge') {
  const temiz = String(metin || '').replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim().slice(0, 120)
  return temiz || varsayilan
}

function isoBenzeri(tarihMetni) {
  const metin = String(tarihMetni || '').trim()
  const m = /(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})(?:[ T](\d{1,2}):(\d{2}))?/.exec(metin)
  if (!m) return null
  const [, g, a, y, sa, dk] = m
  const tarih = new Date(Number(y), Number(a) - 1, Number(g), Number(sa || 0), Number(dk || 0))
  return Number.isNaN(tarih.getTime()) ? null : tarih.toISOString()
}

// --- Ortak DOM yardimcilari -------------------------------------------------

// Bir etiket/alan basligi metnini iceren en yakin kapsayicidaki <select>.
async function etiketliSelect(page, etiketMetni) {
  const hedef = normal(etiketMetni)
  return page.evaluate((hedef) => {
    const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
    const tumu = [...document.querySelectorAll('label, .form-group, .form-item, div')]
    for (const kapsayici of tumu) {
      const metin = norm(kapsayici.textContent)
      if (!metin.includes(hedef)) continue
      const select = kapsayici.querySelector('select')
      if (select) {
        const secenekler = [...select.options].map(o => ({ deger: o.value, metin: o.textContent }))
        return { bulundu: true, secenekler, id: select.id || '', ad: select.name || '' }
      }
    }
    // Geri donus: tum select'lerin seceneklerini dondur (cagiran metinle esler)
    return {
      bulundu: false,
      selectler: [...document.querySelectorAll('select')].map((s, i) => ({
        i, id: s.id || '', ad: s.name || '', secenekler: [...s.options].map(o => ({ deger: o.value, metin: o.textContent })),
      })),
    }
  }, hedef)
}

// select'i metinle esleyip React'in degisikligi gormesini saglar.
// Frame icindeki SGK formlari icin tum frame'ler denenir.
async function selectMetinleSec(page, etiketMetni, secenekMetni) {
  const hedef = normal(etiketMetni)
  const istenen = normal(secenekMetni)
  for (const frame of page.frames()) {
    const sonuc = await frame.evaluate(({ hedef, istenen }) => {
      const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
      const setNative = (el, deger) => {
        const setter = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set
        setter.call(el, deger)
        el.dispatchEvent(new Event('input', { bubbles: true }))
        el.dispatchEvent(new Event('change', { bubbles: true }))
      }
      const adaylar = []
      // 1) Etiket metnini iceren kapsayicidaki select
      for (const kapsayici of document.querySelectorAll('label, .form-group, .form-item, div')) {
        if (!norm(kapsayici.textContent).includes(hedef)) continue
        const select = kapsayici.querySelector('select')
        if (select) adaylar.push(select)
      }
      // 2) Tum select'ler (etiket eslesmese de secenek metni tutuyorsa)
      adaylar.push(...document.querySelectorAll('select'))
      for (const select of adaylar) {
        const secenek = [...select.options].find(o => norm(o.textContent) === istenen) ||
          [...select.options].find(o => norm(o.textContent).includes(istenen))
        if (secenek) { setNative(select, secenek.value); return { ok: true, secilen: secenek.textContent } }
      }
      return { ok: false, hata: 'secenek bulunamadi: ' + istenen }
    }, { hedef, istenen }).catch(() => ({ ok: false, hata: 'frame okunamadi' }))
    if (sonuc?.ok) return sonuc
  }
  return { ok: false, hata: 'secenek bulunamadi: ' + istenen }
}

// Metin iceren tiklanabilir yaprak elemani tikla.
// SGK İşveren Sistemi içeriği iframe/frame içinde açabildiği için TÜM
// frame'lerde aranır; ilk eşleşen frame'de tıklanır.
async function metneTikla(page, metinler) {
  const hedefler = (Array.isArray(metinler) ? metinler : [metinler]).map(normal)
  for (const frame of page.frames()) {
    const sonuc = await frame.evaluate((hedefler) => {
      const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
      const adaylar = [...document.querySelectorAll('a, button, [role="button"], input[type="button"], input[type="submit"], [onclick]')]
      const yapraklar = adaylar.filter(el => {
        const kendi = norm(el.tagName === 'INPUT' ? (el.value || '') : el.innerText || el.textContent)
        if (!kendi) return false
        // Yaprak: kendi metninde hedef geciyor ve cocuklarinda ayni metin tekrarlanmiyor
        const cocukMetni = [...el.children].map(c => norm(c.innerText || c.textContent)).join(' ')
        return hedefler.some(h => kendi === h || kendi.includes(h)) && !cocukMetni.includes(kendi)
      })
      const hedefEl = yapraklar[0] || adaylar.find(el => hedefler.some(h => norm(el.innerText || el.textContent).includes(h)))
      if (!hedefEl) return { ok: false }
      hedefEl.scrollIntoView({ block: 'center' })
      hedefEl.click()
      return { ok: true, metin: norm(hedefEl.innerText || hedefEl.value || '') }
    }, hedefler).catch(() => ({ ok: false }))
    if (sonuc?.ok) return sonuc
  }
  return { ok: false }
}

async function sayfaMetni(page) {
  try {
    return await page.evaluate(() => document.body?.innerText || '')
  } catch { return '' }
}

// Metin tum frame'lerden toplanir (SGK ana sayfasi icerigi iframe'de tutar).
async function tumFrameMetni(page) {
  const parcalar = []
  for (const frame of page.frames()) {
    const metin = await frame.evaluate(() => document.body?.innerText || '').catch(() => '')
    if (metin) parcalar.push(metin)
  }
  return parcalar.join('\n')
}

// Yeni PDF'i (indirme klasoru veya yeni sekme) yakalar, base64 dondurur.
async function pdfYakala(page, indirmeKlasoru, tetikle, { etiket = 'pdf', sureMs = 90000, iptalKontrol } = {}) {
  const onceki = new Set(fs.readdirSync(indirmeKlasoru).filter(f => /\.pdf$/i.test(f)))
  let yakalanan = null
  const dinleyici = async res => {
    try {
      const ct = (res.headers()['content-type'] || '').toLowerCase()
      if (!ct.includes('application/pdf')) return
      const buf = await res.buffer()
      if (buf && buf.length > 500 && buf.subarray(0, 5).toString('latin1') === '%PDF-') yakalanan = buf
    } catch { /* yoksay */ }
  }
  const hedefDinleyici = async target => {
    try {
      if (target.type() !== 'page') return
      const yeni = await target.page()
      if (!yeni) return
      const cdp = await yeni.createCDPSession()
      await cdp.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: indirmeKlasoru })
      yeni.on('response', dinleyici)
      // PDF goruntuleyici ise dogrudan icerigi al
      try {
        const buffer = await yeni.pdf?.({ printBackground: true })
        if (buffer && buffer.length > 500) yakalanan = buffer
      } catch { /* pdf() yalniz headless; yoksay */ }
    } catch { /* yoksay */ }
  }
  page.on('response', dinleyici)
  // Puppeteer 23+ ile page.context() kaldırıldı (browserContext geldi).
  // İkisini de destekle; tarayıcı erişilemezse sekme dinleyicisi kurulmaz.
  const tarayici = () => {
    try {
      if (typeof page.browserContext === 'function') return page.browserContext().browser()
      if (typeof page.context === 'function') return page.context().browser()
    } catch { /* yoksay */ }
    return null
  }
  const b1 = tarayici()
  b1?.on('targetcreated', hedefDinleyici)
  try {
    await tetikle()
    const baslangic = Date.now()
    while (Date.now() - baslangic < sureMs) {
      if (typeof iptalKontrol === 'function' && iptalKontrol() === true) {
        const hata = new Error(DURDURULDU_MESAJI)
        hata.kod = 'durduruldu'
        throw hata
      }
      if (yakalanan) break
      const yeniPdf = fs.readdirSync(indirmeKlasoru)
        .filter(f => /\.pdf$/i.test(f) && !onceki.has(f))
        .map(f => path.join(indirmeKlasoru, f))
        .find(f => { try { return fs.statSync(f).size > 500 } catch { return false } })
      if (yeniPdf) {
        // indirme tamamlanana kadar bekle (boyut sabitleninceye kadar)
        let oncekiBoyut = -1
        for (let i = 0; i < 30; i++) {
          const boyut = fs.statSync(yeniPdf).size
          if (boyut === oncekiBoyut && boyut > 500) break
          oncekiBoyut = boyut
          await bekle(500)
        }
        const buf = fs.readFileSync(yeniPdf)
        if (buf.subarray(0, 5).toString('latin1') === '%PDF-') { yakalanan = buf; break }
      }
      await bekle(800)
    }
  } finally {
    page.off('response', dinleyici)
    try { tarayici()?.off('targetcreated', hedefDinleyici) } catch { /* yoksay */ }
  }
  if (!yakalanan) throw new Error(`${etiket}: PDF indirilemedi (yeni dosya veya yanit gelmedi).`)
  return yakalanan
}

// ==== DVS dilekce ==========================================================

const DVS_URL = {
  vergi_borcu_yok: 'https://dijital.gib.gov.tr/portal/borc-durum-yazisi-talebi',
  mukellefiyet: 'https://dijital.gib.gov.tr/portal/mukellefiyet-yazisi-talebi',
  liste: 'https://dijital.gib.gov.tr/portal/mukellefiyet-borc-durum-yazilarim',
}

// GİB, giriş sonrası bazı mükellefleri "telefon numarası güncelleme"
// ara sayfasına yönlendiriyor. Bu sayfa geçilmeden hiçbir işlem yapılamaz.
// Atlamak mümkün değilse özel işaretli hata fırlatılır; istemci bunu
// "telefon güncelleme uyarısı nedeniyle atlandı" olarak gösterip sıradaki
// müşteri/işlemle devam eder.
const TELEFON_MARKER = '[telefon-guncelleme] '
function telefonGuncellemeHatasi(mesaj) {
  const hata = new Error(TELEFON_MARKER + mesaj)
  hata.kod = 'telefon-guncelleme'
  return hata
}

async function dvsAraSayfayiAtla(page) {
  if (!/telefon-no-guncelle|telefon-no-güncelle/i.test(page.url() || '')) return true
  return dvsTelefonEkraniniGec(page)
}

// Giriş sonrası DVS bazı mükellefleri "cep telefonu numarası güncelleme"
// ekranına yönlendirir. URL değişmese de sayfa metninden tanınır; mevcut
// numarayla devam seçilip onaylanır (yoksa VAZGEÇ/atla denenir).
async function dvsTelefonEkraniniGec(page, { iptalKontrol } = {}) {
  const ekrandaMi = async () => {
    const url = page.url() || ''
    if (/telefon-no-guncelle|telefon-no-güncelle/i.test(url)) return true
    const metin = normal(await sayfaMetni(page).catch(() => ''))
    return /cep telefonu numaras[ıi].*guncel|mevcut cep telefonu numaram/i.test(metin)
  }
  if (!(await ekrandaMi())) return true
  const log = (...a) => console.log('[dvs-telefon-ekrani]', ...a)
  log('telefon güncelleme ekranı algılandı')

  // "Mevcut numarayla devam" seçilip ONAYLA'ya basılınca DVS AYRI bir SMS
  // onayı istiyor (kayıtlı cep telefonuna kod). Ofis bu kodu alamayacağı için
  // ekran atlanamaz kabul edilir; kullanıcıya net mesaj verilir.
  const radyo = await page.evaluate(() => {
    const r = document.querySelector('input[type="radio"][value="mevcutTel"]')
    if (r && !r.checked) r.click()
    return !!r
  }).catch(() => false)
  log('mevcut numara radyosu:', radyo)
  await bekle(400)
  const onay = await page.evaluate(() => {
    const b = document.querySelector('#submit')
    if (b) { b.click(); return true }
    return false
  }).catch(() => false)
  log('onayla tıklandı:', onay)
  await bekle(1800)

  // SMS onay çekmecesi açıldı mı?
  const smsDrawer = normal(await sayfaMetni(page).catch(() => ''))
  const smsGerekli = /sms onay|onay kodu i̇ste|onay kodu iste/i.test(smsDrawer)
  if (smsGerekli) {
    log('DVS ek SMS onayı istiyor; kapatılıyor')
    // Çekmecedeki VAZGEÇ (id=requestCode) ile kapat
    await page.evaluate(() => {
      const adaylar = [...document.querySelectorAll('button, [role="button"]')]
      const b = adaylar.find(x => x.id === 'requestCode' && /vazge[cç]/i.test(x.innerText || '')) ||
        adaylar.find(x => /vazge[cç]/i.test(x.innerText || '') && x.getClientRects().length > 0)
      if (b) b.click()
    }).catch(() => {})
    await bekle(1200)
    if (typeof iptalKontrol === 'function' && iptalKontrol() === true) {
      throw Object.assign(new Error(DURDURULDU_MESAJI), { kod: 'durduruldu' })
    }
    return false
  }

  // SMS istenmediyse ekran kendiliğinden kapanmış olabilir.
  const son = Date.now() + 10000
  while (Date.now() < son) {
    if (typeof iptalKontrol === 'function' && iptalKontrol() === true) {
      throw Object.assign(new Error(DURDURULDU_MESAJI), { kod: 'durduruldu' })
    }
    await bekle(800)
    if (!(await ekrandaMi())) return true
  }
  return false
}

// Hedef DVS sayfasına gider; telefon güncelleme ara sayfasına düşerse
// atlamayı dener ve bir kez daha gider. Atlanamazsa telefon uyarısı fırlatır.
async function dvsSayfasinaGit(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
  await bekle(1000)
  if (/telefon-no-guncelle|telefon-no-güncelle/i.test(page.url() || '')) {
    const atlandi = await dvsAraSayfayiAtla(page)
    if (!atlandi) {
      throw telefonGuncellemeHatasi('Dijital Vergi Dairesi telefon numarası güncelleme ekranı zorunlu tutuyor; bu mükellef atlandı.')
    }
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 })
    await bekle(1000)
    if (/telefon-no-guncelle|telefon-no-güncelle/i.test(page.url() || '')) {
      throw telefonGuncellemeHatasi('Telefon numarası güncelleme ekranı atlanamadı; bu mükellef atlandı.')
    }
  }
}

// ---- DVS form yardımcıları (MUI bileşenleri) ------------------------------
// DVS portalı Material UI kullanır: combobox'lar native <select> DEĞİL,
// div[role="combobox"] + açılır listedeki [role="option"] öğeleridir.
//
// ÖNEMLİ: MUI Select listesi `mousedown` ile açılır. ElementHandle.click()
// yalnızca `click` üretir ve liste AÇILMAZ (bu yüzden "seçenek bulunamadı"
// hatası alınıyordu). Bu yüzden gerçek fare olayları kullanılır.

// Metni karşılaştırmak için aksan/noktalama duyarsız sadeleştirme.
// "Kamu İhale Mevzuatı/İhaleye girmek için" ~ "Kamu İhale Mevzuat/İhaleye..."
function sadeles(metin) {
  return String(metin || '')
    .toLocaleLowerCase('tr')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Elemanı görünür alana kaydırıp gerçek fare ile tıkla (mousedown dahil).
async function gercekTikla(page, el) {
  try {
    await el.scrollIntoView().catch(() => {})
    const kutu = await el.boundingBox()
    if (kutu && kutu.width > 0 && kutu.height > 0) {
      await page.mouse.click(kutu.x + kutu.width / 2, kutu.y + kutu.height / 2)
      return true
    }
  } catch { /* yoksay */ }
  try { await el.evaluate(n => n.click()); return true } catch { return false }
}

// MUI select: gerçek fare ile aç, listeden en uygun seçeneği seç.
async function muiSelectSec(page, alanId, secenekMetni) {
  const hedef = sadeles(secenekMetni)
  if (!hedef) return { ok: false, hata: 'boş seçenek' }

  // 1) Alanı bul: gizli input -> MuiFormControl -> [role=combobox]
  let kutu = null
  const gizli = await page.$(`input[name="${alanId}"], #${alanId}`)
  if (gizli) {
    const fc = await gizli.evaluateHandle(n => n.closest('.MuiFormControl-root') || n.parentElement)
    const fcEl = fc.asElement()
    kutu = (fcEl && await fcEl.$('[role="combobox"]')) || (fcEl && await fcEl.$('.MuiSelect-select')) || gizli
  }
  if (!kutu) {
    const h = await page.evaluateHandle((alanId) => {
      const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
      const labellar = [...document.querySelectorAll('label, .MuiFormLabel-root')]
      const l = labellar.find(x => (x.htmlFor || '') === alanId) || labellar.find(x => norm(x.textContent).includes(norm(alanId)))
      const fc = l && l.closest('.MuiFormControl-root')
      return (fc && (fc.querySelector('[role="combobox"]') || fc.querySelector('.MuiSelect-select'))) || null
    }, alanId)
    kutu = h && h.asElement()
  }
  if (!kutu) return { ok: false, hata: 'alan bulunamadı' }

  // 0) Alan DEVRE DIŞI ise DVS onu otomatik doldurmuş demektir
  //    (örn. "Kredi Garanti Fonu" seçilince talep nedeni kendiliğinden
  //    "6183/22-A" olarak atanır ve kilitlenir). Seçmeye çalışmak hataydı.
  const devreDisi = await kutu.evaluate(n => {
    if (n.disabled) return true
    if (n.getAttribute('aria-disabled') === 'true') return true
    const kapsayici = n.closest('.MuiFormControl-root, .MuiInputBase-root')
    return !!(kapsayici && (kapsayici.classList.contains('Mui-disabled') ||
      kapsayici.querySelector('.Mui-disabled, [aria-disabled="true"]')))
  }).catch(() => false)
  if (devreDisi) {
    const mevcut = await page.evaluate((ad) => {
      const el = document.querySelector(`input[name="${ad}"]`)
      if (el && el.value) return String(el.value)
      const k = document.querySelector(`#${ad}`)?.closest('.MuiFormControl-root')
      return k ? String(k.textContent || '').replace(/\s+/g, ' ').trim() : ''
    }, alanId).catch(() => '')
    return { ok: true, atlandi: true, devreDisi: true, secilen: mevcut }
  }

  // 2) Listeyi aç (gerçek fare; birkaç deneme)
  let acildi = false
  for (let deneme = 0; deneme < 3 && !acildi; deneme++) {
    await gercekTikla(page, kutu)
    acildi = await page.waitForFunction(
      () => !!document.querySelector('[role="listbox"], .MuiMenu-root, .MuiPopover-root [role="option"], li.MuiMenuItem-root'),
      { timeout: 4000 },
    ).then(() => true).catch(() => false)
    if (!acildi) await bekle(400)
  }

  // 3) Seçenekleri oku (portalda render edilir)
  const secenekler = await page.evaluate(() => {
    const temiz = s => String(s || '').replace(/\s+/g, ' ').trim()
    return [...document.querySelectorAll('[role="option"], li.MuiMenuItem-root, .MuiAutocomplete-option')]
      .map((o, i) => ({ i, metin: temiz(o.textContent) }))
  })
  if (!secenekler.length) {
    await page.keyboard.press('Escape').catch(() => {})
    return { ok: false, hata: 'seçenek listesi açılmadı', alanId }
  }

  const sadeli = secenekler.map(s => ({ ...s, s: sadeles(s.metin) }))
  const bulunan = sadeli.find(s => s.s === hedef)
    || sadeli.find(s => s.s.includes(hedef))
    || sadeli.find(s => hedef.includes(s.s) && s.s.length >= 6)
    || sadeli.find(s => {
      const a = new Set(hedef.split(' ').filter(w => w.length > 2))
      const b = s.s.split(' ').filter(w => w.length > 2)
      return b.filter(w => a.has(w)).length >= 3
    })

  if (!bulunan) {
    await page.keyboard.press('Escape').catch(() => {})
    return { ok: false, hata: 'seçenek bulunamadı', secenekler: secenekler.map(s => s.metin).slice(0, 15) }
  }

  // 4) Seçeneğe gerçek fare ile bas
  const hedefEl = (await page.$$('[role="option"], li.MuiMenuItem-root, .MuiAutocomplete-option'))[bulunan.i]
  if (!hedefEl) return { ok: false, hata: 'seçenek elemanı yok' }
  await gercekTikla(page, hedefEl)
  await bekle(500)
  return { ok: true, secilen: bulunan.metin }
}

// MUI/native fark etmeksizin e-posta alanını doldur.
async function epostaDoldur(page, eposta) {
  return page.evaluate((eposta) => {
    const setNative = (el, deger) => {
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      setter.call(el, deger)
      el.dispatchEvent(new Event('input', { bubbles: true }))
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
    const aday = document.querySelector('input[name="eposta"], input#eposta') ||
      [...document.querySelectorAll('input')].find(i => i.type === 'email') ||
      [...document.querySelectorAll('input')].find(i => /e-?posta|eposta|email/i.test(`${i.id} ${i.name} ${i.placeholder}`))
    if (!aday) return false
    aday.focus()
    setNative(aday, eposta)
    aday.dispatchEvent(new Event('blur', { bubbles: true }))
    return true
  }, eposta).catch(() => false)
}

// DVS'de radio seçimi (Mükellefiyet: Merkez / Şube).
// MUI Radio'da giriş gizlidir; ETİKETE gerçek fare ile basmak gerekir.
async function radioSec(page, metin) {
  const hedef = sadeles(metin)
  const h = await page.evaluateHandle((hedef) => {
    const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
    const etiketler = [...document.querySelectorAll('label, .MuiFormControlLabel-root')]
    for (const e of etiketler) {
      if (norm(e.textContent) === norm(hedef)) return e
    }
    for (const r of document.querySelectorAll('input[type="radio"]')) {
      const k = r.closest('.MuiFormControlLabel-root, label')
      if (k && norm(k.textContent).includes(norm(hedef))) return k
      if (r.value && norm(r.value) === norm(hedef)) return k || r
    }
    return null
  }, hedef)
  const el = h && h.asElement()
  if (!el) return false
  await gercekTikla(page, el)
  await bekle(500)
  return page.evaluate((hedef) => {
    const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
    return [...document.querySelectorAll('input[type="radio"]')].some(r => {
      const k = r.closest('.MuiFormControlLabel-root, label')
      return r.checked && k && norm(k.textContent).includes(norm(hedef))
    })
  }, hedef).catch(() => false)
}

// DVS'ye giris yapilmis `page` uzerinde dilekce talebi olusturur.
async function dvsDilekceTalebiOlustur(page, params, { ilerleme, indirmeKlasoru, iptalKontrol } = {}) {
  try {
    return await dvsDilekceTalebiOlusturIc(page, params, { ilerleme, iptalKontrol })
  } catch (hata) {
    // Durdurma normal bir sonuçtur; hata tanısı üretmeyelim.
    if (hata?.kod === 'durduruldu') throw hata
    // TANI: hata aninda ekran goruntusu + form dokumu sakla. Bir sonraki
    // duzeltme icin hangi alanin/dugmenin bulunamadigi net gorulur.
    try {
      if (indirmeKlasoru) {
        const zaman = new Date().toISOString().replace(/[:.]/g, '-')
        const ad = path.join(indirmeKlasoru, `dvs-dilekce-hata-${zaman}.png`)
        await page.screenshot({ path: ad, fullPage: true })
        const dokum = await page.evaluate(() => {
          const norm = s => String(s || '').replace(/\s+/g, ' ').trim()
          return {
            url: location.href,
            basliklar: [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(norm).filter(Boolean).slice(0, 15),
            girdiler: [...document.querySelectorAll('input')].map(i => ({ id: i.id, name: i.name, type: i.type, value: i.value ? '(dolu)' : '', gizli: i.type === 'hidden' })).slice(0, 25),
            secimler: [...document.querySelectorAll('[role="combobox"], select')].map(s => ({ id: s.id, name: s.getAttribute('name'), metin: norm(s.innerText).slice(0, 60) })).slice(0, 20),
            butonlar: [...document.querySelectorAll('button, [role="button"]')].map(b => norm(b.innerText || b.getAttribute('aria-label')).slice(0, 40)).filter(Boolean).slice(0, 25),
            metinOzeti: norm(document.body?.innerText).slice(0, 600),
          }
        }).catch(() => null)
        await fs.promises.writeFile(path.join(indirmeKlasoru, `dvs-dilekce-hata-${zaman}.json`), JSON.stringify(dokum, null, 1), 'utf8')
        console.log('[dvs-dilekce-talep] TANI kaydedildi:', ad)
        console.log('[dvs-dilekce-talep] form dokumu:', JSON.stringify(dokum))
      }
    } catch (tanıHatasi) {
      console.log('[dvs-dilekce-talep] tani alinamadi:', tanıHatasi?.message)
    }
    throw hata
  }
}

async function dvsDilekceTalebiOlusturIc(page, params, { ilerleme, iptalKontrol } = {}) {
  const deps = { iptalKontrol }
  const log = (...a) => console.log('[dvs-dilekce-talep]', ...a)
  const tur = params.tur === 'mukellefiyet' ? 'mukellefiyet' : 'vergi_borcu_yok'
  ilerleme?.('dilekce-sayfasi', 20)
  durdurmaKontrol(deps)
  await dvsSayfasinaGit(page, DVS_URL[tur])

  // Formun yüklenmesini bekle: e-posta alanı her iki formda da var.
  try {
    await page.waitForSelector('input[name="eposta"], input#eposta, input[type="email"]', { timeout: 45000 })
  } catch {
    const metin = normal(await sayfaMetni(page))
    if (metin.includes('yetkiniz') || metin.includes('yetki')) {
      throw new Error('DVS: bu mükellef için dilekçe yetkisi yok veya sayfaya erişilemedi.')
    }
    throw new Error('DVS: dilekçe formu yüklenemedi (e-posta alanı bulunamadı).')
  }
  await bekle(1000)

  const kurum = params.kurum || ''
  const neden = params.talepNedeni || ''
  const eposta = String(params.bildirimEposta || '').trim()
  const isyeriTuru = params.isyeriTuru === 'Şube' ? 'Şube' : 'Merkez'

  if (tur === 'mukellefiyet') {
    ilerleme?.('isyeri-turu-seciliyor', 35)
    const secildi = await radioSec(page, isyeriTuru)
    if (!secildi) throw new Error("DVS: işyeri türü \"" + isyeriTuru + "\" seçilemedi.")
    // Şube seçilince DVS bağlı vergi dairelerini yükler; bitmesini bekle.
    await bekle(2000)
  } else {
    ilerleme?.('kurum-seciliyor', 35)
    if (kurum) {
      // "Diğer Kurum Kuruluşlara" seçilirse DVS'de "Diğer" seçilip adı yazılır.
      const digerMi = /diğer|diger/i.test(kurum)
      const k = await muiSelectSec(page, 'verilecekKurum', digerMi ? 'Diğer' : kurum)
      if (!k.ok) {
        const ek = Array.isArray(k.secenekler) ? " Bulunan seçenekler: " + k.secenekler.join(' | ') : ''
        throw new Error("DVS: \"Dilekçenin Verileceği Kurum\" seçilemedi (" + k.hata + ")." + ek)
      }
      if (digerMi) {
        await bekle(500)
        await page.evaluate((ad) => {
          const el = document.querySelector('input[name="digerKurum"]')
          if (!el) return
          const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
          setter.call(el, ad.length > 3 ? ad : 'Diğer Kurum/Kuruluş')
          el.dispatchEvent(new Event('input', { bubbles: true }))
          el.dispatchEvent(new Event('change', { bubbles: true }))
        }, kurum).catch(() => {})
      }
    }
    ilerleme?.('neden-seciliyor', 45)
    if (neden) {
      // DVS neden metinleri kısaltılmış olabilir; sadeleştirilmiş eşleşme
      // (muiSelectSec içinde) + birkaç aday denenir.
      const adaylar = [neden, neden.split('/')[0], (neden.split('/')[1] || '').trim()].filter(Boolean)
      let secildi = false
      let sonSecenekler = []
      for (const aday of adaylar) {
        const n = await muiSelectSec(page, 'talepNedeni', aday)
        log('neden adayı:', JSON.stringify(aday), '->', JSON.stringify(n))
        if (n.ok) { secildi = true; break }
        if (Array.isArray(n.secenekler)) sonSecenekler = n.secenekler
      }
      if (!secildi) {
        // DVS nedeni kendisi atamış olabilir (bazı kurumlarda kilitli).
        const otomatik = await page.evaluate(() => {
          const el = document.querySelector('input[name="talepNedeni"]')
          return el ? String(el.value || '') : ''
        }).catch(() => '')
        if (otomatik) {
          log('talep nedeni DVS tarafından atanmış:', otomatik)
        } else {
          const ek = sonSecenekler.length ? ' Mevcut seçenekler: ' + sonSecenekler.join(' | ') : ''
          throw new Error('DVS: "Yazı Talep Nedeni" seçilemedi.' + ek)
        }
      }
    }
  }

  // Secimlerin gercekten oturdugunu dogrula (MUI gizli input degerleri).
  const secimDurumu = await page.evaluate(() => {
    const deger = (ad) => {
      const el = document.querySelector('input[name="' + ad + '"]')
      return el ? String(el.value || '') : null
    }
    return {
      kurum: deger('verilecekKurum'),
      neden: deger('talepNedeni'),
      yaziTarihi: deger('yaziTarihi'),
      eposta: deger('eposta'),
    }
  })
  log('secim durumu:', JSON.stringify(secimDurumu))
  await bekle(600)

  ilerleme?.('eposta-dolduruluyor', 55)
  durdurmaKontrol(deps)
  if (eposta) {
    const epostaGirildi = await epostaDoldur(page, eposta)
    if (!epostaGirildi) throw new Error('DVS: e-posta alanı bulunamadı/doldurulamadı.')
    await bekle(400)
  }

  ilerleme?.('talep-gonderiliyor', 75)
  // "TALEP OLUSTUR" dugmesine gercek fare ile bas (MUI submit).
  let dugme = await page.$('#talepOlustur')
  if (!dugme) {
    const h = await page.evaluateHandle(() => {
      const temiz = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
      return [...document.querySelectorAll('button, [role="button"], input[type="submit"]')]
        .find(d => /talep olustur|talep oluştur|kaydet|gonder|gönder/.test(temiz(d.innerText || d.value))) || null
    })
    dugme = h && h.asElement()
  }
  if (!dugme) throw new Error('DVS: "Talep Oluştur" düğmesi bulunamadı.')
  await gercekTikla(page, dugme)

  // Zorunlu alan uyarisi varsa sebebini bildir.
  await bekle(1200)
  const uyari = await page.evaluate(() => {
    const t = (document.body?.innerText || '').replace(/\s+/g, ' ')
    const m = t.match(/[^.]{0,90}(zorunludur|geçersiz|hatalı)[^.]{0,90}\./i)
    return m ? m[0].trim() : ''
  }).catch(() => '')
  if (uyari) log('form uyarisi:', uyari)

  const baslangic = Date.now()
  let basarili = false
  let hataMetni = ''
  while (Date.now() - baslangic < 60000) {
    await bekle(1000)
    durdurmaKontrol(deps)
    const metin = normal(await sayfaMetni(page))
    if (/işleme alınmıştır|isleme alinmistir|en kısa sürede|başarıyla|basariyla/.test(metin)) { basarili = true; break }
    if (/bu alan zorunludur|zorunlu alan|hatalı|hatali/.test(metin)) { hataMetni = metin.slice(0, 200) }
  }
  if (!basarili) {
    throw new Error(`DVS: talep oluşturma onayı alınamadı.${hataMetni ? ` Form uyarısı: ${hataMetni}` : ''}`)
  }
  ilerleme?.('tamamlandi', 100)
  return {
    ok: true, tur, kurum: tur === 'mukellefiyet' ? null : kurum,
    talepNedeni: tur === 'mukellefiyet' ? null : neden,
    isyeriTuru: tur === 'mukellefiyet' ? isyeriTuru : null,
    bildirimEposta: eposta, mesaj: 'Talep oluşturuldu; belge e-posta ile gönderilecek.',
  }
}

// ---- DVS portal API'si ----------------------------------------------------
// DVS portalı bir SPA'dır; "Mükellefiyet / Borç Durum Yazılarım" ekranındaki
// GÖRÜNTÜLE düğmesi DOM'da hiçbir şey açmaz, şu API'leri çağırır:
//   POST /apigateway/api/dilekce/dilekceSorgula
//   POST /apigateway/api/dilekce/dilekceGoruntulePdf  -> { reportLink }
// Her ikisi de Bearer token ister. Token yalnızca SPA'nın kendi isteklerinde
// bulunur; bu yüzden liste sayfası açılırken SPA'nın attığı istekten
// Authorization başlığı yakalanır ve API doğrudan çağrılır. Böylece kırılgan
// DOM/GÖRÜNTÜLE tıklamasına hiç bağlı kalınmaz.

const DVS_API = 'https://dijital.gib.gov.tr/apigateway/api/dilekce'

// SPA'nın kendi isteklerinden Bearer token ve zorunlu başlıkları yakalar.
async function dvsApiBasliklari(page, { sureMs = 45000, iptalKontrol } = {}) {
  // Token sessionStorage'da "token" anahtarında (128 karakter) durur.
  // SPA oturumu kurmadan önce yoktur; bu yüzden liste sayfası bir kez açılır.
  const oku = async () => page.evaluate(() => {
    try {
      const t = sessionStorage.getItem('token') || localStorage.getItem('token')
      return t ? { authorization: 'Bearer ' + t, 'ui-client': 'fe' } : null
    } catch (e) { return null }
  }).catch(() => null)

  let basliklar = await oku()
  if (basliklar?.authorization) return basliklar

  await dvsSayfasinaGit(page, DVS_URL.liste)
  const son = Date.now() + sureMs
  while (Date.now() < son) {
    if (typeof iptalKontrol === 'function' && iptalKontrol() === true) {
      throw Object.assign(new Error(DURDURULDU_MESAJI), { kod: 'durduruldu' })
    }
    basliklar = await oku()
    if (basliklar?.authorization) return basliklar
    await bekle(600)
  }
  return basliklar || { authorization: null, 'ui-client': null }
}

// DVS JSON yanıtında istenen anahtarı (iç içe de olabilir) bulur.
function dvsJsonAnahtarBul(veri, anahtar, derinlik = 0) {
  if (!veri || typeof veri !== 'object' || derinlik > 6) return null
  if (Array.isArray(veri)) {
    for (const oge of veri) {
      const b = dvsJsonAnahtarBul(oge, anahtar, derinlik + 1)
      if (b) return b
    }
    return null
  }
  if (Object.prototype.hasOwnProperty.call(veri, anahtar) && veri[anahtar]) return veri[anahtar]
  for (const deger of Object.values(veri)) {
    if (deger && typeof deger === 'object') {
      const b = dvsJsonAnahtarBul(deger, anahtar, derinlik + 1)
      if (b) return b
    }
  }
  return null
}

// DVS tarih metnini (gg.aa.yyyy / gg/aa/yyyy) ISO'ya çevirir.
function dvsTarihIso(metin) {
  const m = /(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})(?:[ T](\d{1,2}):(\d{2}))?/.exec(String(metin || ''))
  if (!m) return null
  const [, g, a, y, sa, dk] = m
  const d = new Date(Number(y), Number(a) - 1, Number(g), Number(sa || 0), Number(dk || 0))
  return Number.isNaN(d.getTime()) ? null : d.toISOString()
}

// SPA bağlamında (çerezler + başlıklar hazır) DVS API'sini çağırır.
async function dvsApiCagir(page, basliklar, yol, govde) {
  if (!basliklar?.authorization) throw new Error('DVS: oturum anahtarı (Bearer) alınamadı; liste sayfası açılamamış olabilir.')
  return page.evaluate(async ({ url, auth, uiClient, govde }) => {
    const bas = {
      'Content-Type': 'application/json;charset=UTF-8',
      Accept: 'application/json, text/plain, */*',
      authorization: auth,
    }
    if (uiClient) bas['ui-client'] = uiClient
    const r = await fetch(url, {
      method: 'POST', credentials: 'include', headers: bas,
      body: JSON.stringify(govde),
    })
    const metin = await r.text()
    let json = null
    try { json = metin ? JSON.parse(metin) : null } catch { /* metin kalsın */ }
    return { status: r.status, json, metin: json ? null : metin.slice(0, 400) }
  }, { url: DVS_API + yol, auth: basliklar.authorization, uiClient: basliklar['ui-client'], govde })
}

// Son 3 aylık dönem (DVS en fazla 3 ay kabul eder).
function dvsDonemAraligi() {
  const yaz = d => d.getFullYear() + String(d.getMonth() + 1).padStart(2, '0') + String(d.getDate()).padStart(2, '0')
  const bitis = new Date()
  const bas = new Date(bitis.getTime() - 89 * 86400000)
  return { baslangicTarihi: yaz(bas), bitisTarihi: yaz(bitis) }
}

// Dilekçe listesini API'den okur; her satırda dilekceOid + secureId bulunur.
async function dvsDilekceSatirlari(page, { ilerleme, iptalKontrol } = {}) {
  ilerleme?.('liste-aciliyor', 30)
  // Önce mevcut sayfada token yakalanmış olabilir; yoksa liste sayfası açılır.
  const basliklar = await dvsApiBasliklari(page, { iptalKontrol })
  ilerleme?.('liste-okunuyor', 50)
  const govde = {
    meta: { pagination: { pageNo: 1, pageSize: 100 }, sortFieldName: 'talepZamani', sortType: 'DESC', filters: [] },
    data: { body: dvsDonemAraligi() },
  }
  const yanit = await dvsApiCagir(page, basliklar, '/dilekceSorgula', govde)
  if (yanit.status === 401 || yanit.status === 403) {
    throw new Error('DVS: liste için oturum yetkisi reddedildi (HTTP ' + yanit.status + ').')
  }
  if (yanit.status !== 200 || !yanit.json) {
    throw new Error('DVS: dilekçe listesi alınamadı (HTTP ' + yanit.status + ')' + (yanit.metin ? ': ' + yanit.metin : ''))
  }
  const dto = dvsJsonAnahtarBul(yanit.json, 'mukellefiyetGonderilmisDilekcelerListeDTOList') || []
  const satirlar = (Array.isArray(dto) ? dto : []).map(s => ({
    dilekceAdi: s.ad || '',
    onayTarihi: s.cevapZamani || '',
    eposta: s.eposta || '',
    durum: s.durum === 1 ? 'Cevaplandı' : s.durum === 9 ? 'Değerlendiriliyor' : 'Cevaplanmadı',
    dilekceOid: s.dilekceId || '',
    secureId: s.secureId || '',
    vergiNo: s.vergiNo || '',
  }))
  ilerleme?.('tamamlandi', 100)
  return { ok: true, satirlar, basliklar }
}

async function dvsDilekceListesi(page, { ilerleme, iptalKontrol } = {}) {
  const { satirlar } = await dvsDilekceSatirlari(page, { ilerleme, iptalKontrol })
  return { ok: true, satirlar }
}

async function dvsDilekcePdfIndir(page, params, { indirmeKlasoru, ilerleme, iptalKontrol } = {}) {
  ilerleme?.('liste-aciliyor', 25)
  const { satirlar, basliklar } = await dvsDilekceSatirlari(page, { ilerleme, iptalKontrol })

  const arananAd = normal(params.dilekceAdi)
  const arananTarih = dvsTarihIso(params.onayTarihi)
  ilerleme?.('satir-bulunuyor', 55)
  const aday = satirlar.filter(s => !arananAd || normal(s.dilekceAdi).includes(arananAd) || arananAd.includes(normal(s.dilekceAdi)))
  // 2.8.485 KRİTİK: Yalnız "Cevaplandı" durumundaki dilekçenin PDF'i indirilir.
  // Cevaplanmamış dilekçede DVS "Uyarı! Dilekçe Durum Cevaplanmadı !" başlıklı
  // bir PDF döndürüyordu; bu PDF geçerli belge sanılıp talep "Cevaplandı"
  // işaretleniyordu (ELEKTRO-AK vergi borcu yok yazısı). Artık cevaplanmamış
  // satır için indirme denenmez, net hata döner.
  const hedef = (arananTarih
    ? aday.find(s => dvsTarihIso(s.onayTarihi) === arananTarih) ||
      aday.find(s => Math.abs(new Date(dvsTarihIso(s.onayTarihi) || 0) - new Date(arananTarih)) < 3 * 86400000)
    : null) || aday[0]
  if (!hedef || !hedef.dilekceOid || !hedef.secureId) {
    throw new Error('DVS: "' + (params.dilekceAdi || 'dilekçe') + '" için indirilebilir kayıt bulunamadı.')
  }
  if (hedef.durum !== 'Cevaplandı') {
    throw new Error('DVS: Bu dilekçe henüz cevaplanmadı (durum: ' + (hedef.durum || 'Cevaplanmadı') + '). Belge, dilekçe "Cevaplandı" durumuna geçince indirilebilir; şimdilik cevap bekliyor.')
  }

  ilerleme?.('pdf-hazirlaniyor', 70)
  const pdfYanit = await dvsApiCagir(page, basliklar, '/dilekceGoruntulePdf', {
    data: { dilekceOid: hedef.dilekceOid, secureId: hedef.secureId },
  })
  if (pdfYanit.status !== 200 || !pdfYanit.json) {
    throw new Error('DVS: belge bağlantısı alınamadı (HTTP ' + pdfYanit.status + ')' + (pdfYanit.metin ? ': ' + pdfYanit.metin : ''))
  }
  const link = pdfYanit.json.reportLink || dvsJsonAnahtarBul(pdfYanit.json, 'reportLink')
  if (!link) throw new Error('DVS: belge bağlantısı (reportLink) boş döndü.')

  ilerleme?.('pdf-indiriliyor', 85)
  const indirilen = await page.evaluate(async (url) => {
    const r = await fetch(url, { credentials: 'include' })
    if (!r.ok) return { ok: false, status: r.status }
    const tampon = await r.arrayBuffer()
    const bayt = new Uint8Array(tampon)
    const imza = String.fromCharCode.apply(null, bayt.subarray(0, 5))
    let ikili = ''
    const parca = 8192
    for (let i = 0; i < bayt.length; i += parca) {
      ikili += String.fromCharCode.apply(null, bayt.subarray(i, i + parca))
    }
    return { ok: true, status: r.status, imza, boyut: bayt.length, base64: btoa(ikili) }
  }, link)
  if (!indirilen.ok) throw new Error('DVS: belge indirilemedi (HTTP ' + indirilen.status + ').')
  if (indirilen.imza !== '%PDF-') throw new Error('DVS: indirilen belge PDF değil (içerik: ' + indirilen.imza + ').')
  ilerleme?.('tamamlandi', 100)
  return {
    ok: true,
    base64: indirilen.base64,
    dosyaAdi: dosyaAdiTemizle(hedef.dilekceAdi || params.dilekceAdi || 'Dilekce', 'Dilekce') + '.pdf',
    onayTarihi: hedef.onayTarihi || null,
  }
}

// ==== İşlem iptali ========================================================
// Web arayüzündeki "Durdur" düğmesi VPS'e /is-durdur gönderir; index.js bunu
// deps.iptalKontrol() ile bu modüle taşır. Her uzun adımda (captcha, menü
// bekleme, PDF yakalama) kontrol edilir ki iş gerçekten kısa sürede kesilsin.
const DURDURULDU_MESAJI = 'İşlem kullanıcı tarafından durduruldu.'

function durdurulduMu(deps = {}) {
  try { return typeof deps.iptalKontrol === 'function' && deps.iptalKontrol() === true } catch { return false }
}

function durdurmaKontrol(deps = {}) {
  if (!durdurulduMu(deps)) return
  const hata = new Error(DURDURULDU_MESAJI)
  hata.kod = 'durduruldu'
  throw hata
}

// ==== SGK e-Borcu Yoktur ==================================================

const SGK_GIRIS = 'https://uyg.sgk.gov.tr/IsverenSistemi'

// SGK İşveren Sistemi giriş formunun gerçek alanları:
//   #..._username       kullanıcı kodu (T.C. kimlik / vergi no)
//   #..._isyeri_kod     işyeri kodu (4 hane)
//   #..._password       sistem şifresi
//   #..._isyeri_sifre   işyeri şifresi
//   #..._isyeri_guvenlik güvenlik kodu (captcha, img#guvenlik_kod -> /IsverenSistemi/PG)
const SGK_ALAN = {
  kullanici: 'input[name="username"], #kullaniciIlkKontrollerGiris_username',
  isyeriKod: 'input[name="isyeri_kod"], #kullaniciIlkKontrollerGiris_isyeri_kod',
  sifre: 'input[name="password"], #kullaniciIlkKontrollerGiris_password',
  isyeriSifre: 'input[name="isyeri_sifre"], #kullaniciIlkKontrollerGiris_isyeri_sifre',
  guvenlik: 'input[name="isyeri_guvenlik"], #kullaniciIlkKontrollerGiris_isyeri_guvenlik',
}

// Giriş formundaki captcha görselini (aynı kaynak olduğu için canvas ile)
// base64 PNG olarak alır.
async function sgkCaptchaAl(page) {
  return page.evaluate(() => {
    const img = document.querySelector('img#guvenlik_kod') ||
      [...document.querySelectorAll('img')].find(i => /\/PG(\?|$)/.test(i.getAttribute('src') || '')) ||
      [...document.querySelectorAll('img')].find(i => /(guvenlik|captcha|security)/i.test(`${i.id} ${i.getAttribute('src') || ''}`))
    if (!img) return null
    // Taze kod için yeniden yükle ve yüklenmesini bekle
    const kaynak = (img.getAttribute('src') || '').split('?')[0]
    img.removeAttribute('data-eski')
    return new Promise(resolve => {
      const bitir = () => {
        try {
          if (!img.naturalWidth) return resolve(null)
          const c = document.createElement('canvas')
          c.width = img.naturalWidth
          c.height = img.naturalHeight
          c.getContext('2d').drawImage(img, 0, 0)
          resolve(c.toDataURL('image/png'))
        } catch { resolve(null) }
      }
      if (img.complete && img.naturalWidth) { bitir(); return }
      img.addEventListener('load', bitir, { once: true })
      img.addEventListener('error', () => resolve(null), { once: true })
      // tazele
      try { img.src = kaynak + '?' + Date.now() } catch { /* yoksay */ }
      setTimeout(bitir, 3000)
    })
  }).catch(() => null)
}

async function sgkAlanDoldur(page, secici, deger) {
  if (!deger) return false
  return page.evaluate(({ secici, deger }) => {
    const el = document.querySelector(secici)
    if (!el) return false
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
    setter.call(el, deger)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    return true
  }, { secici, deger }).catch(() => false)
}

async function sgkGirisFormuVarMi(page) {
  return page.evaluate(() => !!document.querySelector('input[name="isyeri_guvenlik"], input[name="username"]')).catch(() => false)
}

// Giriş sonrası SGK işveren panelini bulur. İki yol denenir:
//  1) SGK'nın açtığı yeni sekme (pages/baslangic.jsf) — normal durum.
//  2) Yeni sekme açılmadıysa (popup engellendiyse) aynı sekmede doğrudan
//     baslangic.jsf adresine gitmek; oturum çerezi paylaşıldığı için çalışır.
async function sgkPanelSekmesineGec(page, { log = () => {}, sureMs = 30000 } = {}) {
  const panelMi = async p => {
    try {
      if (p.isClosed?.()) return false
      // Native alert açıkken evaluate donar; bu sekmede de otomatik kapat.
      if (!p.__mubisDialogBagli) {
        p.__mubisDialogBagli = true
        p.on('dialog', d => { d.accept().catch(() => {}) })
      }
      const url = p.url() || ''
      if (!/uyg\.sgk\.gov\.tr/i.test(url)) return false
      const metin = normal(await p.evaluate(() => (document.body?.innerText || '')))
      return /e-?borcu\s*yoktur|hoşgeldiniz|hosgeldiniz|menü|menu/i.test(metin)
    } catch { return false }
  }
  const son = Date.now() + sureMs
  while (Date.now() < son) {
    const sayfalar = await page.browser().pages().catch(() => [])
    for (const p of sayfalar) {
      if (p === page) continue
      if (await panelMi(p)) {
        log('işveren paneli yeni sekmede bulundu:', p.url())
        // Sekme öne gelsin ki tıklama/indirme doğru sayfada olsun.
        try { await p.bringToFront() } catch { /* yoksay */ }
        return p
      }
    }
    // Aynı sekme panel olduysa
    if (await panelMi(page)) return page
    await bekle(700)
  }
  // Yedek: doğrudan panel adresine git (oturum çerezi geçerliyse açılır).
  log('yeni sekme bulunamadı; doğrudan panel adresine gidiliyor')
  try {
    await page.goto('https://uyg.sgk.gov.tr/IsverenSistemi/pages/baslangic.jsf', { waitUntil: 'domcontentloaded', timeout: 60000 })
    await bekle(2500)
    if (await panelMi(page)) return page
  } catch { /* yoksay */ }
  return null
}

async function sgkGirisYap(page, params, deps = {}) {
  const { wafChallengeCoz, captchaCoz, sayfaResimBase64Dom, ilerleme } = deps
  const log = (...a) => console.log('[sgk-borcu-yoktur]', ...a)

  // Paylaşılan profilde kalmış ölü SGK oturum çerezleri "UYGULAMA BAŞLATILDI"
  // ekranının asılı kalmasına yol açabiliyor. Girişten önce temizle.
  try {
    const cerezler = await page.cookies(SGK_GIRIS)
    if (cerezler.length) {
      await page.deleteCookie(...cerezler)
      log('eski SGK çerezleri temizlendi:', cerezler.length)
    }
  } catch (e) { log('çerez temizleme hatası:', e.message) }

  await page.goto(SGK_GIRIS, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await bekle(1500)
  if (wafChallengeCoz) {
    const metin = normal(await sayfaMetni(page))
    if (/robot|dogrulama|doğrulama|guvenlik dogrulama|güvenlik doğrulama/.test(metin) || /waf|challenge|captcha/i.test(page.url())) {
      ilerleme?.('guvenlik-dogrulama', 12)
      await wafChallengeCoz(page, 'sgk-borcu-yoktur').catch(() => {})
      await bekle(1200)
    }
  }

  const kullanici = String(params.kullaniciAdi || '').trim()
  const sistemSifre = String(params.sistemSifre || '').trim()
  const isyeriKodu = String(params.isyeriKodu || '').trim().slice(0, 4)
  const isyeriSifre = String(params.isyeriSifre || '').trim()

  // Giriş formu her hemen gelmeyebilir: WAF/doğrulama sayfası, yavaş yükleme
  // veya SGK'nın geçici hata sayfası araya girebilir. Form görünene kadar
  // kontrol edip gerekirse doğrulamayı çözer, bulunamazsa teşhis loglar.
  {
    const son = Date.now() + 60000
    let hazir = false
    while (Date.now() < son) {
      hazir = await page.evaluate(sel => !!document.querySelector(sel), SGK_ALAN.kullanici).catch(() => false)
      if (hazir) break
      const metin = normal(await sayfaMetni(page).catch(() => ''))
      if (/uygulama\s*baslatildi|uygulama başlatıldı/i.test(metin)) {
        // SGK açılış ekranı asılı kaldıysa sayfayı yenilemek genelde formu getirir.
        log('SGK açılış ekranı asılı kaldı; yenileniyor')
        try { await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }) } catch { /* yoksay */ }
        await bekle(3000)
        continue
      }
      if (/robot|dogrulama|doğrulama|guvenlik dogrulama|güvenlik doğrulama|lutfen bekleyiniz|lütfen bekleyiniz/i.test(metin) || /waf|challenge/i.test(page.url())) {
        log('giriş formu yok; doğrulama/bekleme sayfası algılandı, çözülüyor:', page.url())
        if (wafChallengeCoz) await wafChallengeCoz(page, 'sgk-borcu-yoktur').catch(() => {})
        else try { await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 }) } catch { /* yoksay */ }
        await bekle(2000)
        continue
      }
      await bekle(1000)
    }
    if (!hazir) {
      const tehis = await page.evaluate(() => ({
        url: location.href,
        metin: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 500),
        alanlar: [...document.querySelectorAll('input')].map(i => i.name || i.id).filter(Boolean).slice(0, 20),
      })).catch(e => ({ hata: e.message }))
      log('giriş formu bulunamadı; teşhis:', JSON.stringify(tehis).slice(0, 1200))
      throw new Error('SGK: giriş formu yüklenmedi (doğrulama sayfası veya SGK erişim hatası). Teşhis loguna bakın.')
    }
  }
  ilerleme?.('kimlik-dolduruluyor', 25)

  // Şifre alanları SGK tarafında en fazla 10 karakter kabul eder; kesilirse
  // giriş reddedilir. Bunu baştan bildir.
  if (sistemSifre.length > 10 || isyeriSifre.length > 10) {
    throw new Error('SGK: şifreler en fazla 10 karakter olabilir; kayıtlı şifre çok uzun. Müşteri kartındaki SGK şifrelerini kontrol edin.')
  }

  const captchaVar = await page.evaluate(() => !!document.querySelector('input[name="isyeri_guvenlik"]')).catch(() => false)
  log('captcha alanı:', captchaVar, '| şifre uzunlukları:', sistemSifre.length, isyeriSifre.length)

  let sonMesaj = ''
  for (let deneme = 1; deneme <= 5; deneme++) {
    durdurmaKontrol(deps)
    ilerleme?.(captchaVar ? 'captcha-cozuluyor' : 'giris-yapiliyor', 30 + deneme * 8)

    await sgkAlanDoldur(page, SGK_ALAN.kullanici, kullanici)
    await sgkAlanDoldur(page, SGK_ALAN.isyeriKod, isyeriKodu)
    await sgkAlanDoldur(page, SGK_ALAN.sifre, sistemSifre)
    await sgkAlanDoldur(page, SGK_ALAN.isyeriSifre, isyeriSifre)

    if (captchaVar) {
      let b64 = await sgkCaptchaAl(page)
      if (!b64 && sayfaResimBase64Dom) {
        b64 = await sayfaResimBase64Dom(page, '/IsverenSistemi/PG').catch(() => null)
      }
      if (!b64) throw new Error('SGK: güvenlik kodu görseli okunamadı.')
      const cozum = await captchaCoz(b64, 'alfanumerik').catch(() => null)
      const kod = String(cozum?.kod || '').trim()
      log(`captcha deneme ${deneme}:`, kod ? `kod=${kod} (${cozum.yontem})` : 'okunamadı')
      if (!kod) throw new Error('SGK: güvenlik kodu (captcha) okunamadı. 2captcha bakiyesi veya OCR başarısız.')
      const yazildi = await sgkAlanDoldur(page, SGK_ALAN.guvenlik, kod)
      if (!yazildi) throw new Error('SGK: güvenlik kodu alanı doldurulamadı.')
    }

    // Gönder
    const tikla = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button, input[type="submit"], input[type="button"]')]
        .find(b => /giri[sş]\s*yap/i.test((b.innerText || b.value || '').trim()))
      if (btn) { btn.click(); return 'buton' }
      const form = document.querySelector('form#kullaniciIlkKontrollerGiris') || document.querySelector('form')
      if (form) { form.requestSubmit ? form.requestSubmit() : form.submit(); return 'form' }
      return null
    }).catch(() => null)
    log(`giriş denemesi ${deneme}: gönderim=`, tikla)

    // Sonuç bekle: form kayboldu mu / hata mesajı var mı
    let basarili = false
    for (let i = 0; i < 30; i++) {
      await bekle(700)
      durdurmaKontrol(deps)
      const halaForm = await sgkGirisFormuVarMi(page)
      const metin = normal(await sayfaMetni(page))
      if (!halaForm) { basarili = true; break }
      const hataVar = /guvenlik kod|şifre|sifre|kullanici adi|kullanıcı adı/.test(metin) && /hatali|hatalı|gecersiz|geçersiz|reddedildi|yanlis|yanlış/.test(metin)
      if (hataVar) { sonMesaj = metin.slice(0, 300); break }
    }
    if (basarili) {
      log('giriş başarılı, url:', page.url())
      // WAF / ara doğrulama ekranı çıkabilir
      if (wafChallengeCoz) {
        const metin = normal(await sayfaMetni(page))
        if (/guvenlik dogrulama|güvenlik doğrulama|robot/.test(metin)) {
          await wafChallengeCoz(page, 'sgk-borcu-yoktur').catch(() => {})
          await bekle(1500)
        }
      }
      // KRİTİK: SGK giriş sonrası işveren panelini YENİ SEKMEDE açar
      // (pages/baslangic.jsf). Asıl sekme yalnızca "UYGULAMA BAŞLATILDI"
      // yazısında kalır; menü (E-BORCU YOKTUR) yeni sekmededir. Bu yüzden
      // menü burada aranırsa hiç bulunamıyordu.
      const panel = await sgkPanelSekmesineGec(page, { log })
      return panel || page
    }
    log(`giriş denemesi ${deneme} başarısız; mesaj:`, sonMesaj.slice(0, 160) || '(mesaj yok)')
    // Captcha yenilenmiş olabilir; döngü başında tekrar alınır.
    await bekle(800)
  }

  if (/guvenlik kod|captcha/i.test(sonMesaj)) throw new Error('SGK: güvenlik kodu (captcha) 5 denemede geçilemedi.')
  throw new Error('SGK: giriş bilgileri reddedildi (kullanıcı kodu / şifre / işyeri bilgileri hatalı). Müşteri kartındaki SGK bilgilerini kontrol edin.')
}

// SGK İşveren Sistemi "E-BORCU YOKTUR" alt menüsü. Her işlem ayrı bir action
// adresidir (dropdown DEĞİL). Bu adresler canlı panelden doğrulandı.
const SGK_ISLEM_LINK = {
  'ihalelere katılmak için': '/IsverenSistemi/internetLinkIAIIBYEB.action;',
  'ihale konusu olmayan türkiye geneli': '/IsverenSistemi/internetLinkIAIOTGBYEB.action;',
  'ihale konusu olmayan tek işyeri': '/IsverenSistemi/internetLinkIAIOTIBYEB.action;',
  "kosgeb'e verilmek üzere": '/IsverenSistemi/internetLinkIAKBYEB.action;',
  "tübitak'a verilmek üzere": '/IsverenSistemi/internetLinkIATBYEB.action;',
  "hazine ve maliye bakanlığı'na verilmek üzere": '/IsverenSistemi/internetLinkIAHBYEB.action;',
  'sanayi ve teknoloji bakanlığı’na verilmek üzere': '/IsverenSistemi/internetLinkIASBYEB.action;',
  'sanayi ve teknoloji bakanlığı\'na verilmek üzere': '/IsverenSistemi/internetLinkIASBYEB.action;',
  'kredi garanti fonuna verilmek üzere': '/IsverenSistemi/internetLinkIAKGFBYEB.action;',
  'e-borcu yoktur belgesi kontrol': '/IsverenSistemi/internetLinkIAKU.action;',
}

function sgkIslemLinki(islem) {
  const anahtar = normal(islem)
  if (SGK_ISLEM_LINK[anahtar]) return SGK_ISLEM_LINK[anahtar]
  // Gevşek eşleşme (aksan/noktalama farkları)
  const sadeles = s => s.replace(/[^a-z0-9]/g, '')
  const hedef = sadeles(anahtar)
  for (const [k, v] of Object.entries(SGK_ISLEM_LINK)) {
    const kk = sadeles(k)
    if (kk.includes(hedef) || hedef.includes(kk)) return v
  }
  return null
}

// İşlem sayfasını içeren iframe/frame'i bulur (SGK içeriği YeniSistem
// uygulamasında, panelin iframe'inde açılır). Tarih/form içeren "güçlü"
// frame tercih edilir; yalnız submit olan frame son çare olarak alınır
// (aksi halde panel menü frame'i yanlışlıkla seçilebiliyordu).
async function sgkIslemFrameBul(page, { sureMs = 45000 } = {}) {
  const son = Date.now() + sureMs
  let zayif = null
  while (Date.now() < son) {
    for (const f of page.frames()) {
      if (!/YeniSistem|EBorcuYoktur/i.test(f.url() || '')) continue
      const durum = await f.evaluate(() => ({
        guclu: !!document.querySelector('form#ihaleIcinBorcuYoktur, #datepicker_sorgu_tarih'),
        zayif: !!document.querySelector('input[type="submit"], input[type="image"], button'),
      })).catch(() => null)
      if (!durum) continue
      if (durum.guclu) return f
      if (durum.zayif && !zayif) zayif = f
    }
    await bekle(700)
  }
  return zayif
}

// Panelde işlem bağlantısını bulup tıklar. JSF panel menüsünde bağlantılar
// kapalı menüde de DOM'da durur; doğrudan href ile tıklamak güvenilirdir.
async function sgkIslemLinkineTikla(page, islem) {
  const yol = sgkIslemLinki(islem)
  const normIslem = normal(islem)
  return page.evaluate(({ yol, normIslem }) => {
    const temiz = s => String(s || '').replace(/\s+/g, ' ').trim()
    const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
    const linkler = [...document.querySelectorAll('a[href*="internetLink"]')]
    let hedef = null
    if (yol) hedef = linkler.find(a => (a.getAttribute('href') || '').includes(yol.replace('/IsverenSistemi/', '')))
    if (!hedef) hedef = linkler.find(a => norm(temiz(a.textContent)) === normIslem)
    if (!hedef) {
      // Gevşek: ilk 3 kelime eşleşmesi
      const parca = normIslem.split(' ').slice(0, 3).join(' ')
      hedef = linkler.find(a => norm(temiz(a.textContent)).includes(parca))
    }
    if (!hedef) return { ok: false, mevcut: linkler.map(a => temiz(a.textContent)).slice(0, 20) }
    const bilgi = { ok: true, metin: temiz(hedef.textContent), href: hedef.getAttribute('href') }
    hedef.scrollIntoView({ block: 'center' })
    hedef.click()
    return bilgi
  }, { yol, normIslem }).catch(e => ({ ok: false, hata: e.message }))
}

// İşlem sayfasındaki tarih alanını doldurup "Borç Sorgula" düğmesine basar.
// SGK sayfası asenkron yüklendiği için düğme hemen olmayabilir; birkaç saniye
// boyunca dener, bulamazsa sayfadaki kontrolleri log'layarak hata verir.
async function sgkSorguyuCalistir(frame, { log = () => {} } = {}) {
  const bugun = new Date()
  const tarih = `${String(bugun.getDate()).padStart(2, '0')}.${String(bugun.getMonth() + 1).padStart(2, '0')}.${bugun.getFullYear()}`
  const son = Date.now() + 25000
  let tetik = false
  let tarihYazildi = false
  while (Date.now() < son && !tetik) {
    if (!tarihYazildi) {
      tarihYazildi = await frame.evaluate((tarih) => {
        const el = document.querySelector('#datepicker_sorgu_tarih, input[name="sorguTarihi"], input[name="sorgu_tarihi"]')
        if (!el) return false
        const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
        setter.call(el, tarih)
        el.dispatchEvent(new Event('input', { bubbles: true }))
        el.dispatchEvent(new Event('change', { bubbles: true }))
        return true
      }, tarih).catch(() => false)
    }
    tetik = await frame.evaluate(() => {
      const temiz = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
      const dugmeler = [...document.querySelectorAll('input[type="submit"], input[type="button"], input[type="image"], button, a, [onclick]')]
      // Puan: tam "SORGULA"/"Borç Sorgula" en iyi; içinde geçen alternatif.
      const puanla = d => {
        const deger = temiz(d.value || d.innerText || d.textContent || d.alt || d.title || '')
        const kaynak = temiz(d.getAttribute('src') || d.getAttribute('href') || d.getAttribute('onclick') || '')
        if (/^bor[cç] sorgula$/.test(deger)) return 3
        if (/^sorgula$/.test(deger)) return 2
        if (/sorgula/.test(deger) || /sorgula/.test(kaynak)) return 1
        return 0
      }
      const adaylar = dugmeler.map(d => ({ d, p: puanla(d) })).filter(x => x.p > 0)
      if (!adaylar.length) return false
      adaylar.sort((a, b) => b.p - a.p)
      const hedef = adaylar[0].d
      hedef.scrollIntoView({ block: 'center' })
      hedef.click()
      return true
    }).catch(() => false)
    if (!tetik) await bekle(1000)
  }
  log('borç sorgusu tetiklendi:', tetik, '| tarih:', tarih, '| tarihAlanı:', tarihYazildi)
  // Sayfa zaten sonuç ekranındaysa (ör. işlem doğrudan sonucu gösteriyor ya
  // da sorgu otomatik çalıştı) "Borç Sorgula" düğmesi olmayabilir; bu durumda
  // sonuç var kabul et.
  if (!tetik) {
    const sonucVar = await frame.evaluate(() => {
      const metin = (document.body?.innerText || '').replace(/\s+/g, ' ')
      return /sorgulama sonucu|bor[cç] durumu|genel toplam/i.test(metin) ||
        [...document.querySelectorAll('input[type="submit"], button')].some(b => /pdf d[oö]k[uü]m al/i.test(b.value || b.innerText || ''))
    }).catch(() => false)
    if (sonucVar) {
      log('sorgula düğmesi yok ama sonuç ekranı zaten mevcut')
      tetik = true
    }
  }
  if (!tetik) {
    // Teşhis: bulunamadıysa sayfadaki kontrolleri ve metnin başını logla
    const tehis = await frame.evaluate(() => ({
      url: location.href,
      metin: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 400),
      kontroller: [...document.querySelectorAll('input, button, a, [onclick]')]
        .map(d => `${d.tagName}${d.type ? '[' + d.type + ']' : ''}=${String(d.value || d.innerText || d.alt || d.id || '').trim().slice(0, 40)}`)
        .filter(s => !s.endsWith('=')).slice(0, 30),
    })).catch(e => ({ hata: e.message }))
    log('sorgula butonu bulunamadı; teşhis:', JSON.stringify(tehis).slice(0, 1400))
  }
  return { tetik, tarih }
}

// Sorgu sonucunu bekler. SGK, sonucu bazen iframe'de bazen yeni pencerede
// gösterir; bu yüzden ana sayfa + tüm frame'ler + tüm sekmeler taranır.
// Döner: { ok, frame, metin } veya { ok:false, hata }
async function sgkSonucuBekle(page, ilkFrame, { sureMs = 90000 } = {}) {
  const son = Date.now() + sureMs
  let sonMetin = ''
  while (Date.now() < son) {
    const adaylar = []
    // Ana sayfa + kendi frame'leri
    adaylar.push(...page.frames())
    // Tarayıcıdaki diğer sekmeler (SGK yeni pencere açmış olabilir)
    const sayfalar = await page.browser().pages().catch(() => [])
    for (const p of sayfalar) {
      if (p === page) continue
      adaylar.push(...p.frames())
    }
    // İlk frame'i öne al (en olası yer)
    const sirali = [ilkFrame, ...adaylar.filter(f => f !== ilkFrame)]

    for (const f of sirali) {
      if (!f || f.isDetached?.()) continue
      let metin = ''
      try {
        metin = await f.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim())
      } catch { continue }
      if (!metin) continue
      sonMetin = metin
      const n = normal(metin)
      // SGK sonuç ekranı: "SORGULAMA SONUCU ... borcu yoktur / borç durumu".
      // Düğmeler <input type=submit> olduğu için innerText'te görünmez;
      // bu yüzden ayrıca düğme değerlerini de okuyoruz.
      const sonucVar = /sorgulama sonucu|sorgulama sonu|borç durumu|borc durumu/.test(n)
      if (sonucVar) {
        const dugmeVar = await f.evaluate(() => [...document.querySelectorAll('input[type="submit"], button, a')]
          .some(e => /pdf|döküm|dokum|barkod/i.test(`${e.value || ''} ${e.innerText || ''} ${e.id || ''}`))).catch(() => false)
        if (dugmeVar || /borcu yoktur|borc yoktur/.test(n)) return { ok: true, frame: f, metin }
      }
      if (/sistem hatasi|beklenmeyen bir hata|yetkiniz yok|oturumunuz sonlan/.test(n)) {
        return { ok: false, hata: metin.slice(0, 300) }
      }
    }
    await bekle(1000)
  }
  return { ok: false, hata: 'borç sorgusu sonucu zamanında alınamadı.', metin: sonMetin.slice(0, 300) }
}

// Döküm tipine göre doğru PDF düğmesini seçer.
//  * Barkodlu   -> eBorcuYazdirPdfOlustur (resmî barkodlu döküm)
//  * Barkodsuz  -> htmlDuzenleIsyeriBaslikliPdfOlustur
//  * Barkodlu/Barkodsuz Döküm -> barkodlu (resmî belge)
async function sgkPdfDugmesineBas(frame, dokumTipi) {
  const tip = normal(dokumTipi)
  return frame.evaluate((tip) => {
    const temiz = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
    const adaylar = [...document.querySelectorAll('input[type="submit"], input[type="button"], button, a')]
    const barkodlu = adaylar.find(d => /eborcu.*pdf|barkodlu.*pdf/.test(String(d.id || '').toLowerCase()) || /barkodlu/.test(temiz(d.value || d.innerText)))
    const barkodsuz = adaylar.find(d => /html.*pdf|isyeri.*pdf/.test(String(d.id || '').toLowerCase()) || /^pdf döküm al$|^pdf dokum al$/.test(temiz(d.value || d.innerText)))
    let hedef = null
    if (tip.includes('barkodsuz') && !tip.includes('barkodlu/')) hedef = barkodsuz
    else hedef = barkodlu || barkodsuz
    if (!hedef) return { ok: false, mevcut: adaylar.map(d => temiz(d.value || d.innerText)).filter(Boolean).slice(0, 15) }
    hedef.scrollIntoView({ block: 'center' })
    hedef.click()
    return { ok: true, secilen: (hedef.value || hedef.innerText || '').trim(), id: hedef.id }
  }, tip).catch(e => ({ ok: false, hata: e.message }))
}

// SGK döküm düğmesi aslında bir JSF form submit'idir (yeni pencere/indirme
// davranışı tarayıcıya göre değişir, headless'ta güvenilmez). Bu yüzden
// formu doğrudan POST edip yanıtın PDF olup olmadığına bakıyoruz.
// (ViewState + tüm gizli alanlar FormData ile gider; çerezler aynı origin.)
async function sgkPdfFormPost(frame, dokumTipi) {
  const tip = normal(dokumTipi)
  return frame.evaluate(async (tip) => {
    const form = document.querySelector('form#ihaleIcinBorcKontrol')
      || [...document.querySelectorAll('form')].find(f => /(EBorcuYoktur|BorcKontrol)/i.test(f.id + ' ' + (f.action || '')))
      || document.querySelector('form')
    if (!form) return { ok: false, hata: 'form bulunamadı' }

    const fd = new FormData(form)
    // Döküm tipi: barkodlu = resmî barkodlu döküm; barkodsuz = başlıklı PDF.
    const barkodsuz = tip.includes('barkodsuz') && !tip.includes('barkodlu/')
    const eylem = barkodsuz ? 'htmlDuzenleIsyeriBaslikliPdfOlustur' : 'eBorcuYazdirPdfOlustur'
    if (!fd.has('action:' + eylem)) {
      // Bazı sürümlerde buton adı farklı olabilir; mevcut action'ları dene.
      const adlar = [...form.querySelectorAll('input[type=submit]')]
        .map(i => i.name).filter(n => /^action:/.test(n))
      const secili = adlar.find(n => barkodsuz ? /html|duzenle/i.test(n) : /barkod|yazdir/i.test(n)) || adlar[0]
      if (!secili) return { ok: false, hata: 'döküm düğmesi yok', adlar }
      fd.set(secili, '')
    } else {
      fd.set('action:' + eylem, '')
    }
    // Barkodsuz dökümde sayfa HTML'i 'deger' alanına konur.
    if (barkodsuz && fd.has('deger')) fd.set('deger', document.documentElement.outerHTML)

    let yanit
    try {
      yanit = await fetch(form.action, { method: 'POST', body: fd, credentials: 'include' })
    } catch (e) {
      return { ok: false, hata: 'istek hatası: ' + e.message }
    }
    if (!yanit.ok) return { ok: false, hata: 'HTTP ' + yanit.status }
    const buf = await yanit.arrayBuffer()
    const bayt = new Uint8Array(buf)
    const imza = String.fromCharCode.apply(null, bayt.subarray(0, 5))
    if (imza !== '%PDF-') {
      const ct = yanit.headers.get('content-type') || ''
      const metin = new TextDecoder('iso-8859-9').decode(bayt.subarray(0, 400)).replace(/\s+/g, ' ')
      return { ok: false, hata: 'yanıt PDF değil', contentType: ct, boyut: bayt.length, metin }
    }
    // Base64 (büyük dosyada parça parça; spread stack taşmasın).
    let ikili = ''
    const parca = 8192
    for (let i = 0; i < bayt.length; i += parca) {
      ikili += String.fromCharCode.apply(null, bayt.subarray(i, i + parca))
    }
    return { ok: true, base64: btoa(ikili), boyut: bayt.length }
  }, tip).catch(e => ({ ok: false, hata: e.message }))
}

async function sgkBorcuYokturBelgesi(page, params, deps = {}) {
  const { ilerleme, indirmeKlasoru } = deps
  const log = (...a) => console.log('[sgk-borcu-yoktur]', ...a)
  // Giriş, işveren panelinin bulunduğu sekmeyi döndürür (SGK yeni sekme açar).
  page = (await sgkGirisYap(page, params, deps)) || page
  ilerleme?.('e-borcu-yoktur-aciliyor', 55)
  durdurmaKontrol(deps)

  // İşlem bir dropdown değil; E-BORCU YOKTUR alt menüsündeki bağlantıdır.
  // Her işlem kendi action adresine gider (SGK İşveren Sistemi yapısı).
  if (!sgkIslemLinki(params.islem)) {
    throw new Error(`SGK: "${params.islem}" işlemi tanınmadı. E-Borcu Yoktur işlemlerinden birini seçin.`)
  }

  // Belge kontrol işlemi PDF üretmez; ayrı bir ekranı vardır.
  const kontrolIslemi = /belgesi kontrol/i.test(String(params.islem || ''))

  // Menü kapalıysa başlığa bir kez tıklayıp içeriği görünür yap (tıklama
  // kapalı bağlantıda da çalışır, ama görünür olması hata ayıklamayı kolaylaştırır).
  await metneTikla(page, ['E-BORCU YOKTUR']).catch(() => {})
  await bekle(800)

  let linkSonuc = { ok: false }
  const linkSonu = Date.now() + 60000
  while (Date.now() < linkSonu) {
    durdurmaKontrol(deps)
    linkSonuc = await sgkIslemLinkineTikla(page, params.islem)
    if (linkSonuc.ok) break
    await bekle(1500)
  }
  if (!linkSonuc.ok) {
    const mevcut = Array.isArray(linkSonuc.mevcut) ? linkSonuc.mevcut.join(' | ') : ''
    throw new Error(`SGK: "${params.islem}" bağlantısı bulunamadı. Panelde görünen işlemler: ${mevcut || 'yok'}`)
  }
  log('işlem açıldı:', linkSonuc.metin)
  ilerleme?.('islem-sayfasi-aciliyor', 65)
  await bekle(2500)

  // İşlem sayfası panelin iframe'inde (YeniSistem) açılır.
  const frame = await sgkIslemFrameBul(page, { sureMs: 60000 })
  if (!frame) {
    const acikFrameUrl = page.frames().map(f => f.url()).join(' , ')
    throw new Error('SGK: e-Borcu Yoktur işlem sayfası açılamadı. Açık çerçeveler: ' + acikFrameUrl)
  }
  durdurmaKontrol(deps)
  ilerleme?.('sorgulaniyor', 75)

  if (kontrolIslemi) {
    // Belge kontrol: barkod girilip sorgulanır, PDF üretilmez.
    const metin = await frame.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim()).catch(() => '')
    return {
      ok: true,
      base64: null,
      metin: metin.slice(0, 1500) || 'E-Borcu Yoktur Belgesi Kontrol ekranı açıldı.',
      dosyaAdi: null,
    }
  }

  const sorgu = await sgkSorguyuCalistir(frame, { log })
  if (!sorgu.tetik) {
    throw new Error('SGK: "Borç Sorgula" düğmesi bulunamadı (işlem sayfası beklenen yapıda değil).')
  }

  const sonuc = await sgkSonucuBekle(page, frame, { sureMs: 90000 })
  if (!sonuc.ok) throw new Error('SGK: ' + (sonuc.hata || 'borç sorgusu tamamlanamadı.'))
  log('sorgu sonucu alındı')
  durdurmaKontrol(deps)
  ilerleme?.('pdf-indiriliyor', 90)

  // PDF'i yakala: düğme ya doğrudan application/pdf yanıtı üretir ya da
  // yeni sekme/dosya indirmesi başlatır (pdfYakala üçünü de izler).
  // PDF: önce formu doğrudan POST et (güvenilir). Olmazsa tarayıcı
  // yanıt/indirme yakalamaya düş (pdfYakala).
  const sonucFrame = sonuc.frame || frame
  let pdf = null
  const post = await sgkPdfFormPost(sonucFrame, params.dokumTipi)
  if (post.ok && post.base64) {
    log('PDF form POST ile alındı, boyut:', post.boyut)
    pdf = Buffer.from(post.base64, 'base64')
  } else {
    log('form POST başarısız:', JSON.stringify({ hata: post.hata, contentType: post.contentType, boyut: post.boyut, metin: post.metin }).slice(0, 300))
    // Yedek yol: düğmeye bas ve tarayıcı yanıtını/indirmesini yakala.
    const sonucPage = (typeof sonucFrame.page === 'function' ? sonucFrame.page() : null) || frame.page?.() || page
    let pdfBasildi = false
    pdf = await pdfYakala(sonucPage, indirmeKlasoru, async () => {
      const bas = await sgkPdfDugmesineBas(sonucFrame, params.dokumTipi)
      if (!bas.ok) {
        const mevcut = Array.isArray(bas.mevcut) ? bas.mevcut.join(' | ') : ''
        throw new Error(`SGK: PDF döküm düğmesi bulunamadı. Ekrandaki düğmeler: ${mevcut || 'yok'}`)
      }
      pdfBasildi = true
      log('pdf düğmesi:', bas.secilen || bas.id)
    }, { etiket: 'SGK e-Borcu Yoktur', sureMs: 90000, iptalKontrol: deps.iptalKontrol })
    if (!pdfBasildi) { /* pdf yakalandi */ }
  }
  ilerleme?.('tamamlandi', 100)
  return {
    ok: true,
    base64: pdf.toString('base64'),
    dosyaAdi: dosyaAdiTemizle(`SGK_e-Borcu_Yoktur_${new Date().toISOString().slice(0, 10)}`, 'SGK_Borcu_Yok') + '.pdf',
  }
}

// ==== DVS "Seri:B Sıra No:21 Tahsilat Genel Tebliği" tecil API'si ===========
// DVS'teki "Yapılandırma ve Tecil İşlemleri > Seri:B Sıra No:21 Tahsilat
// Tebliği Kapsamında Tecil Dilekçesi" sihirbazı bir SPA'dır. Sihirbazın attığı
// adımlar doğrudan API üzerinden yürütülür (DOM tıklaması yok):
//   GET  /on-kontrol
//   GET  /borca-gore-vergi-daireleri-list-seri-b-sira-yirmi-bir
//   GET  /borc-sorgula?vdKodu=...
//   GET  /sms/send-sms[ -with-no ]?islemTuru=115
//   POST /dilekce-kaydet  (multipart; data=JSON, ekler=dosyalar)
// SMS kodu kullanıcıdan (Mubis paneli) alınır; iş bu sırada bekler.
const DVS_API_KOK = 'https://dijital.gib.gov.tr/apigateway/api'
const DVS_TECIL_SAYFASI = 'https://dijital.gib.gov.tr/portal/seri-b-sira-no-21-tahsilat-tebligi-kapsaminda-tecil-dilekcesi'
const DVS_SMS_ISLEM_TURU = 115 // B21_TAHSILAT_GENEL_TEBLIG_DILEKCESI

async function dvsTecilToken(page, { iptalKontrol } = {}) {
  // Giriş sonrası gelebilecek telefon güncelleme ekranını geç.
  const gecti = await dvsTelefonEkraniniGec(page, { iptalKontrol })
  if (!gecti) throw telefonGuncellemeHatasi('DVS, kayıtlı cep telefonunun onaylanmasını istiyor (ek SMS onayı). Müşterinin DVS telefon bilgisi bir kez onaylandıktan sonra tecil işlemi yapılabilir.')

  const oku = () => page.evaluate(() => {
    try { return sessionStorage.getItem('token') || localStorage.getItem('token') || null } catch { return null }
  }).catch(() => null)

  let token = await oku()
  let gezindi = false
  if (!token) {
    await dvsSayfasinaGit(page, DVS_TECIL_SAYFASI)
    gezindi = true
    const son = Date.now() + 45000
    while (Date.now() < son) {
      if (typeof iptalKontrol === 'function' && iptalKontrol() === true) {
        throw Object.assign(new Error(DURDURULDU_MESAJI), { kod: 'durduruldu' })
      }
      token = await oku()
      if (token) break
      await bekle(600)
    }
  }
  if (!token) throw new Error('DVS: tecil için oturum anahtarı (Bearer) alınamadı; tecil sayfası açılamamış olabilir.')
  // SPA sayfası kendi on-kontrol / vergi dairesi isteklerini atar. Bu istekler
  // bitmeden bizim çağrımız 422 alabiliyor; kısa bir oturma beklemesi yapılır.
  if (gezindi) await bekle(2500)
  return { authorization: 'Bearer ' + token, 'ui-client': 'fe' }
}

async function dvsTecilGet(page, basliklar, yol) {
  if (!basliklar?.authorization) throw new Error('DVS: oturum anahtarı (Bearer) alınamadı.')
  return page.evaluate(async ({ url, auth, uiClient }) => {
    const bas = { Accept: 'application/json, text/plain, */*', authorization: auth }
    if (uiClient) bas['ui-client'] = uiClient
    const r = await fetch(url, { method: 'GET', credentials: 'include', headers: bas })
    const metin = await r.text()
    let json = null
    try { json = metin ? JSON.parse(metin) : null } catch { /* metin kalsın */ }
    return { status: r.status, json, metin: json ? null : metin.slice(0, 400) }
  }, { url: DVS_API_KOK + yol, auth: basliklar.authorization, uiClient: basliklar['ui-client'] })
}

async function dvsTecilGetOrThrow(page, basliklar, yol) {
  const y = await dvsTecilGet(page, basliklar, yol)
  if (y.status === 401 || y.status === 403) {
    throw new Error('DVS: tecil için oturum yetkisi reddedildi (HTTP ' + y.status + ').')
  }
  if (y.status !== 200 || y.json === null) {
    throw new Error('DVS: istek başarısız (HTTP ' + y.status + ')' + (y.metin ? ': ' + y.metin : ''))
  }
  return y.json
}

// DVS yanıt gövdesindeki hata mesajlarını okunur metne çevirir.
function dvsTecilHataMetni(yanit) {
  const mesajlar = Array.isArray(yanit?.json?.messages) ? yanit.json.messages : []
  const metin = mesajlar.map(m => m && (m.text || m.code)).filter(Boolean).join(' | ')
  if (metin) return metin
  if (yanit?.json?.message) return String(yanit.json.message)
  if (yanit?.json?.error) return String(yanit.json.error)
  if (yanit?.metin) return yanit.metin
  return ''
}

// DVS bazen sayfa yüklenirken SPA'nın kendi istekleriyle çakışınca 422/429/5xx
// döndürüyor. Bu geçici hatalarda kısa beklemeyle birkaç kez yeniden denenir.
async function dvsTecilGetDene(page, basliklar, yol, { deneme = 4, iptalKontrol } = {}) {
  let son
  for (let i = 0; i < deneme; i++) {
    if (typeof iptalKontrol === 'function' && iptalKontrol() === true) {
      throw Object.assign(new Error(DURDURULDU_MESAJI), { kod: 'durduruldu' })
    }
    son = await dvsTecilGet(page, basliklar, yol)
    if (son.status === 401 || son.status === 403) return son
    if (son.status === 200 && son.json !== null) return son
    const gecici = son.status === 422 || son.status === 429 || son.status >= 500 || son.status === 0
    if (!gecici) return son
    await bekle(1500 + i * 1500)
  }
  return son
}

// on-kontrol yanıtı bazı ortamlarda { data: {...} } ile sarılabiliyor.
// DVS arayüzü de aynı eşlemeyi yapar: 2,3,31,41,150,153 -> BELEDIYE, diğer -> DIGER
const DVS_BELEDIYE_TIPLERI = new Set([2, 3, 31, 41, 150, 153])
function dvsTecilOnKontrolCoz(json) {
  const j = json && typeof json === 'object' ? json : {}
  const ic = j.data && typeof j.data === 'object' && j.data.mukellefTipi !== undefined ? j.data : j
  const hamTip = ic.mukellefTipi
  const tur = DVS_BELEDIYE_TIPLERI.has(Number(hamTip)) ? 'BELEDIYE' : 'DIGER'
  return {
    mukellefTipi: tur,
    mukellefTipiKod: hamTip,
    defterTuru: ic.defterTuru,
    basvuruYapabilirMi: ic.basvuruYapabilirMi === true,
    aciklama: ic.aciklama || ic.mesaj || '',
    ham: ic,
  }
}

function dvsTecilBorcCoz(json) {
  const j = json && typeof json === 'object' ? json : {}
  const b = j.data && typeof j.data === 'object' && (j.data.toplamBorc !== undefined || j.data.toplamKdvBsmvBorc !== undefined) ? j.data : j
  const sayi = v => { const n = Number(v); return Number.isFinite(n) ? n : 0 }
  const kdv = b.toplamKdvBsmvBorc || {}
  const diger = b.toplamDigerBorc || {}
  const plaka = b.toplamPlakaBorc || {}
  return {
    toplamBorc: sayi(b.toplamBorc),
    toplamKdvBsmvBorc: { borc: sayi(kdv.borc), taksit: kdv.taksit || '' },
    toplamDigerBorc: { borc: sayi(diger.borc), taksit: diger.taksit || '' },
    toplamPlakaBorc: { borc: sayi(plaka.borc), taksit: plaka.taksit || '' },
    plakaBorcListesi: Array.isArray(b.plakaBorcListesi) ? b.plakaBorcListesi : [],
  }
}

function dvsTecilYuvarla(n) {
  return Math.round((Number(n) || 0) * 100) / 100
}

function dvsTecilTaksitSinirla(deger, borc, enFazla) {
  if (!(Number(borc) > 0)) return 0
  const n = Number(String(deger == null ? '' : deger).replace(/[^\d]/g, '')) || 0
  if (!n) return 0
  return Math.max(1, Math.min(Number(enFazla) || 72, Math.round(n)))
}

// Sihirbazın 1. ve 2. adım verisini (on-kontrol + vergi dairesi listesi + istenirse
// borç dökümü) SALT OKUR. Hiçbir başvuru/SMS işlemi yapmaz.
// Token'ı tazeler: tecil sayfasına gidip SPA'nın oturmasını bekler.
async function dvsTecilBasliklariYenile(page, { iptalKontrol } = {}) {
  const gecti = await dvsTelefonEkraniniGec(page, { iptalKontrol })
  if (!gecti) throw telefonGuncellemeHatasi('DVS, kayıtlı cep telefonunun onaylanmasını istiyor (ek SMS onayı).')
  await dvsSayfasinaGit(page, DVS_TECIL_SAYFASI)
  await bekle(3000)
  const token = await page.evaluate(() => {
    try { return sessionStorage.getItem('token') || localStorage.getItem('token') || null } catch { return null }
  }).catch(() => null)
  if (!token) throw new Error('DVS: tecil için oturum anahtarı (Bearer) alınamadı.')
  if (typeof iptalKontrol === 'function' && iptalKontrol() === true) {
    throw Object.assign(new Error(DURDURULDU_MESAJI), { kod: 'durduruldu' })
  }
  return { authorization: 'Bearer ' + token, 'ui-client': 'fe' }
}

async function dvsTecilBilgi(page, params, { ilerleme, iptalKontrol, beklenenVkn } = {}) {
  const deps = { iptalKontrol }
  ilerleme?.('tedbir-onkontrol', 15)
  durdurmaKontrol(deps)
  let basliklar = await dvsTecilToken(page, deps)

  ilerleme?.('on-kontrol-okunuyor', 30)
  let onK = await dvsTecilGetDene(page, basliklar, '/yapilandirma-seri-b-sira-yirmi-bir/on-kontrol', { iptalKontrol })
  if (onK.status !== 200 || onK.json === null) {
    // Geçici 422/5xx: sayfayı yenileyip taze token ile bir kez daha dene.
    basliklar = await dvsTecilBasliklariYenile(page, deps)
    onK = await dvsTecilGetDene(page, basliklar, '/yapilandirma-seri-b-sira-yirmi-bir/on-kontrol', { iptalKontrol })
  }
  if (onK.status === 401 || onK.status === 403) throw new Error('DVS: tecil için oturum yetkisi reddedildi (HTTP ' + onK.status + ').')
  if (onK.status !== 200 || onK.json === null) {
    throw new Error('DVS: ön kontrol alınamadı (HTTP ' + onK.status + ')' + (dvsTecilHataMetni(onK) ? ': ' + dvsTecilHataMetni(onK) : ''))
  }
  const onk = dvsTecilOnKontrolCoz(onK.json)

  ilerleme?.('vergi-daireleri-okunuyor', 55)
  durdurmaKontrol(deps)
  let vdArr = []
  let basvuruVarMi = false
  let vdUyari = ''
  let vdY = await dvsTecilGetDene(page, basliklar, '/yapilandirma-seri-b-sira-yirmi-bir/borca-gore-vergi-daireleri-list-seri-b-sira-yirmi-bir', { iptalKontrol })
  if (vdY.status !== 200 && vdY.status !== 401 && vdY.status !== 403) {
    basliklar = await dvsTecilBasliklariYenile(page, deps)
    vdY = await dvsTecilGetDene(page, basliklar, '/yapilandirma-seri-b-sira-yirmi-bir/borca-gore-vergi-daireleri-list-seri-b-sira-yirmi-bir', { iptalKontrol })
  }
  if (vdY.status === 401 || vdY.status === 403) throw new Error('DVS: vergi dairesi listesi için oturum reddedildi (HTTP ' + vdY.status + ').')
  if (vdY.status !== 200 || !vdY.json) {
    console.log('[dvs-tecil-bilgi] vergi dairesi listesi basarisiz:', vdY.status, String(vdY.metin || JSON.stringify(vdY.json)).slice(0, 500))
  } else {
    const vl = Array.isArray(vdY.json?.data?.vdArr) ? vdY.json.data.vdArr.length : 0
    console.log('[dvs-tecil-bilgi] vergi dairesi listesi:', vdY.status, 'vd:', vl, 'basvuruVarMi:', vdY.json?.data?.basvuruVarMi)
  }
  if (vdY.status === 200 && vdY.json) {
    const veri = vdY.json.data && typeof vdY.json.data === 'object' ? vdY.json.data : vdY.json
    if (Array.isArray(veri.vdArr)) vdArr = veri.vdArr
    basvuruVarMi = veri.basvuruVarMi === true
    const uyari = (vdY.json.messages || []).find(m => m && m.type && m.type !== 'SUCCESS')
    if (!vdArr.length && uyari) vdUyari = uyari.text || uyari.code || ''
  } else {
    vdUyari = 'HTTP ' + vdY.status + (dvsTecilHataMetni(vdY) ? ': ' + dvsTecilHataMetni(vdY) : '')
  }

  const vdList = vdArr.map(v => ({ vdKodu: v.vdKodu, vdAdi: v.vdAdi, orgoid: v.orgoid, text: v.vdAdi, value: v.vdKodu }))

  let borc = null
  let vdKodu = String(params.vdKodu || '').trim()
  // Tek vergi dairesi varsa panelin ikinci kez giriş yapmasını önlemek için
  // borç dökümü aynı oturumda okunur.
  if (!vdKodu && vdList.length === 1) vdKodu = String(vdList[0].vdKodu || '')
  if (vdKodu) {
    ilerleme?.('borc-sorgulaniyor', 75)
    durdurmaKontrol(deps)
    const bY = await dvsTecilGetDene(page, basliklar, '/yapilandirma-seri-b-sira-yirmi-bir/borc-sorgula?vdKodu=' + encodeURIComponent(vdKodu), { iptalKontrol })
    if (bY.status !== 200 || bY.json === null) {
      throw new Error('DVS: borç dökümü alınamadı (HTTP ' + bY.status + ')' + (dvsTecilHataMetni(bY) ? ': ' + dvsTecilHataMetni(bY) : ''))
    }
    borc = dvsTecilBorcCoz(bY.json)
  }

  ilerleme?.('tamamlandi', 100)
  return {
    ok: true,
    beklenenVkn: beklenenVkn || null,
    mukellefTipi: onk.mukellefTipi,
    defterTuru: onk.defterTuru,
    basvuruYapabilirMi: onk.basvuruYapabilirMi,
    aciklama: onk.aciklama,
    vdList,
    basvuruVarMi,
    vdUyari,
    secilenVd: vdKodu || null,
    borc,
  }
}

async function dvsTecilSmsGonder(page, basliklar, params) {
  const vkn = String(params.beklenenVkn || params.vkn || '').trim()
  const telOverride = String(params.smsTelefon || '').replace(/\D/g, '')
  let yol
  if (telOverride) {
    yol = `/sms/send-sms-with-no?tcknVkn=${encodeURIComponent(vkn)}&telNo=${encodeURIComponent(telOverride)}&islemTuru=${DVS_SMS_ISLEM_TURU}`
  } else {
    yol = `/sms/send-sms?islemTuru=${DVS_SMS_ISLEM_TURU}`
  }
  const y = await dvsTecilGet(page, basliklar, yol)
  if (y.status === 401 || y.status === 403) throw new Error('DVS: SMS gönderimi için oturum reddedildi (HTTP ' + y.status + ').')
  if (y.status !== 200) throw new Error('DVS: SMS gönderilemedi (HTTP ' + y.status + ')' + (y.metin ? ': ' + y.metin : ''))
  const hata = (y.json?.messages || []).find(m => m && m.type === 'ERROR')
  if (hata) throw new Error('DVS: SMS gönderilemedi: ' + (hata.text || hata.code || 'bilinmeyen hata'))

  let tel = telOverride
  if (!tel) {
    const ib = await dvsTecilGet(page, basliklar, '/sms/get-iletisim-bilgileri').catch(() => null)
    tel = String(ib?.json?.telefon || '').replace(/\D/g, '')
  }
  return tel
}

async function dvsTecilDilekceKaydet(page, basliklar, govde, ekler) {
  return page.evaluate(async ({ url, auth, uiClient, govde, ekler }) => {
    const fd = new FormData()
    fd.append('data', new Blob([JSON.stringify(govde)], { type: 'application/json' }))
    for (const e of (ekler || [])) {
      try {
        const ikili = atob(e.base64 || '')
        const bayt = new Uint8Array(ikili.length)
        for (let i = 0; i < ikili.length; i++) bayt[i] = ikili.charCodeAt(i)
        fd.append('ekler', new Blob([bayt], { type: e.tip || 'application/octet-stream' }), e.ad || 'belge.pdf')
      } catch { /* bozuk ek atlanır */ }
    }
    const bas = { Accept: 'application/json, text/plain, */*', authorization: auth }
    if (uiClient) bas['ui-client'] = uiClient
    const r = await fetch(url, { method: 'POST', credentials: 'include', headers: bas, body: fd })
    const metin = await r.text()
    let json = null
    try { json = metin ? JSON.parse(metin) : null } catch { /* metin kalsın */ }
    return { status: r.status, json, metin: json ? null : metin.slice(0, 600) }
  }, {
    url: DVS_API_KOK + '/yapilandirma-seri-b-sira-yirmi-bir/dilekce-kaydet',
    auth: basliklar.authorization,
    uiClient: basliklar['ui-client'],
    govde,
    ekler: Array.isArray(ekler) ? ekler : [],
  })
}

// Tam başvuru: on-kontrol → borç sorgula → taksitleri uygula → SMS gönder →
// kullanıcıdan kod bekle → dilekçeyi kaydet.
async function dvsTecilBasvuru(page, params, { ilerleme, iptalKontrol, smsKoduBekle, beklenenVkn } = {}) {
  const deps = { iptalKontrol }
  const vdKodu = String(params.vdKodu || '').trim()
  if (!vdKodu) throw new Error('DVS tecil: borcun bulunduğu vergi dairesi seçilmedi.')

  ilerleme?.('on-kontrol-okunuyor', 12)
  durdurmaKontrol(deps)
  const basliklar = await dvsTecilToken(page, deps)

  const onK = await dvsTecilGetDene(page, basliklar, '/yapilandirma-seri-b-sira-yirmi-bir/on-kontrol', { iptalKontrol })
  if (onK.status !== 200 || onK.json === null) {
    throw new Error('DVS: ön kontrol alınamadı (HTTP ' + onK.status + ')' + (dvsTecilHataMetni(onK) ? ': ' + dvsTecilHataMetni(onK) : ''))
  }
  const onk = dvsTecilOnKontrolCoz(onK.json)
  if (onk.basvuruYapabilirMi !== true) {
    throw new Error('DVS: bu mükellef Seri:B Sıra No:21 kapsamında başvuru yapamıyor.' + (onk.aciklama ? ' ' + onk.aciklama : ''))
  }
  const mukellefTipi = onk.mukellefTipi
  const defterTuru = onk.defterTuru

  ilerleme?.('borc-sorgulaniyor', 28)
  durdurmaKontrol(deps)
  const bY = await dvsTecilGetDene(page, basliklar, '/yapilandirma-seri-b-sira-yirmi-bir/borc-sorgula?vdKodu=' + encodeURIComponent(vdKodu), { iptalKontrol })
  if (bY.status !== 200 || bY.json === null) {
    throw new Error('DVS: borç dökümü alınamadı (HTTP ' + bY.status + ')' + (dvsTecilHataMetni(bY) ? ': ' + dvsTecilHataMetni(bY) : ''))
  }
  const borc = dvsTecilBorcCoz(bY.json)

  const kdvBorc = borc.toplamKdvBsmvBorc.borc
  const digerBorc = borc.toplamDigerBorc.borc
  const plakaBorc = borc.toplamPlakaBorc.borc
  const secim = params.taksitler || {}
  const kdvTaksit = dvsTecilTaksitSinirla(secim.kdv, kdvBorc, 36)
  const digerTaksit = dvsTecilTaksitSinirla(secim.diger, digerBorc, 72)
  const plakaTaksit = dvsTecilTaksitSinirla(secim.plaka, plakaBorc, 72)

  if (kdvBorc > 0 && kdvTaksit <= 0) throw new Error('DVS tecil: KDV borcu için taksit sayısı seçilmedi.')
  if (digerBorc > 0 && digerTaksit <= 0) throw new Error('DVS tecil: diğer borçlar için taksit sayısı seçilmedi.')
  if (plakaBorc > 0 && plakaTaksit <= 0) throw new Error('DVS tecil: plakaya ait borç için taksit sayısı seçilmedi.')
  if (!(kdvBorc > 0 || digerBorc > 0 || plakaBorc > 0)) {
    throw new Error('DVS tecil: bu vergi dairesinde tecillendirilebilir borç bulunamadı.')
  }

  const ekBelgeGerekli = mukellefTipi !== 'BELEDIYE' && (defterTuru === 'IHO' || defterTuru === 'BILANCO') &&
    (digerTaksit > 36 || plakaTaksit > 36)
  if (ekBelgeGerekli && !(Array.isArray(params.ekler) && params.ekler.length)) {
    throw new Error('DVS tecil: 36 ay üzeri taksitlendirme için bilanço / işletme hesap bilgisi belgesi yüklenmelidir.')
  }

  const bilgi = { toplamBorc: dvsTecilYuvarla(kdvBorc + digerBorc + plakaBorc) }
  if (kdvBorc > 0 && kdvTaksit > 0) bilgi.toplamKdvBsmvBorc = { borc: kdvBorc, taksit: kdvTaksit }
  if (digerBorc > 0 && digerTaksit > 0) bilgi.toplamDigerBorc = { borc: digerBorc, taksit: digerTaksit }
  if (plakaBorc > 0 && plakaTaksit > 0) {
    bilgi.toplamPlakaBorc = { borc: plakaBorc, taksit: plakaTaksit }
    bilgi.plakaBorcListesi = borc.plakaBorcListesi
  }

  ilerleme?.('sms-gonderiliyor', 45)
  durdurmaKontrol(deps)
  const tel = await dvsTecilSmsGonder(page, basliklar, Object.assign({}, params, { beklenenVkn }))

  ilerleme?.('sms-kodu-bekliyor', 55, { telefon: tel, vdKodu, toplamBorc: bilgi.toplamBorc })
  if (typeof smsKoduBekle !== 'function') throw new Error('DVS tecil: SMS kodu alma kanalı yok.')
  const kod = String(await smsKoduBekle({ telefon: tel, vdKodu, toplamBorc: bilgi.toplamBorc }) || '').replace(/\D/g, '')
  if (!/^\d{6}$/.test(kod)) throw new Error('DVS tecil: girilen SMS kodu 6 haneli değil.')
  durdurmaKontrol(deps)

  const govde = {
    vdKodu,
    yapilandirmaSeriBYirmiBirBilgi: { yapilandirmaBorcBilgi: bilgi, kapsam6183TecilTalebiVarMi: false },
    mahsupTalepliBorcunuzVarMi: false,
    smsKod: kod,
  }
  const evIsTel = String(params.evIsTel || '').trim()
  const ePosta = String(params.ePosta || '').trim()
  if (evIsTel) govde.evIsTel = evIsTel
  if (ePosta) govde.ePosta = ePosta

  ilerleme?.('dilekce-kaydediliyor', 82)
  const kaydet = await dvsTecilDilekceKaydet(page, basliklar, govde, params.ekler)
  if (kaydet.status === 401 || kaydet.status === 403) {
    throw new Error('DVS: dilekçe kaydı için oturum reddedildi (HTTP ' + kaydet.status + ').')
  }
  const hata = (kaydet.json?.messages || []).find(m => m && m.type === 'ERROR')
  if (kaydet.status !== 200 || !kaydet.json || hata) {
    throw new Error('DVS: tecil dilekçesi kaydedilemedi' + (hata ? ': ' + (hata.text || hata.code) : kaydet.metin ? ': ' + kaydet.metin : ' (HTTP ' + kaydet.status + ')'))
  }
  const mesaj = (kaydet.json?.messages || []).map(m => m && m.text).filter(Boolean).join(' ')

  ilerleme?.('tamamlandi', 100)
  return {
    ok: true,
    vdKodu,
    telefon: tel,
    mukellefTipi,
    defterTuru,
    toplamBorc: bilgi.toplamBorc,
    toplamKdvBsmvBorc: bilgi.toplamKdvBsmvBorc || null,
    toplamDigerBorc: bilgi.toplamDigerBorc || null,
    toplamPlakaBorc: bilgi.toplamPlakaBorc || null,
    mesaj: mesaj || 'Tecil dilekçeniz başarıyla alınmıştır.',
  }
}

// ==== Seri:B Sıra No:20 — "Tecil Dosyalarım" ödeme planları =================
// DVS portalı: Yapılandırma ve Tecil İşlemleri → Seri B Tahsilat Tebliği
// Kapsamındaki İşlemler → "Seri:B Sıra No:20 ... Tecil Başvurularım" →
// "Tecil Dosyalarım" sekmesi. Ekran MUI DataGrid'dir; tecil dosya numarası
// olan her satırda "ÖDEME PLANI" düğmesi bulunur (yazı innerText'te görünür
// ama bazı sürümlerde aria-label/title'da kalır — üçüne de bakılır). Düğmeye
// basınca plan ekranı AÇILIR ve PDF AYNI ANDA sunucudan (apigateway/api/
// report/download?uuid=...) tarayıcı indirmesi olarak düşer — response
// dinleyicisi bunu GÖREMEZ, indirme klasörü tek güvenilir kanaldır.
// Bu fonksiyon SALT OKUR: tüm satırları dolaşıp her ödeme planı PDF'ini
// base64 ile döner; başvuru/SMS yapmaz.
const DVS_TECIL_DOSYA_SAYFASI = 'https://dijital.gib.gov.tr/portal/seri-b-sira-no-20-tahsilat-tebligi-kapsaminda-tecil-dilekcesi'
const TECIL_DOSYA_NO_RE = /\d{10,14}[A-Za-z]{0,4}\d{5,12}/
// tr küçük harfe çevirince "ÖDEME" -> "ödeme" olur; regex'ler ASCII yazıldığı
// için (odeme plani) Türkçe harfleri ASCII'ye de katlamak gerekir.
const TR_ASCII_MAP = { ğ: 'g', ü: 'u', ş: 's', ö: 'o', ç: 'c', ı: 'i', İ: 'i', Ğ: 'g', Ü: 'u', Ş: 's', Ö: 'o', Ç: 'c' }

// Sayfadaki GÖRÜNÜR, yazısı (innerText|aria-label|title) regex'e uyan en
// içteki öğeyi bulur ve gerçek fare olayıyla tıklar.
async function metinButonTikla(page, regex) {
  const konum = await page.evaluate((reKaynak, trAscii) => {
    const re = new RegExp(reKaynak, 'i')
    const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr').replace(/[ğüşöçıİĞÜŞÖÇ]/g, ch => trAscii[ch] || ch)
    const yazi = el => norm([el.innerText, el.getAttribute && el.getAttribute('aria-label'), el.getAttribute && el.getAttribute('title')].filter(Boolean).join(' '))
    const gor = (el) => {
      if (!el || !el.getClientRects || !el.getClientRects().length) return false
      const r = el.getBoundingClientRect()
      return r.width >= 8 && r.height >= 8 && r.top >= -200 && r.top < window.innerHeight + 200
    }
    const butonlar = [...document.querySelectorAll('button, a, [role="button"], [role="tab"], li[role="tab"]')].filter(gor)
    const adaylar = butonlar
      .filter(el => re.test(yazi(el)))
      .sort((a, b) => String(a.innerText || a.textContent || '').length - String(b.innerText || b.textContent || '').length)
    const el = adaylar[0]
    if (!el) return null
    try { el.scrollIntoView({ block: 'center', inline: 'center' }) } catch (e) { /* yoksay */ }
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, metin: yazi(el).slice(0, 80) }
  }, regex.source, TR_ASCII_MAP).catch(() => null)
  if (!konum) return false
  await page.mouse.move(konum.x, konum.y).catch(() => {})
  await page.mouse.click(konum.x, konum.y).catch(() => {})
  return konum
}

// "Tecil Dosyalarım" grid'indeki, ÖDEME PLANI düğmesi olan satırları döner.
// (Başvurularım sekmesinde düğme "DETAY" olduğundan liste boş kalır — boş
// olmamak, sekmenin gerçekten açık olduğunun kanıtıdır.)
async function tecilDosyaSatirlari(page) {
  return page.evaluate((reKaynak, trAscii) => {
    const re = new RegExp(reKaynak)
    const norm = s => String(s || '').replace(/\s+/g, ' ').trim().toLocaleLowerCase('tr').replace(/[ğüşöçıİĞÜŞÖÇ]/g, ch => trAscii[ch] || ch)
    const yazi = el => norm([el.innerText, el.getAttribute && el.getAttribute('aria-label'), el.getAttribute && el.getAttribute('title')].filter(Boolean).join(' '))
    const gor = el => { const r = el.getBoundingClientRect(); return r.width >= 4 && r.height >= 4 }
    const satirlar = []
    for (const tr of document.querySelectorAll('.MuiDataGrid-row, table tbody tr')) {
      if (!gor(tr)) continue
      const hucreler = [...tr.querySelectorAll('[role="gridcell"], .MuiDataGrid-cell, td')]
        .map(c => String(c.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean)
      const btn = [...tr.querySelectorAll('button, a, [role="button"]')].find(b => /odeme plan[ıi]/.test(yazi(b)) && gor(b))
      if (!btn) continue
      const r = btn.getBoundingClientRect()
      const satirMetni = hucreler.join(' ')
      const dosyaNo = (satirMetni.match(re) || [''])[0] || ''
      satirlar.push({ hucreler, dosyaNo, planX: r.left + r.width / 2, planY: r.top + r.height / 2 })
    }
    return satirlar
  }, TECIL_DOSYA_NO_RE.source, TR_ASCII_MAP).catch(() => [])
}

// "Tecil Dosyalarım" sekmesini açar ve ÖDEME PLANI düğmeli satırlar dönene
// kadar dener. Sekme tıklaması kararsız çalışıyor; tıklama + 2 sn aralıkla
// tekrar + azami 60 sn. Grid boş mesajı gösterirse boş liste döner.
async function tecilDosyalariSekmesiniAc(page) {
  const son = Date.now() + 60000
  let deneme = 0
  while (Date.now() < son) {
    const satirlar = await tecilDosyaSatirlari(page)
    if (satirlar.length) return satirlar
    if (deneme >= 3) {
      const bosMu = await page.evaluate(() => /kayıt bulunamadı|kayıt bulunamadı|veri yok|gösterilecek kayıt/i
        .test(String(document.body && document.body.innerText || ''))).catch(() => false)
      if (bosMu) return []
    }
    await metinButonTikla(page, /tecil\s*dosyalar[ıi]m/i).catch(() => {})
    await bekle(2200)
    deneme += 1
  }
  return tecilDosyaSatirlari(page)
}

async function dvsTecilOdemePlanlari(oturumSayfasi, params, { ilerleme, iptalKontrol, indirmeKlasoru, yeniOturumAc } = {}) {
  // DVS oturumu satirlar arasinda dusebiliyor (portal sayfayi giris ekranina
  // atar) — o zaman yeniOturumAc cagrisiyla taze giris alinip sayfa degistirilir.
  let page = oturumSayfasi
  const iptalEt = () => {
    if (!(typeof iptalKontrol === 'function' && iptalKontrol() === true)) return
    throw Object.assign(new Error(DURDURULDU_MESAJI), { kod: 'durduruldu' })
  }
  const log = (m) => console.log('[dvs-tecil-odeme-plani]', m)
  const indirmeKok = String(indirmeKlasoru || '')

  // PDF'ler tarayıcı İNMESİ olarak gelir (report/download, Content-Disposition).
  // Bu istekler sayfa response'larında görünmez; CDP ile indirme klasörünü
  // kendimiz bağlarız (global mod "KONUM SOR" olsa bile bu sayfada sessiz iner).
  const indirmeBagla = async (p) => {
    if (!indirmeKok) return
    try {
      const ps = await p.target().createCDPSession()
      await ps.send('Page.setDownloadBehavior', { behavior: 'allow', downloadPath: indirmeKok })
      log('indirme davranizi sayfa icin ayarlandi: ' + indirmeKok)
    } catch (e) { log('Page.setDownloadBehavior hatasi (zararsiz): ' + e.message) }
  }
  await indirmeBagla(page)
  const pdfleriListele = () => {
    if (!indirmeKok) return []
    try {
      return fs.readdirSync(indirmeKok)
        .filter(f => /\.pdf$/i.test(f))
        .map(f => { try { const st = fs.statSync(path.join(indirmeKok, f)); return { ad: f, mtime: st.mtimeMs, boyut: st.size } } catch { return null } })
        .filter(Boolean)
    } catch { return [] }
  }

  // Portal sayfayı giriş ekranına atarsa (Türkiye.gov.tr veya DVS login formu)
  // oturum düşmüştür. İkinci tecil dosyasında GİB oturumu ilk PDF sonrası
  // bayatlayabiliyor — taze giriş alınıp aynı satır yeniden denenir.
  const girisEkraniMi = async () => {
    try {
      if (/giris\.turkiye\.gov\.tr|dijital\.gib\.gov\.tr\/portal\/login/i.test(String(page.url() || ''))) return true
      return await page.evaluate(() => !!document.querySelector('input#userid, input[name="userid"]'))
    } catch { return true } // sayfa kapali/cokmus — oturum kaybi say
  }
  let yenidenGirisAdedi = 0
  const oturumuYenile = async () => {
    if (typeof yeniOturumAc !== 'function' || yenidenGirisAdedi >= 3) return false
    yenidenGirisAdedi += 1
    log('taze DVS girisi denemesi (' + yenidenGirisAdedi + ')')
    try {
      const yeni = await yeniOturumAc()
      if (yeni) { page = yeni; await indirmeBagla(page); return true }
    } catch (e) { log('taze giris basarisiz: ' + e.message) }
    return false
  }

  ilerleme?.('tecil-dosyalari-aciliyor', 8)
  await dvsSayfasinaGit(page, DVS_TECIL_DOSYA_SAYFASI)
  await bekle(3500)
  let satirlar = await tecilDosyalariSekmesiniAc(page)

  const hedefler = satirlar.filter(s => s.dosyaNo).slice(0, 25)
  const islemsiz = satirlar.filter(s => !s.dosyaNo)
  if (islemsiz.length) log(islemsiz.length + ' satirda tecil dosya no okunamadi (atlandi)')
  if (!hedefler.length) {
    ilerleme?.('tecil-dosyasi-yok', 100)
    return {
      ok: true,
      dosyalar: [],
      uyari: satirlar.length ? 'Satirlarda tecil dosya numarasi okunamadi.' : 'Bu mukellefin indirilebilir tecil dosyasi bulunamadi.',
      liste: satirlar.map(s => ({ dosyaNo: s.dosyaNo, hucreler: s.hucreler.slice(0, 6) })),
    }
  }
  log(hedefler.length + ' tecil dosyasi: ' + hedefler.map(s => s.dosyaNo).join(', '))

  const dosyalar = []
  const imzalar = new Set()
  const ekle = (buf, ad, dosyaNo) => {
    if (!buf || buf.length < 500 || buf.slice(0, 5).toString('latin1') !== '%PDF-') return false
    const imza = buf.length + ':' + buf.slice(200, 260).toString('base64')
    if (imzalar.has(imza)) return false
    imzalar.add(imza)
    const temizAd = String(ad || (dosyaNo || 'tecil-odeme-plani') + '.pdf').replace(/[\\/:*?"<>|]/g, '_')
    dosyalar.push({ ad: /\.pdf$/i.test(temizAd) ? temizAd : temizAd + '.pdf', dosyaNo: dosyaNo || '', boyut: buf.length, base64: buf.toString('base64') })
    return true
  }

  for (let i = 0; i < hedefler.length; i++) {
    iptalEt()
    ilerleme?.('odeme-plani-indiriliyor', 10 + Math.round((i / hedefler.length) * 85), { dosyaNo: hedefler[i].dosyaNo, sira: i + 1, toplam: hedefler.length })

    const hedefNo = hedefler[i].dosyaNo
    // Satiri bul (SPA yeniden cizebilir / sekme kapanmis olabilir): bulamazsan
    // sayfayi bastan ac ve sekmeye don.
    const satirBul = async () => {
      let s = (await tecilDosyaSatirlari(page)).find(x => x.dosyaNo === hedefNo)
      if (!s) {
        await dvsSayfasinaGit(page, DVS_TECIL_DOSYA_SAYFASI).catch(() => {})
        await bekle(3000)
        s = (await tecilDosyalariSekmesiniAc(page)).find(x => x.dosyaNo === hedefNo)
      }
      return s
    }
    let satir = await satirBul()
    // Giris ekrani varsa (onceki satirda oturum dustu) taze girisle tekrar dene
    if (!satir && (await girisEkraniMi()) && await oturumuYenile()) satir = await satirBul()
    if (!satir) { log('satir bulunamadi: ' + hedefNo); continue }

    // Yanit/response dinleyicisi YEDEK kanal (PDF dogrudan sayfa yaniti olarak
    // donerse); asil kanal indirme klasorudur. Taze giriste yeni sayfaya baglanir.
    const yakalanan = []
    const dinleyici = async (resp) => {
      try {
        const u = String(resp.url() || '')
        const ct = String((resp.headers && resp.headers()['content-type']) || '')
        if (!/pdf/i.test(ct) && !/report\/download/i.test(u)) return
        if (resp.status() !== 200) return
        const buf = await resp.buffer().catch(() => null)
        if (buf && buf.length > 500 && buf.slice(0, 5).toString('latin1') === '%PDF-') yakalanan.push(buf)
      } catch (e) { /* yoksay */ }
    }
    let dinleyiciSayfa = null
    const dinleyiciBagla = () => {
      if (dinleyiciSayfa === page) return
      try { if (dinleyiciSayfa) dinleyiciSayfa.off('response', dinleyici) } catch (e) { /* yoksay */ }
      page.on('response', dinleyici)
      dinleyiciSayfa = page
    }

    // ODEME PLANI dugmesine tiklar ve PDF'i en fazla 45 sn bekler; sayfa giris
    // ekranina duserse (oturum dusruldu) beklemeyi erken birakir.
    const planTiklaVeBekle = async (t) => {
      const oncekiler = new Set(pdfleriListele().map(d => d.ad))
      const basLangic = Date.now() - 3000
      const guncel = (await tecilDosyaSatirlari(page)).find(x => x.dosyaNo === hedefNo) || t
      await page.mouse.move(guncel.planX, guncel.planY).catch(() => {})
      await bekle(250)
      await page.mouse.click(guncel.planX, guncel.planY).catch(() => {})
      const son = Date.now() + 45000
      let boyutBekle = null
      let tick = 0
      while (Date.now() < son) {
        iptalEt()
        if (yakalanan.length) {
          if (ekle(yakalanan.shift(), '', hedefNo)) return true
          continue
        }
        const yeni = pdfleriListele().find(d => !oncekiler.has(d.ad) && d.mtime >= basLangic && d.boyut > 500)
        if (yeni) {
          if (boyutBekle && boyutBekle.ad === yeni.ad && boyutBekle.boyut === yeni.boyut) {
            try {
              const buf = fs.readFileSync(path.join(indirmeKok, yeni.ad))
              if (ekle(buf, yeni.ad, hedefNo)) { log('PDF indi: ' + yeni.ad + ' (' + buf.length + ' bayt) -> ' + hedefNo); return true }
            } catch (e) { log('indirme okunamadi: ' + yeni.ad) }
          } else {
            boyutBekle = { ad: yeni.ad, boyut: yeni.boyut }
          }
        }
        if (++tick % 5 === 0 && await girisEkraniMi()) {
          log('oturum dusruldu (giris ekrani): ' + hedefNo + ' yeniden deneneyecek')
          return false
        }
        await bekle(1000)
      }
      return false
    }

    let bulundu = false
    try {
      dinleyiciBagla()
      for (let tiklama = 0; tiklama < 2 && !bulundu; tiklama++) {
        iptalEt()
        // Tiklamadan once giris ekranindaysak: taze giris + satiri yeniden bul
        if (await girisEkraniMi()) {
          if (!(await oturumuYenile())) break
          await bekle(1500)
          dinleyiciBagla()
          satir = (await satirBul()) || satir
        }
        bulundu = await planTiklaVeBekle(satir)
        if (!bulundu) log('deneme ' + (tiklama + 1) + ': ' + hedefNo + ' icin PDF inmdi' + (tiklama === 0 ? ', yeniden tiklaniyor' : ''))
      }
      while (!bulundu && yakalanan.length) {
        bulundu = ekle(yakalanan.shift(), '', hedefNo)
      }
      if (!bulundu) log('UYARI: ' + hedefNo + ' icin PDF yakalanamadi')
    } finally {
      try { if (dinleyiciSayfa) dinleyiciSayfa.off('response', dinleyici) } catch (e) { /* yoksay */ }
    }

    // Plan penceresi (ozel modal) acik kalabiliyor: Escape + gerekirse sayfayi
    // bastan ac. Son satirda temizlige gerek yok.
    if (i < hedefler.length - 1) {
      await page.keyboard.press('Escape').catch(() => {})
      await bekle(1200)
      const gridDuruyor = (await tecilDosyaSatirlari(page)).some(s => s.dosyaNo === hedefler[i + 1].dosyaNo)
      if (!gridDuruyor && !(await girisEkraniMi())) {
        await dvsSayfasinaGit(page, DVS_TECIL_DOSYA_SAYFASI).catch(() => {})
        await bekle(3000)
        await tecilDosyalariSekmesiniAc(page)
      }
    }
  }

  ilerleme?.('tamamlandi', 100)
  const eksik = hedefler.length - dosyalar.length
  return {
    ok: true,
    dosyalar,
    liste: hedefler.map(s => ({ dosyaNo: s.dosyaNo, hucreler: s.hucreler.slice(0, 6) })),
    indirilen: dosyalar.length,
    beklenen: hedefler.length,
    uyari: eksik > 0 ? (dosyalar.length ? eksik + ' odeme plani indirilemedi' : 'Odeme plani PDF\'leri indirilemedi (DVS ekrani degismis olabilir).') : '',
  }
}

module.exports = {
  dvsDilekceTalebiOlustur,
  dvsDilekceListesi,
  dvsDilekcePdfIndir,
  dvsTecilBilgi,
  dvsTecilBasvuru,
  dvsTecilOdemePlanlari,
  sgkBorcuYokturBelgesi,
  isoBenzeri,
}
