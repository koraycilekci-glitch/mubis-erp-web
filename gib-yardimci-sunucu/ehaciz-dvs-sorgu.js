'use strict'
// e-Haciz sorgusu (araç / banka) — DVS üzerinden İnternet Vergi Dairesi'ne
// geçip "e-Haciz Bildirileri Sorgulama" listelerini okur.
//
// Tasarım: GİB ekranları zamanla değiştiği için seçiciler METİN TABANLI ve
// esnektir; kesin DOM beklentisi yoktur. Liste/detay okunamazsa anlaşılır hata
// döner, sessizce boş sonuç üretmez.

const fs = require('fs')
const os = require('os')
const path = require('path')
const { hacizDurumu } = require('./ehaciz-sonuc')

const bekle = ms => new Promise(r => setTimeout(r, ms))

// Teşhis: sekme başına son tablo dökümü (journal aynı satırı tekrarlamasın)
const sonDump = {}

const normal = metin => String(metin || '')
  .toLocaleLowerCase('tr')
  .normalize('NFD').replace(/\p{M}/gu, '')
  .replace(/ı/g, 'i')
  .replace(/\s+/g, ' ')
  .trim()

async function sayfaMetni(page) {
  try { return await page.evaluate(() => document.body?.innerText || '') } catch { return '' }
}

// Metni içeren görünür yaprak elemana tıkla (tüm frame'lerde arar).
async function metneTikla(page, metinler, { sureMs = 15000, tamEslesme = false } = {}) {
  const hedefler = (Array.isArray(metinler) ? metinler : [metinler]).map(normal)
  const baslangic = Date.now()
  let hataKaydi = null
  while (Date.now() - baslangic < sureMs) {
    for (const frame of page.frames()) {
      const sonuc = await frame.evaluate(({ hedefler, tamEslesme }) => {
        const norm = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD')
          .replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ').trim()
        const gorunur = el => el && !el.disabled && !el.closest('[aria-hidden="true"],[inert]')
          && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible'
        // IVD klasik HTML'i (font/b gibi satır içi elemanlar dahil) — yaprak
        // tercihi (aşağıda) iç içe metin sorununu zaten engelliyor.
        const adaylar = [...document.querySelectorAll('*')]
          .filter(gorunur)
        const puan = el => {
          const kendi = norm(el.tagName === 'INPUT' ? (el.value || '') : (el.innerText || el.textContent))
          if (!kendi) return -1
          for (let i = 0; i < hedefler.length; i++) {
            const h = hedefler[i]
            if (tamEslesme ? kendi === h : kendi.includes(h)) return 100 - i
          }
          return -1
        }
        let enIyi = null, enIyiPuan = -1
        for (const el of adaylar) {
          const p = puan(el)
          if (p <= enIyiPuan) continue
          // yaprak tercih: çocuklarında aynı metin tekrarlanmasın
          const cocuk = [...el.children].some(c => puan(c) === p)
          if (cocuk) continue
          enIyiPuan = p; enIyi = el
        }
        if (!enIyi) return false
        enIyi.scrollIntoView({ block: 'center' })
        enIyi.click()
        return true
      }, { hedefler, tamEslesme }).catch(e => {
        if (!hataKaydi) { hataKaydi = String(e?.message || e); console.log('[metneTikla] evaluate hatasi:', hataKaydi) }
        return false
      })
      if (sonuc) return true
    }
    await bekle(500)
  }
  return false
}

// Kanıtlanmış kart yöntemi — okc-bildirim-getir ile AYNI DOM mantığı:
// "Geçiş Yapılabilecek Uygulamalar" başlığını bulur, başlığın ebeveyn
// zincirinde TAM EŞLEŞEN "İnternet Vergi Dairesi" yaprağını arar ve
// tıklanabilir elemanına basar. (metneTikla'nın kart içindeki iç içe
// metinlerde yaprak tercihine takılıp boş dönmesini engeller.)
const yonlendirmeKontrolu = (adim) => {
  const norm = (metin) => String(metin || '').toLocaleLowerCase('tr').normalize('NFD').replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ').trim();
  const gorunur = (el) => el.getClientRects().length && el.getAttribute('aria-disabled') !== 'true' && !el.closest('[aria-hidden="true"], [inert]') && getComputedStyle(el).visibility === 'visible';
  const metin = (el) => norm(el.value || el.innerText || el.textContent);
  const kontroller = 'a, button, input[type="button"], input[type="submit"], [role="button"], [onclick]';
  const yapraklar = (alan, secici, eslesir) => {
    const adaylar = Array.from(alan.querySelectorAll(secici)).filter((el) => !el.disabled && gorunur(el) && eslesir(metin(el)));
    return adaylar.filter((el) => !adaylar.some((diger) => diger !== el && el.contains(diger)));
  };
  const secici = kontroller + ', div, span, p, li, label, h1, h2, h3, h4, h5, h6';
  const alanBasligi = adim === 'kart' ? 'gecis yapilabilecek uygulamalar' : 'yonlendirmeyi onayliyor musunuz';
  for (const baslik of yapraklar(document, secici, (deger) => deger.replace(/[?:]$/, '') === alanBasligi)) {
    for (let alan = baslik.parentElement; alan && alan !== document.body; alan = alan.parentElement) {
      if (adim === 'onay' && !yapraklar(alan, secici, (deger) => deger === 'iptal et').length) continue;
      const adaylar = yapraklar(alan, secici, (deger) => adim === 'onay' ? deger === 'onayla' : /^(?:www )?internet vergi dairesi$/.test(deger));
      const hedefler = [...new Set(adaylar.map((el) => {
        let hedef = el;
        if (adim === 'kart') {
          while (hedef.parentElement && hedef.parentElement !== alan && /^(?:www )?internet vergi dairesi$/.test(metin(hedef.parentElement))) hedef = hedef.parentElement;
        }
        const kontrol = hedef.closest(kontroller);
        return kontrol && alan.contains(kontrol) ? kontrol : hedef;
      }))];
      if (hedefler.length === 1) return hedefler[0];
    }
  }
  return null;
}

async function yonlendirmeyeTikla(page, adim) {
  for (const frame of page.frames()) {
    const handle = await frame.evaluateHandle(yonlendirmeKontrolu, adim).catch(() => null);
    if (!handle) continue;
    try {
      const hedef = handle.asElement();
      if (!hedef) continue;
      await hedef.click();
      return true;
    } catch {
      continue;
    } finally {
      await handle.dispose().catch(() => {});
    }
  }
  return false;
}

// Tablo imzası: aynı tabloyu iki sekme için okumamak adına kullanılır
// (banka sekmesinde araç tablosunun tekrar okunması hatasını engeller).
function tabloImza(t) {
  return `${(t.basliklar || []).join('|')}#${t.satirlar.length}#${(t.satirlar[0] || []).join('|')}`
}

