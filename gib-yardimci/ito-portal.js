'use strict'
// İstanbul Ticaret Odası (İTO) eportal otomasyonu.
//
// ÖNEMLİ: eportal.ito.org.tr, veri merkezi IP'lerini WAF ile engelliyor
// ("Web Page Blocked" / Attack ID). Bu yüzden bu işler VPS'te DEĞİL, ofisteki
// yerel yardımcı programda çalıştırılır (gibYardimciIs / yardimciIsYerel).
// Yerel yardımcı görünür Chrome kullandığı için son adımdaki banka ödeme
// penceresi kullanıcıya açık bırakılır; kart bilgisi Mubis'ten geçmez.
//
// Gerçek akış (2026-12 itibarıyla):
//   1) Ticaret Sicil No + Mükerrer No -> Sorgula
//   2) Birden fazla ünvan varsa tabloda satır + "Seç" düğmesi
//   3) Belge formu: "Dil" + "Nefes Kredisi için" (Seçiniz / Nefes Kredisi) -> Sorgula
//   4) "İşleme Devam Et" -> Ödeme Listesi ("Ödemeyi Tamamla")
//   5) İletişim Bilgileri (Ad Soyad, Cep Telefonu, E-posta) + Genel Kurallar
//   6) "KREDİ KARTI İLE ÖDE" -> banka ödeme penceresi (kullanıcı kartı girer)

const bekle = ms => new Promise(r => setTimeout(r, ms))

const URL = {
  aidat: 'https://eportal.ito.org.tr/aidat-sorgulama',
  faaliyet: 'https://eportal.ito.org.tr/faaliyet-belgesi-sorgulama-eimzali',
}

// İTO'nun gerçek listeleri (canlı sayfadan doğrulandı)
const DILLER = ['Türkçe', 'İngilizce', 'Fransızca', 'Almanca']
const NEFES_SECENEKLERI = ['Seçiniz', 'Nefes Kredisi']

const normal = metin => String(metin || '')
  .toLocaleLowerCase('tr')
  .replace(/\s+/g, ' ')
  .trim()