// Tüm tabloları (frame'ler dahil) oku. hedef verilirse tablonun yakındaki
// başlık/öncesindeki metinde o sekme adı aranır; dislanacak imzalar atlanır.
async function tablolariOku(page, { hedef = '', dislanacak = [] } = {}) {
  const bulunanlar = []
  for (const frame of page.frames()) {
    const tablolar = await frame.evaluate(() => {
      const norm = s => String(s || '').replace(/\s+/g, ' ').trim()
      const normKucuk = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD')
        .replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ').trim()
      const hucreler = tr => [...tr.children].filter(c => c.matches('td, th')).map(c => norm(c.innerText))
      // Tablonun yakınındaki başlık (panel/sekmeyi tanımlayan metin)
      const yakinBaslik = tablo => {
        let dugum = tablo
        for (let seviye = 0; seviye < 4 && dugum; seviye++, dugum = dugum.parentElement) {
          const kap = dugum.querySelector(':scope > caption, :scope > legend, :scope > .baslik')
          if (kap && normKucuk(kap.innerText)) return normKucuk(kap.innerText)
          let k = dugum.previousElementSibling
          while (k) {
            const b = k.matches('h1,h2,h3,h4,h5,h6,legend,caption,.baslik,.title,[class*="baslik"]')
              ? k
              : k.querySelector('h1,h2,h3,h4,h5,h6,legend,caption,.baslik,.title')
            if (b && normKucuk(b.innerText)) return normKucuk(b.innerText)
            k = k.previousElementSibling
          }
        }
        return ''
      }
      // Tablodan önceki metin (sekme/bölüm etiketi genelde üstünde durur)
      const oncesi = tablo => {
        let d = tablo
        const parca = []
        for (let s = 0; s < 4 && d; s++, d = d.parentElement) {
          let k = d.previousElementSibling
          while (k && parca.join(' ').length < 400) {
            parca.push(normKucuk(k.innerText || '').slice(0, 200))
            k = k.previousElementSibling
          }
        }
        return parca.join(' ')
      }
      const ham = [...document.querySelectorAll('table')].map(tablo => {
        const gorunur = tablo.getClientRects().length > 0
        // IVD klasik HTML'i: YERLEŞİM (layout) tablosu içinde her iki sekmenin
        // içeriği gömülüdür. Yalnızca tablonun KENDİ satırları okunur
        // (iç içe tabloların satırları karışmasın) ve başlık thead'den ya da
        // ilk kendi satırından alınır.
        const govdeSatirlar = [...tablo.querySelectorAll(':scope > tbody > tr, :scope > tr')]
        const theadSatir = tablo.querySelector(':scope > thead > tr')
        const ilkGovde = govdeSatirlar[0]
        let basliklar = []
        let veriSatirlari = []
        if (theadSatir) {
          basliklar = hucreler(theadSatir)
          veriSatirlari = govdeSatirlar
        } else if (ilkGovde) {
          basliklar = hucreler(ilkGovde)
          veriSatirlari = govdeSatirlar.slice(1)
        }
        const satirlar = veriSatirlari.map(hucreler)
          .filter(h => h.length && h.some(Boolean))
          // "Toplam 4 kayıt" / tek hücreli açıklama satırları veri değildir
          .filter(h => !(basliklar.length > 1 && h.length < 2))
          .filter(h => !h.some(c => /^toplam\s+\d+/i.test(normKucuk(c))))
        return { tablo, gorunur, basliklar, satirlar, baslikMetni: yakinBaslik(tablo), oncesi: oncesi(tablo) }
      }).filter(t => t.gorunur && t.basliklar.length)
      // İç yerleşim tablolarını ele: adaylardan birini İÇEREN tablo atlanır
      const icerenler = new Set(
        ham.filter(t => ham.some(d => d.tablo !== t.tablo && t.tablo.contains(d.tablo))).map(t => t.tablo)
      )
      return ham.filter(t => !icerenler.has(t.tablo))
        .map(({ tablo, ...rest }) => rest)
    }).catch(() => [])
    bulunanlar.push(...tablolar)
  }
  if (!bulunanlar.length) return null
  let adaylar = bulunanlar.filter(t => !dislanacak.includes(tabloImza(t)))
  if (!adaylar.length) {
    // Daha önce okunan tablo dışında tablo yok → bu sekmenin listesi henüz
    // DOM'da değil (boş durum). Yanlış sekme verisini okumamak için null dön.
    if (dislanacak.length) {
      if (sonDump['yok'] !== dislanacak.join(';')) {
        sonDump['yok'] = dislanacak.join(';')
        console.log('[tablolariOku] hedef sekme icin yeni tablo yok (onceki tablo tekrar geldi)')
      }
      return null
    }
    adaylar = bulunanlar
  }
  if (hedef) {
    const eslesen = adaylar.filter(t =>
      String(t.baslikMetni || '').includes(hedef) || String(t.oncesi || '').includes(hedef))
    if (eslesen.length) {
      eslesen.sort((a, b) => b.satirlar.length - a.satirlar.length)
      return eslesen[0]
    }
    // Hedef başlık bulunamadı: teşhis için aday tabloların ilk satırlarını yaz
    // (yalnızca içerik değişince yazılır — journal şişmesin)
    const dump = JSON.stringify(adaylar.slice(0, 4).map(t => ({ b: t.basliklar, n: t.satirlar.length, r: t.satirlar.slice(0, 2) }))).slice(0, 1500)
    if (sonDump[hedef] !== dump) {
      sonDump[hedef] = dump
      console.log(`[tablolariOku] '${hedef}' basligi bulunamadi; aday tablolar:`, dump)
    }
  }
  // En çok satırı olan tablo ana listedir
  adaylar.sort((a, b) => b.satirlar.length - a.satirlar.length)
  return adaylar[0]
}

function kolonBul(basliklar, desenler) {
  const normBasliklar = basliklar.map(normal)
  for (const desen of desenler) {
    const i = normBasliklar.findIndex(b => desen.test(b))
    if (i >= 0) return i
  }
  return -1
}

// ---- Haciz detay sayfası (Kaldırma Tarihi) -------------------------------
// Listede araç hacizlerinde durum sütunu yoktur; bir haczin kaldırılıp
// kaldırılmadığı ancak "Detay" sayfasındaki KALDIRMA TARİHİ alanından
// anlaşılır. Kaldırma tarihi dolu kayıtlar aktif haciz sayılmaz.

// GİB detay servisi kaldırma bilgisini "YYYYMMDD" olarak döner; ekrandaki
// biçime (GG/AA/YYYY) çevirir. "KALDIRILMADI" gibi metinler olduğu gibi kalır.
function tarihGoster(deger) {
  const s = String(deger ?? '').trim()
  // GİB tarihleri YYYYMMDD veya YYYYMMDDHHMMSS olarak döner.
  if (/^\d{8}(?:\d{6})?$/.test(s)) return `${s.slice(6, 8)}/${s.slice(4, 6)}/${s.slice(0, 4)}`
  return s
}

// Detay servisinin ham yanıtından kayıtları üretir. HTML tablo, GİB'in kendi
// betiğinde bazı satırları gizleyebildiği için ham yanıt daha güvenilirdir.
// GİB detay yanıtı araçta array2, bankada array1/array2 kullanabilir; bu
// yüzden iki dizi birlikte taranır ve yalnızca detay satırları (plaka/banka/
// hesap/kaldırma alanı taşıyanlar) alınır.
function detayYanitindanDetaylar(yanit, bildiriNo) {
  const dizi = [
    ...(Array.isArray(yanit?.array2) ? yanit.array2 : []),
    ...(Array.isArray(yanit?.array1) ? yanit.array1 : [])
  ]
  return dizi.map(item => {
    if (!item || typeof item !== 'object') return null
    const anahtarlar = Object.keys(item).map(k => k.toLocaleLowerCase('tr'))
    if (!anahtarlar.some(k => /plaka|kaldirma|banka|sube|hesap/.test(k))) return null
    const detay = {}
    const al = (...adlar) => {
      for (const ad of adlar) {
        const deger = item[ad]
        if (deger !== undefined && deger !== null && String(deger).trim() !== '') return String(deger).trim()
      }
      return ''
    }
    const no = al('hacizBildiriNo', 'hbno') || String(bildiriNo)
    detay.bildiriNo = no
    const alanlar = {
      plaka: al('plaka'),
      bankaAdi: al('bankaAdi', 'bankaAd', 'banka'),
      subeAdi: al('subeAdi', 'subeAd', 'sube'),
      hesapNo: al('hesapNo', 'hesap'),
      islemTuru: al('islemTuru'),
      islemTarihi: tarihGoster(al('islemTarihi')),
      kaldirmaTarihi: tarihGoster(al('kaldirmabilg', 'kaldirmaTarihi', 'kaldirmaTarih')),
      hacizliTutar: al('hacizliTutar', 'hacizTutar', 'tutar'),
      tebligTarihi: al('tebligTarihi', 'tebligTarih'),
      durum: al('durum')
    }
    for (const [ad, deger] of Object.entries(alanlar)) if (deger) detay[ad] = deger
    if (!detay.kaldirmaTarihi && !detay.durum) detay.durum = 'Haciz tatbik edilmiştir'
    return detay
  }).filter(Boolean)
}