const sadeles = metin => String(metin || '')
  .toLocaleLowerCase('tr')
  .replace(/[^a-z0-9ğüşıöç]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()

async function sayfaMetni(page) {
  try { return await page.evaluate(() => document.body?.innerText || '') } catch { return '' }
}

async function metniBekle(page, desen, { sureMs = 45000, iptalKontrol } = {}) {
  const son = Date.now() + sureMs
  while (Date.now() < son) {
    if (typeof iptalKontrol === 'function' && iptalKontrol() === true) throw new Error('İşlem kullanıcı tarafından durduruldu.')
    const metin = normal(await sayfaMetni(page))
    if (desen.test(metin)) return metin
    await bekle(500)
  }
  return ''
}

// Görünür bir input/textarea'yı placeholder/name/id/etiket metniyle doldurur.
async function alanDoldur(page, adaylar, deger) {
  if (deger == null || deger === '') return false
  const sonuc = await page.evaluate(({ adaylar, deger }) => {
    const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
    const hedefler = adaylar.map(norm)
    const gorunur = el => el && el.getClientRects().length > 0 && !el.disabled && !el.readOnly
    const etiketMetni = el => {
      if (el.id) {
        const l = document.querySelector('label[for="' + String(el.id).replace(/"/g, '') + '"]')
        if (l) return l.innerText || ''
      }
      const kapsayici = el.closest('label, .form-group, .form-item, div')
      return kapsayici ? (kapsayici.innerText || '') : ''
    }
    const adaylarEl = [...document.querySelectorAll('input, textarea')].filter(el => el.type !== 'hidden' && el.type !== 'checkbox' && gorunur(el))
    const el = adaylarEl.find(i => {
      const metinler = [i.placeholder, i.name, i.id, etiketMetni(i)].map(norm)
      return hedefler.some(h => metinler.some(m => m === h || m.includes(h)))
    })
    if (!el) return { ok: false, bulunan: adaylarEl.map(i => i.placeholder || i.name).slice(0, 12) }
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, String(deger))
    el.dispatchEvent(new Event('input', { bubbles: true }))
    el.dispatchEvent(new Event('change', { bubbles: true }))
    el.dispatchEvent(new Event('blur', { bubbles: true }))
    return { ok: true, alan: el.placeholder || el.name || el.id }
  }, { adaylar, deger }).catch(e => ({ ok: false, hata: e.message }))
  if (!sonuc?.ok && sonuc?.bulunan) console.log('[ito] alan bulunamadı:', adaylar.join('|'), '| mevcut:', sonuc.bulunan.join(', '))
  return sonuc?.ok === true
}

// Metni birebir/contains eşleşen görünür butona basar.
async function butonaBas(page, metinler, { tam = true, sonuncu = false } = {}) {
  const sonuc = await page.evaluate(({ metinler, tam, sonuncu }) => {
    const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
    const hedefler = metinler.map(norm)
    const gorunur = el => el && el.getClientRects().length > 0 && !el.disabled && el.getAttribute('aria-disabled') !== 'true'
    const adaylar = [...document.querySelectorAll('button, a, [role="button"], input[type="button"], input[type="submit"]')].filter(gorunur)
    const uyanlar = adaylar.filter(b => {
      const m = norm(b.innerText || b.value || '')
      return hedefler.some(h => (tam ? m === h : m.includes(h)))
    })
    const bul = sonuncu ? uyanlar[uyanlar.length - 1] : uyanlar[0]
    if (!bul) return { ok: false, mevcut: adaylar.map(b => norm(b.innerText || b.value)).filter(Boolean).slice(0, 18) }
    bul.scrollIntoView({ block: 'center' })
    bul.click()
    return { ok: true, metin: norm(bul.innerText || bul.value) }
  }, { metinler, tam, sonuncu }).catch(e => ({ ok: false, hata: e.message }))
  if (!sonuc?.ok) console.log('[ito] buton bulunamadı:', metinler.join('|'), '| mevcut:', (sonuc?.mevcut || []).join(' / '))
  return sonuc
}

// Kendo dropdown (Dil / Nefes Kredisi için) seçimi.
// Bu alanlar native <select> değil; k-dropdown-wrap tıklanıp açılan
// k-list içindeki li seçilir.
async function kendoSec(page, etiket, secenek) {
  const hedef = String(secenek || '').trim()
  if (!hedef) return true
  const acildi = await page.evaluate((etiket) => {
    const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
    const hedefEtiket = norm(etiket)
    const gruplar = [...document.querySelectorAll('.custom-form-control')]
    const g = gruplar.find(x => norm(x.querySelector('label')?.innerText || x.innerText || '').includes(hedefEtiket))
    const w = g?.querySelector('.k-dropdown-wrap')
    if (!w) return false
    const mevcut = norm(w.innerText || '')
    if (mevcut === norm(secenek)) return 'ayni'
    w.scrollIntoView({ block: 'center' })
    w.click()
    return true
  }, etiket).catch(() => false)
  if (acildi === 'ayni') return true
  if (!acildi) return false
  const hedefNorm = normal(hedef)
  for (let i = 0; i < 24; i++) {
    const secildi = await page.evaluate(({ hedefNorm }) => {
      const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
      const listeler = [...document.querySelectorAll('.k-list, .k-popup')]
      for (const l of listeler) {
        const items = [...l.querySelectorAll('li')].filter(li => li.getClientRects().length > 0)
        const li = items.find(x => norm(x.textContent) === hedefNorm) || items.find(x => norm(x.textContent).includes(hedefNorm))
        if (li) { li.click(); return true }
      }
      return false
    }, { hedefNorm }).catch(() => false)
    if (secildi) return true
    await bekle(250)
  }
  console.log('[ito] Kendo seçenek bulunamadı:', etiket, '->', hedef)
  return false
}

// e-posta adresini ITO formuna yazar: bilinen sağlayıcıysa yerel parça +
// sağlayıcı seçilir, değilse "Diğer" seçilip domain alanı doldurulur.
const BILINEN_EPOSTA = ['gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'yandex.com', 'icloud.com', 'superonline.com', 'mynet.com', 'ttnet.net.tr']

async function epostaDoldur(page, eposta) {
  const metin = String(eposta || '').trim()
  const m = /^([^@\s]+)@([^@\s]+)$/.exec(metin)
  if (!m) return false
  const [, kullanici, domain] = m
  const bilinen = BILINEN_EPOSTA.includes(domain.toLowerCase())
  const sonuc = await page.evaluate(({ kullanici, domain, bilinen }) => {
    const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
    const gorunur = el => el && el.getClientRects().length > 0 && !el.disabled
    const inputlar = [...document.querySelectorAll('input')].filter(gorunur)
    const kullaniciKutusu = inputlar.find(i => norm(i.placeholder) === 'kullanıcı adı') ||
      inputlar.find(i => /kullan[ıi]c[ıi]|eposta|e-posta|email/i.test([i.placeholder, i.name, i.id].join(' ')))
    if (kullaniciKutusu) {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(kullaniciKutusu, kullanici)
      kullaniciKutusu.dispatchEvent(new Event('input', { bubbles: true }))
      kullaniciKutusu.dispatchEvent(new Event('change', { bubbles: true }))
    }
    const select = [...document.querySelectorAll('select')].find(gorunur) ||
      [...document.querySelectorAll('select')].find(s => /gmail|hotmail|outlook/i.test(s.innerText || ''))
    if (select) {
      const istenen = bilinen ? domain : 'Diğer'
      const secenek = [...select.options].find(o => norm(o.textContent) === norm(istenen)) ||
        [...select.options].find(o => norm(o.textContent).includes(norm(istenen)))
      if (!secenek) return { ok: false, neden: 'eposta-secenek-yok' }
      Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value').set.call(select, secenek.value)
      select.dispatchEvent(new Event('input', { bubbles: true }))
      select.dispatchEvent(new Event('change', { bubbles: true }))
      if (!bilinen) {
        const domainKutusu = [...document.querySelectorAll('input')].find(i => /domain|ornek\.com/i.test([i.placeholder, i.name].join(' ')))
        if (domainKutusu) {
          Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(domainKutusu, domain)
          domainKutusu.dispatchEvent(new Event('input', { bubbles: true }))
          domainKutusu.dispatchEvent(new Event('change', { bubbles: true }))
        }
      }
      return { ok: true }
    }
    const tamKutu = inputlar.find(i => /eposta|e-posta|email/i.test([i.placeholder, i.name, i.id].join(' ')))
    if (tamKutu) {
      Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set.call(tamKutu, `${kullanici}@${domain}`)
      tamKutu.dispatchEvent(new Event('input', { bubbles: true }))
      tamKutu.dispatchEvent(new Event('change', { bubbles: true }))
      return { ok: true, tek: true }
    }
    return { ok: false, neden: 'eposta-alani-yok' }
  }, { kullanici, domain, bilinen }).catch(e => ({ ok: false, neden: e.message }))
  if (!sonuc?.ok) console.log('[ito] e-posta doldurulamadı:', sonuc?.neden)
  return sonuc?.ok === true
}

// Genel Kurallar ve Koşullar onay kutusu (#termsAndConditions).
async function kosullariOnayla(page) {
  return page.evaluate(() => {
    const kutu = document.getElementById('termsAndConditions') ||
      [...document.querySelectorAll('input[type="checkbox"]')].find(c => c.getClientRects().length > 0)
    if (!kutu) return false
    if (!kutu.checked) kutu.click()
    return kutu.checked
  }).catch(() => false)
}

// Sorgu sonucundaki ünvan satırlarını okur (her satırda "Seç" düğmesi vardır).
async function unvanSecenekleri(page) {
  return page.evaluate(() => {
    const norm = s => String(s || '').replace(/\s+/g, ' ').trim()
    const satirlar = [...document.querySelectorAll('table tbody tr')]
      .filter(tr => [...tr.querySelectorAll('button,a')].some(b => /^seç$/i.test((b.innerText || '').trim())))
      .map(tr => {
        const hucreler = [...tr.querySelectorAll('td')].map(td => norm(td.innerText))
        const unvan = hucreler.find((t, i) => i > 0 && t.length > 3 && !/^seç$/i.test(t) && !/^\d{6,}-\d$/.test(t))
        return unvan || norm(tr.innerText)
      })
      .filter(Boolean)
    const radyolar = [...document.querySelectorAll('input[type="radio"]')].map((r, i) => {
      const l = r.id ? document.querySelector('label[for="' + String(r.id).replace(/"/g, '') + '"]') : null
      return { i, etiket: norm(l?.innerText || r.closest('label')?.innerText || r.value) }
    }).filter(r => r.etiket)
    return { satirlar, radyolar }
  }).catch(() => ({ satirlar: [], radyolar: [] }))
}

// İçerikte hedef ünvanı en iyi eşleyen satır indeksini bulur.
function unvanEsle(satirlar, hedef) {
  const h = sadeles(hedef)
  if (!h) return -1
  const kelimeler = h.split(' ').filter(w => w.length > 2)
  const puan = s => {
    const t = sadeles(s)
    if (!t) return 0
    if (t.includes(h) || h.includes(t)) return 100
    return kelimeler.reduce((acc, w) => acc + (t.includes(w) ? 1 : 0), 0)
  }
  let enIyi = -1, enIyiPuan = 0
  satirlar.forEach((s, i) => {
    const p = puan(s)
    if (p > enIyiPuan) { enIyiPuan = p; enIyi = i }
  })
  return enIyiPuan >= 1 ? enIyi : -1
}

// Satırdaki "Seç" düğmesine basar.
async function satirSec(page, indeks) {
  return page.evaluate((i) => {
    const norm = s => String(s || '').replace(/\s+/g, ' ').trim()
    const satirlar = [...document.querySelectorAll('table tbody tr')]
      .filter(tr => [...tr.querySelectorAll('button,a')].some(b => /^seç$/i.test(norm(b.innerText))))
    const tr = satirlar[i]
    if (!tr) return false
    const b = [...tr.querySelectorAll('button,a')].find(x => /^seç$/i.test(norm(x.innerText)))
    if (!b) return false
    b.scrollIntoView({ block: 'center' })
    b.click()
    return true
  }, indeks).catch(() => false)
}

// Sayfadaki hata mesajlarını okur.
async function hataMetni(page) {
  return page.evaluate(() => {
    const norm = s => String(s || '').replace(/\s+/g, ' ').trim()
    const parcalar = [
      ...[...document.querySelectorAll('.error-msg, .validation-error, .field-validation-error')].map(e => norm(e.innerText)),
      ...[...document.querySelectorAll('.k-notification, .alert, [role="alert"]')].map(e => norm(e.innerText)),
    ].filter(Boolean)
    return [...new Set(parcalar)].join(' | ').slice(0, 300)
  }).catch(() => '')
}

// ---- Akış ---------------------------------------------------------------

// Çerez/onay katmanı formun üzerini kapatabiliyor; ilk yüklemede kapat.
async function cerezKabulEt(page, { log = console.log } = {}) {
  const desenler = ['tümünü kabul et', 'tumunu kabul et', 'kabul et', 'tümünü kabul', 'kabul ediyorum']
  for (let i = 0; i < 3; i++) {
    const ok = await butonaBas(page, desenler, { tam: false })
    if (ok?.ok) { log('[ito] çerez/onay kapatıldı:', ok.metin); await bekle(700); return true }
    // Buton olmayan (div/span/link) onay öğeleri için yedek tıklama
    const yedek = await page.evaluate((desenler) => {
      const norm = s => String(s || '').toLocaleLowerCase('tr').replace(/\s+/g, ' ').trim()
      const hedefler = desenler.map(norm)
      for (const el of document.querySelectorAll('button,a,span,div,li,[role="button"]')) {
        if (!el.getClientRects().length) continue
        if (el.children.length > 2) continue
        const m = norm(el.innerText || '')
        if (!m || m.length > 40) continue
        if (!hedefler.some(h => m === h || m.includes(h))) continue
        el.click()
        return m.slice(0, 40)
      }
      return null
    }, desenler).catch(() => null)
    if (yedek) { log('[ito] çerez/onay kapatıldı (yedek):', yedek); await bekle(700); return true }
    await bekle(500)
  }
  return false
}

// WAF engeli: ITO veri merkezi/otomasyon IP'lerini engelleyebiliyor.
// Bu durumda form hiç gelmez; kullanıcıya net söylemek gerekir.
async function wafEngeliMi(page) {
  const metin = await sayfaMetni(page).catch(() => '')
  return /web page blocked|attack id|the page cannot be displayed/i.test(String(metin || ''))
}

// Adım 1: sicil + mükerrer gir, ilk sorguyu yap. Ekran durumunu döndürür.
async function itoSorgu(page, params, { log = console.log, iptalKontrol } = {}) {
  const tur = params.tur === 'aidat' ? 'aidat' : 'faaliyet'
  const sicno = String(params.ticaretSicilNo || '').trim()
  const muker = String(params.mukerrerNo || '').trim()
  if (!sicno) throw new Error('İTO: ticaret sicil numarası boş. Müşteri kartından girin.')

  log('[ito] sayfa açılıyor:', tur)
  await page.goto(URL[tur], { waitUntil: 'domcontentloaded', timeout: 90000 })
  await bekle(1200)
  // Çerez onayı tıklaması ana sayfaya yönlendirebiliyor; onaydan sonra form
  // adresine bir kez daha gidilir (çerez artık kayıtlı).
  await cerezKabulEt(page, { log })
  await bekle(600)
  await page.goto(URL[tur], { waitUntil: 'domcontentloaded', timeout: 90000 }).catch(() => null)
  await bekle(1200)
  await cerezKabulEt(page, { log })

  let hazir = await metniBekle(page, /ticaret sicil no/i, { sureMs: 20000, iptalKontrol })
  if (!hazir && await wafEngeliMi(page)) {
    throw new Error('İTO: eportal bu bilgisayarın internet bağlantısını WAF ile engelliyor ("Web Page Blocked"). ' +
      'Farklı bir internet bağlantısı (mobil hotspot) deneyin ya da işlemi İTO eportal üzerinden elle yapın.')
  }
  if (!hazir) {
    // Doğrudan adres ana sayfaya düşebiliyor: menüdeki gerçek bağlantıyı bul
    // ve href'ine git (tıklama yerine gezinme daha güvenilir).
    const desen = tur === 'aidat' ? 'aidat-sorgulama' : 'faaliyet-belgesi-sorgulama'
    const href = await page.evaluate((desen) => {
      for (const a of document.querySelectorAll('a[href]')) {
        const h = String(a.getAttribute('href') || '')
        if (h.includes(desen)) return a.href
      }
      return null
    }, desen).catch(() => null)
    if (href) {
      log('[ito] menü bağlantısı bulundu:', href)
      await page.goto(href, { waitUntil: 'domcontentloaded', timeout: 90000 }).catch(() => null)
      await bekle(1500)
      await cerezKabulEt(page, { log })
      hazir = await metniBekle(page, /ticaret sicil no/i, { sureMs: 30000, iptalKontrol })
    }
    if (!hazir) {
      // Menü üzerinden tıklama denemesi (bağlantı henüz DOM'da değilse).
      const menu = await butonaBas(page, ['online işlemler', 'online islemler'], { tam: false })
      if (menu.ok) {
        await bekle(1200)
        const baglanti = tur === 'aidat'
          ? ['aidat sorgulama', 'aidat sorgulama / ödeme']
          : ['faaliyet belgesi', 'faaliyet belgesi sorgulama']
        await butonaBas(page, baglanti, { tam: false })
        await bekle(1800)
      }
      hazir = await metniBekle(page, /ticaret sicil no/i, { sureMs: 30000, iptalKontrol })
    }
  }
  if (!hazir) throw new Error('İTO: sorgulama sayfası açılamadı (sayfa yüklenmedi; bağlantıyı kontrol edin).')
  await bekle(1200)

  const sicilOk = await alanDoldur(page, ['ticaret sicil no', 'sicil no', 'sicno'], sicno)
  if (!sicilOk) throw new Error('İTO: "Ticaret Sicil No" alanı bulunamadı.')
  if (muker) await alanDoldur(page, ['muker no', 'müker no', 'muker'], muker)

  log('[ito] sorgula tıklanıyor')
  let tik = await butonaBas(page, ['sorgula'])
  if (!tik.ok) {
    // Form geç yüklenmiş veya onay katmanı yeniden açılmış olabilir.
    await cerezKabulEt(page, { log })
    await bekle(800)
    tik = await butonaBas(page, ['sorgula'])
  }
  if (!tik.ok) throw new Error('İTO: "Sorgula" düğmesi bulunamadı.')

  const sonuc = await metniBekle(page, /(ünvan|unvan|seç|dil|nefes kredisi|böyle bir|bulunamadı|bulunamadi|hata|kayıt)/i, { sureMs: 60000, iptalKontrol })
  await bekle(1500)
  if (!sonuc) {
    const hata = await hataMetni(page)
    throw new Error(hata || 'İTO: sorgu sonucu okunamadı.')
  }

  const secenekler = await unvanSecenekleri(page)
  const formdaDil = await page.evaluate(() => /Dil\s/.test(document.body.innerText || '') && !!document.querySelector('.custom-form-control .k-dropdown-wrap')).catch(() => false)
  const hata = await hataMetni(page)

  return {
    ok: true,
    tur,
    sicno,
    muker,
    secenekler,
    formdaDil,
    hata,
    url: page.url(),
  }
}

// Ünvan seçimi (tablo varsa). Sonuç: true / { coklu } / false
async function itoSecimUygula(page, params, { log = console.log } = {}) {
  const hedef = params.unvan || params.musteriAdi || ''
  const secenekler = await unvanSecenekleri(page)
  const liste = secenekler.satirlar
  if (!liste.length) return { ok: true, secimYok: true }
  const i0 = unvanEsle(liste, hedef)
  if (i0 < 0 && liste.length === 1) {
    log('[ito] tek ünvan var, otomatik seçiliyor:', liste[0])
    const tikTek = await satirSec(page, 0)
    if (!tikTek) return { ok: false, mesaj: 'İTO: ünvan satırındaki "Seç" düğmesine basılamadı.' }
    await metniBekle(page, /nefes kredisi için|dil/i, { sureMs: 30000 })
    await bekle(1000)
    return { ok: true, secilen: liste[0] }
  }
  const i = i0
  if (i < 0) {
    if (liste.length > 1) return { ok: false, coklu: true, secenekler: liste, mesaj: 'Birden fazla ünvan bulundu; doğru olanı seçin.' }
    return { ok: false, mesaj: 'Ünvan eşleşmesi bulunamadı. Müşteri ünvanını kontrol edin.' }
  }
  log('[ito] ünvan seçiliyor:', i, liste[i])
  const tik = await satirSec(page, i)
  if (!tik) return { ok: false, mesaj: 'İTO: ünvan satırındaki "Seç" düğmesine basılamadı.' }
  await metniBekle(page, /nefes kredisi için|dil/i, { sureMs: 30000 })
  await bekle(1000)
  return { ok: true, secilen: liste[i] }
}

// Belge formu: Dil + Nefes Kredisi için + Sorgula (ikinci sorgu)
async function itoBelgeFormu(page, params, { log = console.log, iptalKontrol } = {}) {
  const dil = String(params.dil || '').trim()
  const nefes = String(params.nefes || params.amac || '').trim()
  if (dil && dil !== 'Türkçe' && DILLER.includes(dil)) await kendoSec(page, 'Dil', dil)
  if (nefes && nefes !== 'Seçiniz') {
    const ok = await kendoSec(page, 'Nefes Kredisi', nefes)
    log('[ito] nefes kredisi seçimi:', nefes, ok)
  }
  await bekle(400)

  log('[ito] belge sorgusu (2. Sorgula)')
  const tik = await butonaBas(page, ['sorgula'], { sonuncu: true })
  if (!tik.ok) throw new Error('İTO: belge formundaki "Sorgula" düğmesi bulunamadı.')

  const sonuc = await metniBekle(page, /(i̇şleme devam et|işleme devam et|ödemeyi tamamla|ödenecek toplam|böyle bir|bulunamadı|hata)/i, { sureMs: 60000, iptalKontrol })
  await bekle(1200)
  const hata = await hataMetni(page)
  if (!sonuc || hata && !/i̇şleme devam et|işleme devam et|ödemeyi tamamla/i.test(sonuc)) {
    throw new Error(hata || 'İTO: belge oluşturulamadı.')
  }
  const metin = await sayfaMetni(page)
  const tutarEslesme = String(metin).replace(/\s+/g, ' ').match(/([\d.]+,\d{2})\s*₺/)
  const borc = await borclariOku(page)
  return {
    ok: true,
    tutar: tutarEslesme ? Number(tutarEslesme[1].replace(/\./g, '').replace(',', '.')) : (borc.toplam || null),
    borcVar: /borcu bulunmaktadır|borç bulunmaktadır|toplam borç/i.test(String(metin)),
    borclar: borc.borclar,
    toplam: borc.toplam,
    metin: String(metin).replace(/\s+/g, ' ').slice(0, 400),
  }
}

// Görünür tablolardan borç/ücret satırlarını okur (aidat sorgulama ve ödeme
// listesi). Tutar hücresi para biçiminde olan satırlar borç kabul edilir.
async function borclariOku(page) {
  const sonuc = await page.evaluate(() => {
    const norm = s => String(s || '').replace(/\s+/g, ' ').trim()
    const para = /([\d.]+,\d{2})\s*(?:TL|₺)?/
    const satirlar = []
    for (const tablo of document.querySelectorAll('table')) {
      if (!tablo.getClientRects().length) continue
      const govde = [...tablo.querySelectorAll('tbody tr')]
      for (const tr of govde) {
        if (!tr.getClientRects().length) continue
        const hucreler = [...tr.querySelectorAll('td')].map(td => norm(td.innerText))
        if (!hucreler.length) continue
        const metin = hucreler.filter(Boolean).join(' · ')
        if (!/borç|borc|aidat|belge|ücret|ucret|dönem|donem|taksit|gecikme|faiz/i.test(metin)) continue
        const tutarHucre = [...hucreler].reverse().find(h => para.test(h))
        const m = tutarHucre ? para.exec(tutarHucre) : null
        const tutar = m ? Number(m[1].replace(/\./g, '').replace(',', '.')) : null
        if (tutar == null && !/borç|borc|aidat|ücret|ucret/i.test(metin)) continue
        satirlar.push({ metin: metin.slice(0, 220), tutar })
      }
    }
    // Yinelenenleri at
    const gorulen = new Set()
    const tekil = satirlar.filter(s => {
      const k = s.metin + '|' + s.tutar
      if (gorulen.has(k)) return false
      gorulen.add(k)
      return true
    })
    const govdeMetni = document.body?.innerText || ''
    const toplamEslesme = /ödenecek\s*toplam\s*tutar[\s\S]{0,40}?([\d.]+,\d{2})/i.exec(govdeMetni)
    const toplam = toplamEslesme ? Number(toplamEslesme[1].replace(/\./g, '').replace(',', '.')) : null
    return { satirlar: tekil.slice(0, 60), toplam }
  }).catch(() => ({ satirlar: [], toplam: null }))
  const borclar = sonuc.satirlar || []
  const toplam = sonuc.toplam ?? borclar.reduce((t, b) => t + (Number(b.tutar) || 0), 0)
  return { borclar, toplam: Number.isFinite(toplam) ? toplam : 0 }
}

// İletişim bilgileri + koşullar + kredi kartı ile öde
async function odemeAdimlariniYurut(page, params, { log = console.log, iptalKontrol } = {}) {
  log('[ito] "İşleme Devam Et"')
  const devam = await butonaBas(page, ['i̇şleme devam et', 'işleme devam et'], { tam: false })
  if (!devam.ok) {
    const metin = normal(await sayfaMetni(page))
    if (/borcu bulunmaktadır|borç bulunmaktadır/.test(metin)) {
      throw new Error('İTO: firmanın İTO\'ya borcu bulunmaktadır. Belge/ödeme işlemi için önce "Aidat Sorgulama / Ödeme" ekranından borcu kapatın.')
    }
    throw new Error('İTO: "İşleme Devam Et" düğmesi bulunamadı.')
  }

  const odemeListesi = await metniBekle(page, /ödemeyi tamamla|ödeme listesi|ödenecek toplam/i, { sureMs: 45000, iptalKontrol })
  if (!odemeListesi) {
    const hata = await hataMetni(page)
    throw new Error(hata || 'İTO: ödeme listesi açılmadı; ödeme adımına geçilemedi.')
  }

  log('[ito] "Ödemeyi Tamamla"')
  const tamamla = await butonaBas(page, ['ödemeyi tamamla'], { tam: false })
  if (!tamamla.ok) {
    // Borç yoksa ödeme listesi boş olabilir; kullanıcıya net söyle.
    const metin = normal(await sayfaMetni(page))
    if (/ödenecek|borç bulunmamaktadır|borcu bulunmamaktadır/.test(metin)) {
      throw new Error('İTO: ödenecek tutar bulunamadı; "Ödemeyi Tamamla" düğmesi yok. Belge ücreti oluşmamış olabilir.')
    }
    throw new Error('İTO: "Ödemeyi Tamamla" düğmesi bulunamadı.')
  }

  const iletisim = await metniBekle(page, /genel kurallar|cep telefonu/i, { sureMs: 45000, iptalKontrol })
  if (!iletisim) {
    const hata = await hataMetni(page)
    throw new Error(hata || 'İTO: iletişim bilgileri formu açılmadı.')
  }
  await bekle(800)

  const adOk = await alanDoldur(page, ['ad ve soyad', 'ad soyad'], params.adSoyad || '')
  const telOk = await alanDoldur(page, ['cep telefonu', 'telefon', 'gsm'], params.telefon || '')
  if (!adOk || !telOk) log('[ito] iletişim alanları eksik dolduruldu:', { adOk, telOk })
  if (params.eposta) {
    const epOk = await epostaDoldur(page, params.eposta)
    log('[ito] e-posta dolduruldu:', epOk)
  }
  await bekle(500)

  const onay = await kosullariOnayla(page)
  log('[ito] koşullar onayı:', onay)
  if (!onay) throw new Error('İTO: "Genel Kurallar ve Koşullar" onay kutusu bulunamadı/işaretlenemedi.')

  log('[ito] kredi kartı ile öde')
  const kart = await butonaBas(page, ['kredi kartı ile öde', 'kredi karti ile ode', 'kredi kartı i̇le öde'], { tam: false })
  if (!kart.ok) throw new Error('İTO: "KREDİ KARTI İLE ÖDE" düğmesi bulunamadı.')
  await bekle(2500)

  // Onay popup'ı çıkarsa tamamla.
  await butonaBas(page, ['tamam', 'evet', 'onayla'], { tam: false })
  await bekle(1500)

  return { ok: true }
}

// Tam akış. odeme=false ise yalnızca sorgu + belge formu + fiyat okunur.
async function itoAkis(page, params, { log = console.log, iptalKontrol, odeme = false } = {}) {
  const ilk = await itoSorgu(page, params, { log, iptalKontrol })
  if (ilk.hata && !ilk.formdaDil && !ilk.secenekler.satirlar.length) {
    throw new Error(ilk.hata)
  }

  if (ilk.secenekler.satirlar.length) {
    const secim = await itoSecimUygula(page, params, { log })
    if (secim.coklu) return { ok: false, asama: 'unvan-secimi', secenekler: secim.secenekler, mesaj: secim.mesaj, sorgu: ilk }
    if (!secim.ok) throw new Error(secim.mesaj || 'İTO: ünvan seçilemedi.')
  }

  // Ünvan seçimi sonrası belge formu gelmeyebilir; kısa bir tur daha dene.
  if (!(await page.evaluate(() => !!document.querySelector('.custom-form-control .k-dropdown-wrap')).catch(() => false))) {
    await metniBekle(page, /nefes kredisi için|dil/i, { sureMs: 20000, iptalKontrol })
  }

  const belge = await itoBelgeFormu(page, params, { log, iptalKontrol })
  if (!odeme) return { ok: true, asama: 'belge-hazir', sorgu: ilk, belge }

  const odemeSonuc = await odemeAdimlariniYurut(page, params, { log, iptalKontrol })
  return { ok: true, asama: 'odeme-penceresi', sorgu: ilk, belge, odeme: odemeSonuc }
}

// Banka ödeme penceresini yakalar (yeni sekme). Kullanıcı karta kendisi girer.
async function bankaPenceresiniBekle(page, { sureMs = 60000 } = {}) {
  const son = Date.now() + sureMs
  while (Date.now() < son) {
    const sayfalar = await page.browser().pages().catch(() => [])
    const banka = sayfalar.find(p => p !== page && /(sanalpos|posnet|yapikredi|garanti|akbank|isbank|ziraat|secure|3d|odeme)/i.test(p.url() || ''))
    if (banka) return banka.url()
    if (/(sanalpos|posnet|secure|3d|odeme)/i.test(page.url() || '')) return page.url()
    await bekle(1000)
  }
  return null
}

module.exports = {
  URL,
  DILLER,
  NEFES_SECENEKLERI,
  itoSorgu,
  itoSecimUygula,
  itoBelgeFormu,
  odemeAdimlariniYurut,
  itoAkis,
  bankaPenceresiniBekle,
  // test/yardımcı
  alanDoldur,
  butonaBas,
  kendoSec,
  epostaDoldur,
  kosullariOnayla,
}