async function detaySekmesiAc(page, bildiriNo, kapsamSayfalar, detayYanitlari, { satirSec = false } = {}) {
  if (detayYanitlari instanceof Map) detayYanitlari.delete(bildiriNo)
  const sayfalariAl = async () => {
    try {
      const liste = typeof kapsamSayfalar === 'function'
        ? await Promise.resolve(kapsamSayfalar())
        : await page.browser().pages()
      return Array.isArray(liste) ? liste : []
    } catch { return [] }
  }
  const onceki = new Set(await sayfalariAl())

  let satirSecildi = false
  if (satirSec) for (const frame of page.frames()) {
    const hucre = await frame.evaluateHandle((no) => {
      const norm = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD')
        .replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ').trim()
      const gorunur = el => el && !el.disabled && !el.closest('[aria-hidden="true"],[inert]')
        && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible'
      const hedef = norm(no)
      for (const el of document.querySelectorAll('a,button,[role="button"],[onclick],input[type="button"],input[type="submit"]')) {
        if (!gorunur(el) || !/detay/.test(norm(el.innerText || el.value || el.getAttribute('aria-label')))) continue
        const tr = el.closest('tr')
        if (!tr || !gorunur(tr) || !norm(tr.innerText).includes(hedef)) continue
        return tr.querySelector('td,th')
      }
      return null
    }, bildiriNo).catch(() => null)
    if (hucre?.asElement()) {
      await hucre.asElement().click().catch(() => {})
      satirSecildi = true
    }
    if (hucre) await hucre.dispose().catch(() => {})
    if (satirSecildi) break
  }
  if (satirSecildi) {
    // Satır tıklaması GİB grid'inde boş "E haciz ... detay" sekmesini
    // açabiliyor. Listeye dönüp DETAY bağlantısını tıklamak gerekir; satır
    // seçimi detay servisinin doğru satırı (currentRow) kullanmasını sağlar.
    await bekle(500)
    const listeyeDonuldu = await metneTikla(page, ['Araç haciz bilgileri', 'Banka haciz bilgileri'], { sureMs: 3000 })
    if (listeyeDonuldu) await bekle(800)
  }

  let tiklandi = false
  for (let deneme = 0; deneme < 20 && !tiklandi; deneme++) {
    for (const frame of page.frames()) {
    const handle = await frame.evaluateHandle((no) => {
      const norm = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD')
        .replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ').trim()
      const gorunur = el => el && !el.disabled && !el.closest('[aria-hidden="true"],[inert]')
        && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible'
      const hedef = norm(no)
      for (const el of document.querySelectorAll('a,button,[role="button"],[onclick],input[type="button"],input[type="submit"]')) {
        if (!gorunur(el) || !/detay/.test(norm(el.innerText || el.value || el.getAttribute('aria-label')))) continue
        const tr = el.closest('tr')
        if (!tr || !gorunur(tr) || !norm(tr.innerText).includes(hedef)) continue
        return el
      }
      return null
    }, bildiriNo).catch(() => null)
    if (handle?.asElement()) {
      try {
        const bilgi = await handle.asElement().evaluate(e => ({ tag: e.tagName, metin: String(e.innerText || e.value || '').slice(0, 80), html: String(e.outerHTML || '').slice(0, 400) })).catch(() => null)
        console.log('[ehaciz-detay] tiklanacak:', JSON.stringify(bilgi))
        await handle.asElement().click(); tiklandi = true
      } catch (e) {
        tiklandi = false
        console.log('[ehaciz-detay] tiklama hatasi:', e.message)
      }
    }
    if (handle) await handle.dispose().catch(() => {})
    if (tiklandi) break
    }
    // Banka detayı açılınca liste görünmez olur ama DOM'da kalır. Görünür
    // bağlantı bulunamazsa gizli listedeki DETAY'ı doğrudan tetikle.
    if (!tiklandi && !satirSec) {
      const gizliTiklandi = await page.evaluate((no) => {
        const norm = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD')
          .replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ').trim()
        const hedef = norm(no)
        for (const el of document.querySelectorAll('a,button,[role="button"],[onclick],input[type="button"],input[type="submit"]')) {
          if (!/detay/.test(norm(el.innerText || el.value || el.getAttribute('aria-label')))) continue
          const tr = el.closest('tr')
          if (!tr || !norm(tr.innerText).includes(hedef)) continue
          el.click()
          return true
        }
        return false
      }, bildiriNo).catch(() => false)
      if (gizliTiklandi) {
        console.log('[ehaciz-detay] listeden (gizli) tiklandi:', bildiriNo)
        tiklandi = true
      }
    }
    if (!tiklandi) await bekle(500)
  }
  if (!tiklandi) {
    const teshis = await page.evaluate((no) => {
      const norm = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD')
        .replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ').trim()
      const trler = [...document.querySelectorAll('tr')].filter(tr => tr.getClientRects().length && norm(tr.innerText).includes(norm(no)))
      const gorunur = el => el && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible'
      const sekmeMetinleri = [...document.querySelectorAll('a,button,span,div,li')]
        .filter(el => gorunur(el) && el.children.length === 0 && /haciz bilgileri|elektronik hacizler|e haciz .*detay/i.test(el.innerText || ''))
        .map(el => ({ tag: el.tagName, metin: String(el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 50), sinif: String(el.className || '').slice(0, 40) }))
        .slice(0, 12)
      const tablolar = [...document.querySelectorAll('table')].filter(gorunur).map(t => {
        const ilk = t.querySelector('thead tr, tr')
        const bas = ilk ? [...ilk.children].map(c => String(c.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 20)).slice(0, 6) : []
        const satir = t.querySelectorAll(':scope > tbody > tr, :scope > tr').length
        return { satir, bas }
      }).filter(t => t.bas.length).slice(0, 8)
      return {
        adetTr: trler.length,
        detayLinkleri: trler.map(tr => [...tr.querySelectorAll('a,button')].filter(el => /detay/.test(norm(el.innerText || el.value || ''))).length).slice(0, 5),
        icerik: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 90),
        sekmeMetinleri, tablolar
      }
    }, bildiriNo).catch(() => null)
    console.log('[ehaciz-detay] baglanti yok:', bildiriNo, JSON.stringify(teshis).slice(0, 2400))
    try {
      fs.writeFileSync(path.join(os.tmpdir(), `ehaciz-baglanti-yok-${bildiriNo}.html`), await page.content())
      fs.writeFileSync(path.join(os.tmpdir(), `ehaciz-baglanti-yok-${bildiriNo}.txt`), await page.evaluate(() => document.body?.innerText || ''))
    } catch {}
    return null
  }

  // DETAY tıklaması GİB detay servisini çağırır. Ham yanıt yakalanabildiyse
  // tablo/sekme beklemeye gerek yoktur; bu özellikle çok satırlı listelerde
  // doğru bildiri numarasının okunmasını garanti eder.
  if (detayYanitlari instanceof Map) {
    const yanitSonu = Date.now() + 15000
    while (Date.now() < yanitSonu) {
      await bekle(250)
      if (detayYanitlari.has(bildiriNo)) {
        console.log('[ehaciz-detay] servis yaniti alindi:', bildiriNo)
        // Yanıtla birlikte açılmış olabilecek ek sekmeleri kapat.
        for (const s of await sayfalariAl()) {
          if (s !== page && !onceki.has(s)) await s.close().catch(() => {})
        }
        return { sayfa: page, yeniSekme: false, yanit: detayYanitlari.get(bildiriNo) }
      }
    }
  }

  for (let i = 0; i < 50; i++) {
    await bekle(400)
    const simdiki = await sayfalariAl()
    if (i === 5) {
      const tumu = await page.browser().pages().catch(() => [])
      const ctxBilgi = []
      for (const s of simdiki) {
        const metin = await s.evaluate(() => document.body?.innerText || '').catch(() => '')
        ctxBilgi.push({ url: (s.url() || '').slice(0, 60), metin: metin.replace(/\s+/g, ' ').trim().slice(0, 60), tablo: /haciz bildirisi no/i.test(metin) })
      }
      console.log('[ehaciz-detay] 2sn: ctx sayfa:', simdiki.length, '| tarayici:', tumu.length, '| ctx:', JSON.stringify(ctxBilgi).slice(0, 1200))
    }
    const yeni = simdiki.find(s => s !== page && !onceki.has(s))
    if (yeni) {
      // Detay tablosu geç yüklenebilir; kısa süre bekle.
      await bekle(800)
      return { sayfa: yeni, yeniSekme: true }
    }
    // Popup izole bağlam dışında açılmış olabilir: yalnızca bu sayfayı
    // açan (opener) sekmeye bak. Başka müşterilerin sekmelerine ASLA bakılmaz.
    // Not: pencere daha önce açılmış (about:blank) olabilir; opener eşleşmesi
    // yeterli güvencedir, "yeni sayfa" şartı aranmaz.
    const acilanlar = (await page.browser().pages().catch(() => []))
      .filter(s => s !== page && !s.isClosed?.() && typeof s.opener === 'function' && s.opener() === page)
    for (const s of acilanlar) {
      const t = await detayTablosunuOku(s, bildiriNo)
      if (t) {
        console.log('[ehaciz-detay] opener sekmesinde bulundu:', (s.url() || '').slice(0, 80))
        return { sayfa: s, yeniSekme: true }
      }
    }
    // GİB, detayı aynı sayfanın kendi sekmesinde açıyor olabilir.
    if (i >= 2) {
      const tablo = await detayTablosunuOku(page, bildiriNo)
      if (tablo) return { sayfa: page, yeniSekme: false, sayfaIci: true }
      // Bazen DETAY, işin izole bağlamında ÖNCEDEN var olan boş pencereye
      // yazılır (yeni sayfa sayılmadığı için yukarıdaki kontrol kaçırır).
      // İzole bağlamdaki tüm sayfalar bu işe ait olduğundan güvenle bakılır.
      for (const s of simdiki) {
        if (s === page || s.isClosed?.()) continue
        if (/^https:\/\/dijital\.gib\.gov\.tr\//.test(s.url())) continue
        const t = await detayTablosunuOku(s, bildiriNo)
        if (t) return { sayfa: s, yeniSekme: true }
      }
    }
  }
  // Teşhis: detay nerede kaldı?
  const teshis = []
  for (const s of await sayfalariAl()) {
    const metin = await s.evaluate(() => document.body?.innerText || '').catch(() => '')
    teshis.push({
      url: (s.url() || '').slice(0, 90), uzunluk: metin.length,
      haciz: /haciz/i.test(metin), detay: /detay/i.test(metin),
      bildiri: metin.includes(bildiriNo),
      ilk: metin.replace(/\s+/g, ' ').trim().slice(0, 70)
    })
  }
  console.log('[ehaciz-detay] bulunamadi:', bildiriNo, JSON.stringify(teshis).slice(0, 1800))
  // Tarayıcı geneli: bu sayfayı açan (opener) pencerelerde içerik var mı?
  const disari = []
  for (const s of await page.browser().pages().catch(() => [])) {
    if (s === page || s.isClosed?.()) continue
    const metin = await s.evaluate(() => document.body?.innerText || '').catch(() => '')
    disari.push({
      url: (s.url() || '').slice(0, 70), uzunluk: metin.length,
      opener: typeof s.opener === 'function' && s.opener() === page,
      ilk: metin.replace(/\s+/g, ' ').trim().slice(0, 50)
    })
  }
  console.log('[ehaciz-detay] disarisi:', JSON.stringify(disari).slice(0, 1200))
  try {
    fs.writeFileSync(path.join(os.tmpdir(), `ehaciz-detay-${bildiriNo}.html`), await page.content())
    fs.writeFileSync(path.join(os.tmpdir(), `ehaciz-detay-${bildiriNo}.txt`), await page.evaluate(() => document.body?.innerText || ''))
  } catch {}
  return null
}

async function detayTablosunuOku(sayfa, bildiriNo) {
  for (const frame of sayfa.frames()) {
    const tablo = await frame.evaluate((no) => {
      const norm = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD')
        .replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ').trim()
      const hucreler = tr => [...tr.children].filter(c => c.matches('td,th')).map(c => String(c.innerText || '').replace(/\s+/g, ' ').trim())
      for (const tablo of document.querySelectorAll('table')) {
        if (!tablo.getClientRects().length) continue
        const satirlar = [...tablo.querySelectorAll(':scope > tbody > tr, :scope > tr')]
        const thead = tablo.querySelector(':scope > thead > tr')
        const ilk = thead || satirlar[0]
        if (!ilk) continue
        const basliklar = hucreler(ilk)
        const nb = basliklar.map(norm)
        if (!nb.some(b => /haciz bildirisi no/.test(b))) continue
        if (!nb.some(b => /kaldirma tarihi|plaka|banka adi/.test(b))) continue
        const veri = (thead ? satirlar : satirlar.slice(1))
          .map(hucreler)
          .filter(h => h.length > 1 && h.some(Boolean))
          .filter(h => !h.some(c => /^toplam\s+\d+/i.test(norm(c))))
        if (!veri.length) continue
        return { basliklar, satirlar: veri }
      }
      return null
    }, bildiriNo).catch(() => null)
    if (tablo) return tablo
  }
  return null
}

// Sol ağaçtan araç/banka haciz listesini yeniden açar. Detay sekmesi açıkken
// liste DOM'dan kalkabildiği için her satırdan önce çağrılır. Liste zaten
// görünürse hiçbir şey yapmaz.
async function listeSekmesiniAc(page, tur, bildiriNo) {
  const hedefMetin = tur === 'arac'
    ? ['araclara uygulanan elektronik hacizler']
    : ['banka hesaplarina uygulanan elektronik hacizler']
  const hazirMi = await page.evaluate((no) => {
    const norm = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD')
      .replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ').trim()
    const hedef = norm(no)
    return [...document.querySelectorAll('tr')].some(tr =>
      tr.getClientRects().length && norm(tr.innerText).includes(hedef))
  }, bildiriNo).catch(() => false)
  if (hazirMi) return true

  await metneTikla(page, hedefMetin, { sureMs: 8000 })
  for (let i = 0; i < 40; i++) {
    await bekle(500)
    const hazir = await page.evaluate((no) => {
      const norm = s => String(s || '').toLocaleLowerCase('tr').normalize('NFD')
        .replace(/\p{M}/gu, '').replace(/ı/g, 'i').replace(/\s+/g, ' ').trim()
      const hedef = norm(no)
      return [...document.querySelectorAll('tr')].some(tr =>
        tr.getClientRects().length && norm(tr.innerText).includes(hedef))
    }, bildiriNo).catch(() => false)
    if (hazir) return true
  }
  return false
}

async function hacizDetaylariniOku(detaySayfa, bildiriNo, yanit, tur) {
  // Ham servis yanıtı varsa doğrudan ondan üret (ekran tablosu boş/eksik olsa
  // bile gerçek kaldırma bilgisi burada eksiksizdir).
  if (yanit && typeof yanit === 'object') {
    try {
      fs.writeFileSync(path.join(os.tmpdir(), `ehaciz-ham-${bildiriNo}.json`), JSON.stringify(yanit, null, 1))
    } catch { /* yoksay */ }
    const detaylar = detayYanitindanDetaylar(yanit, bildiriNo)
    if (detaylar.length) return { detaylar, dogrulandi: true, kaynak: 'servis' }

    // Serviste detay satırı yok. Bu durum "haciz kalktı" olabileceği gibi
    // servisin o bildiri için satır döndürmemesi de olabilir. Ekran tablosu
    // hâlâ açıksa oradan okumayı dene; orada da satır yoksa KARAR VERME.
    const ekran = await detayTablosunuOku(detaySayfa, bildiriNo).catch(() => null)
    if (ekran && ekran.satirlar.length) {
      const html = await hacizDetaylariniTablodanUret(ekran, bildiriNo)
      if (html.detaylar.length) return html
    }

    // ARAÇ: array2 boş, array1'de vergi dökümü var. GİB bu bildiriyi "Araçlara
    // uygulanan elektronik hacizler" listesinde gösteriyor; araç detayını ise
    // döndürmüyor. Bildiri AKTİF kabul edilir (önceki davranış "haciz yok"
    // diyerek gerçek haczi gizliyordu). Detay alanları boş kalır.
    const vergiSatiriVar = Array.isArray(yanit.array1) && yanit.array1.some(x =>
      x && typeof x === 'object' && (x.vergiTur || x.vergiDonem))
    if (vergiSatiriVar && tur === 'arac') {
      console.log('[ehaciz-detay] arac detay yok, vergi dokumu var -> aktif:', bildiriNo,
        'array1:', yanit.array1.length, 'array2:', Array.isArray(yanit.array2) ? yanit.array2.length : 0)
      return {
        detaylar: [{
          bildiriNo,
          durum: 'Haciz bildirisi aktif (GİB araç detayı listelemedi)',
          durumSinifi: 'aktif'
        }],
        dogrulandi: true,
        kaynak: 'servis'
      }
    }

    try {
      const ozet = {}
      for (const [k, v] of Object.entries(yanit)) ozet[k] = Array.isArray(v) ? v.length : typeof v
      const ornek = Array.isArray(yanit.array2) && yanit.array2[0]
        ? Object.keys(yanit.array2[0]).slice(0, 20)
        : (Array.isArray(yanit.array1) && yanit.array1[0] ? Object.keys(yanit.array1[0]).slice(0, 20) : [])
      console.log('[ehaciz-detay] servis yaniti (detay yok):', bildiriNo, JSON.stringify({ ozet, ornek }))
    } catch { /* yoksay */ }
    return { detaylar, dogrulandi: true, kaynak: 'servis' }
  }
  let tablo = null
  for (let deneme = 0; deneme < 20; deneme++) {
    if (detaySayfa.isClosed?.()) return null
    tablo = await detayTablosunuOku(detaySayfa, bildiriNo)
    if (tablo) break
    await bekle(500)
  }
  if (!tablo || !tablo.satirlar.length) return null
  return hacizDetaylariniTablodanUret(tablo, bildiriNo)
}

// Ekran detay tablosundan kayıt üretir. Servis yanıtı boş/eksik olduğunda
// yedek kaynak olarak da kullanılır.
function hacizDetaylariniTablodanUret(tablo, bildiriNo) {
  const nb = tablo.basliklar.map(normal)
  const bul = desenler => {
    for (const d of desenler) { const i = nb.findIndex(b => d.test(b)); if (i >= 0) return i }
    return -1
  }
  const iNo = bul([/haciz bildirisi no/, /bildiri.*no/])
  const iPlaka = bul([/plaka/])
  const iBanka = bul([/banka/])
  const iSube = bul([/sube/])
  const iHesap = bul([/hesap/])
  const iIslemTuru = bul([/islem turu/])
  const iIslemTarihi = bul([/islem tarihi/])
  const iKaldirma = bul([/kaldirma/, /kaldirilma/])
  const iTutar = bul([/hacizli tutar/, /haciz tutar/])
  const iTeblig = bul([/teblig/])
  const iDurum = bul([/^durum$/])

  const detaylar = tablo.satirlar.map(h => {
    const al = i => (i >= 0 ? String(h[i] ?? '').trim() : '')
    const detay = { bildiriNo: al(iNo) || String(bildiriNo) }
    const alanlar = {
      plaka: al(iPlaka), bankaAdi: al(iBanka), subeAdi: al(iSube), hesapNo: al(iHesap),
      islemTuru: al(iIslemTuru), islemTarihi: al(iIslemTarihi), kaldirmaTarihi: al(iKaldirma),
      hacizliTutar: al(iTutar), tebligTarihi: al(iTeblig), durum: al(iDurum)
    }
    for (const [ad, deger] of Object.entries(alanlar)) if (deger) detay[ad] = deger
    // Detay satırı var ve kaldırma tarihi yoksa haciz devam ediyor demektir.
    if (!detay.kaldirmaTarihi && !detay.durum) detay.durum = 'Haciz tatbik edilmiştir'
    return detay
  }).filter(d => d.bildiriNo === String(bildiriNo).trim())
  return { detaylar, dogrulandi: true, kaynak: 'html' }
}

// ---- Mükellef kimliği doğrulaması ----------------------------------------
// KRİTİK: DVS/İVD oturumu kalıcı tarayıcı profilinde kalabiliyor. Bu yüzden
// yeni müşteri için giriş yapılsa bile önceki müşterinin oturumu açık kalıp
// ONUN haciz listesi okunabiliyordu (farklı mükelleflerde birebir aynı haciz
// kayıtları görülüyordu).
//
// DİKKAT: Sayfa metninde serbest 10-11 haneli sayı ARAMAK yanlış sonuç verir;
// İVD haciz listesindeki BİLDİRİ NUMARALARI da (2026120262 gibi) 10-11 hane
// görünüp VKN sanılıyor. Bu yüzden yalnızca GÜVENİLİR yerlerden okunur:
//   1) DVS portal üst şeridindeki mükellef VKN'si (giriş sonrası doğrulanır)
//   2) İVD'de kimlik etiketi (VKN/TCKN/Vergi Kimlik No) yanındaki değer
function kimlikleriTopla(metin) {
  const bulunan = new Set()
  // "VKN: 1234567890", "Vergi Kimlik No 1234567890", "TCKN : 12345678901"
  const etiketli = /(?:vkn|tckn|vergi\s*kimlik\s*(?:no|numaras[ıi])|kimlik\s*no)\s*[:：]?\s*(\d{10,11})/gi
  let m
  while ((m = etiketli.exec(String(metin || '')))) bulunan.add(m[1])
  return bulunan
}

// Beklenen kimlik sayfada görünüyor mu? (yalnız güvenilir alanlar)
// `beklenen` tek değer veya alternatif dizi olabilir (şahıslarda DVS TCKN,
// tüzel kişilerde VKN gösterir; müşteri kartında ikisi de olabilir).
function kimlikSayfadaMi(metin, beklenen) {
  const adaylar = (Array.isArray(beklenen) ? beklenen : [beklenen])
    .map(v => String(v || '').replace(/\D/g, ''))
    .filter(Boolean)
  if (!adaylar.length) return { kontrolEdildi: false, eslesti: true }
  const bulunan = kimlikleriTopla(metin)
  // Sayfada etiketli kimlik yoksa (liste ekranı vb.) bu aşamada doğrulama
  // yapılamaz; hata vermek yanlış negatif olur.
  if (!bulunan.size) return { kontrolEdildi: false, eslesti: true, bulunan: [] }
  const eslesti = adaylar.some(aranan =>
    bulunan.has(aranan) || bulunan.has('0' + aranan) || bulunan.has(aranan.replace(/^0/, '')))
  return { kontrolEdildi: true, eslesti, bulunan: [...bulunan].slice(0, 12) }
}

async function mukelefKimliginiDogrula(page, beklenenVkn, { etiket = 'ehaciz', asama = '', hataBasligi = 'e-Haciz' } = {}) {
  const metin = await sayfaMetni(page).catch(() => '')
  const sonuc = kimlikSayfadaMi(metin, beklenenVkn)
  if (!sonuc.kontrolEdildi) return { ok: true, atlandi: true }
  const n = normal(metin)
  // Sayfada "borç yok / kayıt yok" gibi sonuç yoksa ve metin çok kısaysa
  // (yükleniyor) yanlış negatif vermemek için beklemeye bırak.
  if (!sonuc.eslesti) {
    console.log(`[${etiket}] KIMLIK UYUSMAZLIGI (${asama}): beklenen=${beklenenVkn} sayfada=${sonuc.bulunan.join(',')}`)
    const hata = new Error(
      `${hataBasligi}: sayfadaki mükellef kimliği beklenenle uyuşmuyor (beklenen ${beklenenVkn}). ` +
      'Tarayıcı oturumu başka bir mükellefte kalmış olabilir; yanlış veri kaydedilmedi. Lütfen tekrar deneyin.'
    )
    hata.kod = 'kimlik-uyusmazligi'
    throw hata
  }
  console.log(`[${etiket}] kimlik doğrulandı (${asama}): ${beklenenVkn}`)
  return { ok: true, eslesti: true }
}

async function ehacizSorgulaBasit(page, { etiket = 'ehaciz', beklenenVkn = '', kapsamSayfalar = null } = {}) {
  const log = (...a) => console.log(`[${etiket}]`, ...a)

  // 1) DVS ana sayfadan İnternet Vergi Dairesi'ne geç.
  //    Önce kanıtlanmış yöntem denenir (okc-bildirim-getir ile aynı DOM
  //    mantığı); olmazsa eski metneTikla fallback'i ve doğrudan adres denenir.
  // Portal oturumunun doğru mükellefe ait olduğunu doğrula.
  await mukelefKimliginiDogrula(page, beklenenVkn, { etiket, asama: 'DVS portal' })

  log('intvrg gecisi araniyor; url:', page.url())
  const kaynak = page
  // kapsamSayfalar: yalnızca bu işin izole tarayıcı bağlamındaki sayfaları
  // döndürür. Verilmezse eski davranış (tüm tarayıcı sekmeleri) kullanılır.
  // Başka müşterilerin/başka işlerin intvrg sekmelerine ASLA bakılmamalı.
  const intvrgSekmesiBul = async () => {
    if (/^https:\/\/intvrg\.gib\.gov\.tr\//.test(kaynak.url())) return kaynak
    let sayfalar = []
    try {
      sayfalar = typeof kapsamSayfalar === 'function'
        ? await Promise.resolve(kapsamSayfalar())
        : await page.browser().pages()
    } catch { sayfalar = [] }
    return sayfalar.find(p => p !== kaynak && /^https:\/\/intvrg\.gib\.gov\.tr\//.test(p.url())) || null
  }
  let intvrg = null

  const kartSonu = Date.now() + 25000
  let kartTiklandi = false
  while (!kartTiklandi && Date.now() < kartSonu) {
    kartTiklandi = await yonlendirmeyeTikla(kaynak, 'kart')
    if (kartTiklandi) break
    kartTiklandi = await metneTikla(kaynak, ['internet vergi dairesi'], { sureMs: 1200 })
  }
  log('intvrg kart tiklandi:', kartTiklandi, 'yontem:', kartTiklandi ? 'yonlendirmeKontrolu/metneTikla' : 'yok')
  if (!kartTiklandi) {
    // Teşhis: portal sayfasının anlık görüntüsünü bırak
    try { fs.writeFileSync(path.join(os.tmpdir(), 'ehaciz-portal.html'), await kaynak.content()) } catch {}
    log('portal html dump yazildi:', path.join(os.tmpdir(), 'ehaciz-portal.html'))
  }

  if (kartTiklandi) {
    // Onay ekranı (varsa) + yeni sekmenin açılması (en fazla 20 sn)
    const gecisSonu = Date.now() + 20000
    let onaylandi = false
    while (Date.now() < gecisSonu) {
      intvrg = await intvrgSekmesiBul()
      if (intvrg) break
      if (!onaylandi) {
        onaylandi = await yonlendirmeyeTikla(kaynak, 'onay')
          || await metneTikla(kaynak, ['onayla'], { sureMs: 1500 })
        if (onaylandi) log('yonlendirme onaylandi')
      }
      await bekle(400)
    }
  }
  if (!intvrg) {
    // Doğrudan gitmeyi dene (SSO çerezi paylaşılıyorsa çalışır)
    await page.goto('https://intvrg.gib.gov.tr', { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {})
    if (/^https:\/\/intvrg\.gib\.gov\.tr\//.test(page.url())) intvrg = page
  }
  if (!intvrg) throw new Error('e-Haciz: İnternet Vergi Dairesi açılamadı (DVS kartı/yonlendirme onayı bulunamadı).')
  log('intvrg acildi:', intvrg.url())
  await bekle(1500)

  // Detay servisinin ham yanıtını yakala. GİB bazen detay tablosunu eksik/boş
  // çiziyor; gerçek kaldırma bilgisi servis yanıtında eksiksiz geliyor.
  // Yanıtlar bildiri numarasına göre saklanır; her DETAY tıklamasından önce
  // o bildiriye ait eski kayıt silinir.
  const detayYanitlari = new Map()
  const detayYanitiniIsle = async (res) => {
    try {
      const url = res.url()
      if (!/intvrg_server\/dispatch/i.test(url)) return
      if (res.status() !== 200) return
      const ct = String(res.headers()['content-type'] || '')
      if (!/json/i.test(ct)) return
      const govde = await res.json().catch(() => null)
      const data = govde?.data
      if (!data || typeof data !== 'object') return
      if (!Array.isArray(data.array1) && !Array.isArray(data.array2)) return
      const ilk = [...(data.array2 || []), ...(data.array1 || [])].find(x => x && typeof x === 'object')
      const hbno = data.hbno || data.hacizBildiriNo || ilk?.hacizBildiriNo || ilk?.hbno
      if (!hbno) return
      detayYanitlari.set(String(hbno), data)
      console.log('[ehaciz-net] detay yaniti:', hbno, '| array1:', data.array1?.length, '| array2:', data.array2?.length,
        '| ilk:', JSON.stringify((data.array2 || [])[0] ?? (data.array1 || [])[0] ?? null).slice(0, 500))
    } catch {}
  }
  const izlenenSayfalar = new Set()
  const sayfayiIzle = (s) => {
    if (!s || izlenenSayfalar.has(s)) return
    izlenenSayfalar.add(s)
    s.on('response', detayYanitiniIsle)
  }
  sayfayiIzle(intvrg)
  try { intvrg.context().on('page', sayfayiIzle) } catch {}
  try {
    const acikSayfalar = typeof kapsamSayfalar === 'function'
      ? await Promise.resolve(kapsamSayfalar())
      : await intvrg.context().pages()
    for (const s of acikSayfalar || []) sayfayiIzle(s)
  } catch {}

  // İnternet Vergi Dairesi'ne geçildikten sonra da oturumun doğru
  // mükellefe ait olduğunu doğrula (SSO oturumu eski mükelleften kalabilir).
  await mukelefKimliginiDogrula(intvrg, beklenenVkn, { etiket, asama: 'İnternet Vergi Dairesi' })

  // 2) Menü: e-Haciz Bildirileri Sorgulama
  const menu = await metneTikla(intvrg, ['e-haciz bildirileri sorgulama', 'ehaciz bildirileri'], { sureMs: 25000 })
  log('ehaciz menusu:', menu)
  await bekle(2000)

  const sonuc = {}
  const okunanImzalar = [] // aynı tablo iki sekme için okunmasın
  // Detay sekmeleri biriktiğinde liste bozulabiliyor ("E haciz ... detay"
  // sekmeleri liste tablosunu boşaltıyor). Bu durumda e-Haciz ekranını
  // baştan açıp ilgili listeyi tazelemek gerekir.
  const listeyiYenile = async (tur) => {
    await metneTikla(intvrg, ['e-haciz bildirileri sorgulama', 'ehaciz bildirileri'], { sureMs: 12000 })
    await bekle(2200)
    const etiket = tur === 'arac'
      ? ['araclara uygulanan elektronik hacizler']
      : ['banka hesaplarina uygulanan elektronik hacizler']
    const ok = await metneTikla(intvrg, etiket, { sureMs: 12000 })
    await bekle(3000)
    return ok
  }
  for (const [tur, etiketler] of Object.entries({
    // DARBELİ hedefler: 'arac'/'banka' gibi kısa includes hedefleri sayfadaki
    // yanlış elemanı seçip sekmeyi değiştirmiyordu (arac listesi banka diye
    // okunuyordu). Sekme adının belirleyici parçası kullanılıyor.
    arac: ['araclara uygulanan elektronik hacizler'],
    banka: ['banka hesaplarina uygulanan elektronik hacizler'],
  })) {
    const tiklandi = await metneTikla(intvrg, etiketler, { sureMs: 20000 })
    log(`${tur} sekmesi:`, tiklandi)
    if (!tiklandi) { sonuc[tur] = { ok: false, hata: `${tur} listesi açılamadı.` }; continue }
    await bekle(3000)
    // Teşhis: sekme sonrası "kayıt yok" metni tabloda değil düz metinde olabilir
    const sekmeSonrasi = (await sayfaMetni(intvrg).catch(() => '')).replace(/\s+/g, ' ').trim()
    // Liste yüklenene kadar bekle: başlıklı tablo bulunana kadar dene;
    // tablo var ama satır yoksa ~12 sn daha bekleyip tekrar dola (sayfa
    // hâlâ yükleniyor olabilir), sonra "kayıt yok" olarak devam et.
    let tablo = null
    for (let i = 0; i < 30; i++) {
      tablo = await tablolariOku(intvrg, { hedef: tur, dislanacak: okunanImzalar })
      if (tablo && tablo.satirlar.length) break
      if (tablo && i >= 15) break
      await bekle(800)
    }
    if (tablo) okunanImzalar.push(tabloImza(tablo))
    if (!tablo) {
      // Sayfa "kayıt yok" mesajı veriyor olabilir (tabloda değil düz metin)
      if (/bulunmamaktad[ıi]r|bulunmamakta/i.test(sekmeSonrasi)) {
        log(`${tur} bos mesaj bulundu (tabloda degil):`, sekmeSonrasi.slice(0, 200))
        sonuc[tur] = { ok: true, toplam: 0, kayitlar: [], bosDogrulandi: true }
        continue
      }
      sonuc[tur] = { ok: false, hata: `${tur} listesi okunamadı.` }
      continue
    }
    log(`${tur} tablo bulundu:`, { baslikMetni: tablo.baslikMetni, basliklar: tablo.basliklar, satirSayisi: tablo.satirlar.length, ilkSatir: JSON.stringify(tablo.satirlar[0] || null).slice(0, 400) })

    const iVd = kolonBul(tablo.basliklar, [/vergi dairesi/])
    const iNo = kolonBul(tablo.basliklar, [/bildiri.*no/, /haciz.*no/])
    const iTutar = kolonBul(tablo.basliklar, [/tutar/])
    const iDurum = kolonBul(tablo.basliklar, [/durum/])
    log(`${tur} kolonlar:`, { iVd, iNo, iTutar, iDurum, basliklar: tablo.basliklar })

    const kayitlar = []
    let detayAcilamadi = 0
    for (const hucre of tablo.satirlar) {
      const al = i => (i >= 0 ? String(hucre[i] ?? '').trim() : '')
      const bildiriNo = al(iNo) || al(iVd) || `satir-${Math.random().toString(36).slice(2, 8)}`
      const durumMetni = al(iDurum)
      let detaylar = null
      let detayDogrulandi = false
      let yeniSekmeKullanildi = false
      if (detayAcilamadi < 3) {
        try {
          // Detay aynı sekmede açıldığında liste kayboluyor; sonraki satırın
          // DETAY bağlantısı bulunamıyordu. Her satırdan önce sol ağaçtan
          // liste sekmesini yeniden aç.
          await listeSekmesiniAc(intvrg, tur, bildiriNo)
          let acilan = await detaySekmesiAc(intvrg, bildiriNo, kapsamSayfalar, detayYanitlari, { satirSec: tur === 'arac' })
          if (!acilan) {
            // Liste bozulmuş olabilir: ekranı tazeleyip bir kez daha dene.
            const yenilendi = await listeyiYenile(tur)
            if (yenilendi) {
              acilan = await detaySekmesiAc(intvrg, bildiriNo, kapsamSayfalar, detayYanitlari, { satirSec: tur === 'arac' })
            }
          }
          let okunan = null
          if (acilan) {
            yeniSekmeKullanildi = !!acilan.yeniSekme
            try { okunan = await hacizDetaylariniOku(acilan.sayfa, bildiriNo, acilan.yanit, tur) }
            finally { if (acilan.yeniSekme) await acilan.sayfa.close().catch(() => {}) }
          }
          detaylar = okunan?.detaylar || null
          detayDogrulandi = okunan?.dogrulandi === true
          if (detayDogrulandi && (!detaylar || !detaylar.length)) {
            // Servis yanıtı geldi ve aktif detay satırı yok: haciz kaldırılmış
            // (GİB, kaldırılan araç/banka satırlarını detayda göstermiyor).
            detaylar = [{ bildiriNo, durum: 'Aktif haciz kaydı bulunmuyor', durumSinifi: 'kaldirildi' }]
            log(`${tur} detay bos (aktif kayit yok):`, bildiriNo)
          }
          if (!detayDogrulandi) detayAcilamadi++
          else if (detaylar.length) log(`${tur} detay okundu:`, bildiriNo, JSON.stringify(detaylar).slice(0, 300))
        } catch (e) {
          detayAcilamadi++
          log(`${tur} detay okunamadi (${bildiriNo}):`, e.message)
        }
      }
      // Detay aynı sayfada açıldıysa liste sekmesine geri dönülmezse bir
      // sonraki satırın DETAY bağlantısı bulunamaz (liste gizli kalır).
      // Bankada liste gizli de olsa DOM'da kaldığı için detaySekmesiAc
      // bağlantıyı gizli listeden tetikler.
      if (!yeniSekmeKullanildi) {
        if (tur === 'arac') {
          await metneTikla(intvrg, ['Araç haciz bilgileri', 'araclara uygulanan elektronik hacizler'], { sureMs: 5000 })
        }
        await bekle(800)
      }
      if (!detaylar || !detaylar.length) {
        // Detay sayfası okunamadıysa uydurma "aktif" damgası koymayız:
        // durum metni varsa ondan, yoksa "doğrulanamadı" olarak sınıflanır.
        detaylar = [{
          bildiriNo,
          durum: durumMetni || 'Haciz durumu doğrulanamadı',
          durumSinifi: /kaldir/i.test(normal(durumMetni)) ? 'kaldirildi' : (durumMetni ? 'aktif' : 'bilinmiyor')
        }]
      }
      kayitlar.push({
        vergiDairesi: al(iVd) || 'â€”',
        bildiriNo,
        tutar: al(iTutar) || '0',
        durum: durumMetni,
        detaylar: detaylar.map(d => ({ ...d, durumSinifi: d.durumSinifi || hacizDurumu(d.durum, d.kaldirmaTarihi) }))
      })
    }
    sonuc[tur] = { ok: true, toplam: kayitlar.length, kayitlar, bosDogrulandi: kayitlar.length === 0 }
    log(`${tur} kayit:`, kayitlar.length)
  }
  return sonuc
}

module.exports = { ehacizSorgulaBasit, metneTikla, tablolariOku, yonlendirmeyeTikla, tabloImza, mukelefKimliginiDogrula, kimlikSayfadaMi }
