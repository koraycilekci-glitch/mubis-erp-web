// Ödeme bilgilendirme metinleri — saf fonksiyonlar (yan etkisiz, test edilebilir).
import { aliciBilgileri } from './mukellefKimlik'

export const ODEME_IMZA = 'SMMM Aziz Koray Çilekci'

const AY_ADLARI = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık']

export const fmtTL = (n) => Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function bugunEtiketi(tarih = new Date()) {
  const iki = (n) => String(n).padStart(2, '0')
  return `${iki(tarih.getDate())}.${iki(tarih.getMonth() + 1)}.${tarih.getFullYear()}`
}

// Ödeme tek aya girilse bile tutar birden fazla ayı karşılıyorsa (ör. Ekim
// ayına 3 aylık toplu ödeme) mesajda kapsanan aylar sırayla listelenir.
export function kapsananAylar({ baslangicAy, tutar, aylikTutarlar = {} }) {
  const ay = Number(baslangicAy)
  if (!Number.isInteger(ay) || ay < 1 || ay > 12) return []
  let kalan = Number(tutar) || 0
  const aylar = []
  for (let m = ay; m <= 12; m++) {
    const bedel = Number(aylikTutarlar[m]) || 0
    aylar.push(m)
    if (bedel <= 0) continue
    kalan -= bedel
    if (kalan <= 0) break
  }
  return aylar
}

export const aylarEtiketi = (aylar = []) => aylar.map((ay) => AY_ADLARI[ay - 1]).join(', ')

function borcDokumu(ozet = {}) {
  const satirlar = [`Güncel borcunuz: ${fmtTL(ozet.kalanBorc)} TL'dir.`]
  const donem = Number(ozet.aylikKalan) || 0
  const defter = Number(ozet.defterKalan) || 0
  const onceki = Number(ozet.oncekiKalan) || 0
  if (defter > 0) satirlar.push(`• Defter (dijital dönüşüm katkı payı): ${fmtTL(defter)} TL`)
  if (onceki > 0) satirlar.push(`• Önceki dönem borcu: ${fmtTL(onceki)} TL`)
  if (donem > 0) satirlar.push(`• Dönem borcu: ${fmtTL(donem)} TL`)
  if (donem <= 0 && defter <= 0 && onceki <= 0) satirlar.push('• Borcunuz bulunmamaktadır.')
  return satirlar
}

/**
 * Ödeme bilgilendirme mesajı.
 * tur: 'aylik' | 'onceki' | 'defter'
 */
export function odemeBilgiMesaji({ ad, tur = 'aylik', yil, aylar = [], oncekiYil, tutar, ozet = {}, tarih = new Date() }) {
  const isim = String(ad || 'Değerli Müşterimiz').trim()
  const satirlar = [`Sayın ${isim},`, '']

  if (tur === 'defter') {
    satirlar.push(`${yil} yılı dijital dönüşüm katkı payı olarak ${fmtTL(tutar)} TL kayıtlara işlenmiştir.`)
  } else if (tur === 'onceki') {
    const donem = oncekiYil ? `${oncekiYil} yılı` : 'önceki dönem'
    satirlar.push(`${donem} muhasebe hizmet bedeli ödemeniz (toplam ${fmtTL(tutar)} TL) kayıtlara işlenmiştir.`)
  } else {
    satirlar.push(aylar.length
      ? `${yil} / ${aylarEtiketi(aylar)} ${aylar.length === 1 ? 'ayına' : 'aylarına'} ait toplam ${fmtTL(tutar)} TL muhasebe hizmet bedeli ödemeniz kayıtlara işlenmiştir.`
      : `${yil} yılı toplam ${fmtTL(tutar)} TL muhasebe hizmet bedeli ödemeniz kayıtlara işlenmiştir.`)
  }

  satirlar.push('')
  satirlar.push(...borcDokumu(ozet))
  satirlar.push('')
  satirlar.push(bugunEtiketi(tarih))
  satirlar.push('')
  satirlar.push(tur === 'defter' ? 'Teşekkür ederiz.' : 'Ödeme için teşekkür ederiz.')
  satirlar.push(ODEME_IMZA)
  return satirlar.join('\n')
}

/** Fatura taslağı açıklaması (Açıklamalar alanı). */
export function faturaAciklamasi({ tur, yil, aylar = [], oncekiYil }) {
  if (tur === 'aylik' && aylar.length) {
    return `${aylarEtiketi(aylar).toLocaleUpperCase('tr-TR')} ${yil} AYLARINA AİT MUHASEBE ÜCRETİ`
  }
  if (tur === 'onceki' && oncekiYil) return `${oncekiYil} YILI MUHASEBE ÜCRETİ`
  return 'MUHASEBE ÜCRETİ'
}

/**
 * Defter Tasdik (Dijital Dönüşüm Katkı Payı) MAKBUZ bilgilendirme metni.
 * kanal: 'dosya'    → PDF mesaja EKLENDİ ("bu mesaja eklenmiştir")
 *        'email'    → PDF e-posta eki ("ekte yer almaktadır")
 *        'whatsapp' → PDF gönderilemiyor ("e-posta ile iletilecektir")
 * makbuzNo verilirse metne eklenir.
 */
export function defterMakbuzMesaji({ ad, yil, tutar, tarih = new Date(), kanal = 'email', makbuzNo = '' }) {
  const isim = String(ad || 'Değerli Müşterimiz').trim()
  const satirlar = [`Sayın ${isim},`, '']
  satirlar.push(`${yil} yılına ait ${fmtTL(tutar)} TL Dijital Dönüşüm Katkı Payı tarafımızca tahsil edilmiştir.`)
  if (kanal === 'dosya') {
    satirlar.push('Makbuzunuz bu mesaja eklenmiştir.')
  } else if (kanal === 'email') {
    satirlar.push('Makbuzunuz ekte yer almaktadır.')
  } else {
    satirlar.push('Makbuzunuz e-posta ile iletilecektir.')
  }
  if (makbuzNo) {
    satirlar.push('')
    satirlar.push(`Makbuz No: ${makbuzNo}`)
  }
  satirlar.push('')
  satirlar.push(bugunEtiketi(tarih))
  satirlar.push('')
  satirlar.push(ODEME_IMZA)
  return satirlar.join('\n')
}

/** Makbuz e-postasının konu satırı. */
export function defterMakbuzKonusu(yil) {
  return `Dijital Dönüşüm Katkı Payı Makbuzu - ${yil || ''}`.trim()
}

/**
 * Aynı müşterinin aynı gün yaptığı birden fazla ödemeyi TEK e-SMM
 * açıklamasında birleştirir: tutarlar toplanır, kapsanan aylar ve dönemler
 * tek tek yazılır. Ör. "2026 Ocak 5.000,00 TL, Şubat 6.000,00 TL; TOPLAM
 * 11.000,00 TL MUHASEBE ÜCRETİ".
 */
export function esmmOdemeOzeti({ odemeler = [], aylikTutarlar = {} } = {}) {
  let toplam = 0
  const ayliklar = new Map() // 'YYYY-MM' -> tutar
  const defterler = new Map() // yıl -> tutar
  const oncekiler = new Map() // yıl -> tutar
  const digerleri = []
  const ekle = (map, anahtar, tutar) =>
    map.set(anahtar, Math.round(((map.get(anahtar) || 0) + tutar) * 100) / 100)

  for (const odeme of odemeler) {
    const tutar = Math.round((Number(odeme?.tutar) || 0) * 100) / 100
    if (tutar <= 0) continue
    toplam += tutar
    const donem = String(odeme?.donem || '').trim()

    const aylikEs = /^([1-9]\d{3})-(0[1-9]|1[0-2])$/.exec(donem)
    if (aylikEs) {
      const yil = Number(aylikEs[1])
      const baslangicAy = Number(aylikEs[2])
      const kapsanan = kapsananAylar({ baslangicAy, tutar, aylikTutarlar })
      const ilkBedel = Number(aylikTutarlar?.[baslangicAy]) || 0
      if (!ilkBedel || kapsanan.length <= 1) {
        ekle(ayliklar, `${yil}-${String(baslangicAy).padStart(2, '0')}`, tutar)
        continue
      }
      // Tek ödeme birden fazla ayı kapatıyorsa tutarı aylara dağıt.
      let kalan = tutar
      kapsanan.forEach((ay, sira) => {
        const bedel = Number(aylikTutarlar?.[ay]) || 0
        const pay = sira === kapsanan.length - 1 ? kalan : Math.min(bedel, kalan)
        if (pay > 0) ekle(ayliklar, `${yil}-${String(ay).padStart(2, '0')}`, pay)
        kalan = Math.round((kalan - pay) * 100) / 100
      })
      continue
    }

    const defterEs = /^Defter Tasdik(?:\s+([1-9]\d{3}))?$/i.exec(donem)
    if (defterEs) {
      const yil = Number(defterEs[1]) || String(odeme?.odeme_tarihi || '').slice(0, 4) || 'BELİRSİZ'
      ekle(defterler, yil, tutar)
      continue
    }

    const oncekiEs = /^(?:Onceki|Önceki) (?:Donem|Dönem)(?:\s+([1-9]\d{3}))?$/i.exec(donem)
    if (oncekiEs) {
      // Yıl yazılmamış genel "Önceki Dönem" kayıtlarında uydurma yıl yazma.
      ekle(oncekiler, Number(oncekiEs[1]) || 'genel', tutar)
      continue
    }

    digerleri.push({ donem: donem || 'Dönem belirtilmemiş', tutar })
  }

  const parcalar = []
  const aylar = []
  const yilGruplari = new Map()
  for (const [anahtar, tutar] of ayliklar) {
    const [yil, ay] = anahtar.split('-').map(Number)
    if (!yilGruplari.has(yil)) yilGruplari.set(yil, [])
    yilGruplari.get(yil).push({ ay, tutar })
    aylar.push({ yil, ay, tutar })
  }
  for (const yil of [...yilGruplari.keys()].sort((a, b) => a - b)) {
    const satirlar = yilGruplari.get(yil).sort((a, b) => a.ay - b.ay)
    parcalar.push(`${yil} ${satirlar.map((s) => `${AY_ADLARI[s.ay - 1]} ${fmtTL(s.tutar)} TL`).join(', ')}`)
  }
  for (const [yil, tutar] of defterler) parcalar.push(`${yil} DEFTER TASDİK ${fmtTL(tutar)} TL`)
  for (const [yil, tutar] of oncekiler) parcalar.push(`${yil === 'genel' ? '' : `${yil} `}ÖNCEKİ DÖNEM ${fmtTL(tutar)} TL`)
  for (const d of digerleri) parcalar.push(`${d.donem} ${fmtTL(d.tutar)} TL`)

  const toplamYuvarlak = Math.round(toplam * 100) / 100
  const aciklama = parcalar.length
    ? `${parcalar.join('; ')}; TOPLAM ${fmtTL(toplamYuvarlak)} TL MUHASEBE ÜCRETİ`
    : `TOPLAM ${fmtTL(toplamYuvarlak)} TL MUHASEBE ÜCRETİ`
  aylar.sort((a, b) => a.yil - b.yil || a.ay - b.ay)
  return { toplam: toplamYuvarlak, aciklama, aylar }
}

const sayi = (v) => {
  if (v === '' || v == null) return 0
  const n = Number(String(v).replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

export function esmmKalemHesap(k = {}) {
  const brut = sayi(k.miktar || 1) * sayi(k.birimFiyat)
  const gvStopaj = (brut * sayi(k.gvStopajOran)) / 100
  const netUcret = brut - gvStopaj
  const kdv = (brut * sayi(k.kdvOran)) / 100
  const tevkifat = (kdv * sayi(k.kdvTevkifatOran)) / 100
  const tahsilEdilenKdv = kdv - tevkifat
  return { brut, gvStopaj, netUcret, kdv, tevkifat, tahsilEdilenKdv, netTahsilat: netUcret + tahsilEdilenKdv }
}

/**
 * e-SMM taslağı (e-Fatura kesim ekranındaki taslak biçimi).
 * Kalem: Muhasebe Hizmet Bedeli · G.V. stopajı %20 · KDV %20
 * satici: faturayı kesen serbest meslek erbabı (SMM) bilgileri.
 */
export function esmmTaslakPayload({ client, clientId, tutar, aciklama, tarih = new Date(), satici = null }) {
  const brut = Number(tutar) || 0
  if (brut <= 0) throw new Error('Fatura taslağı için geçerli bir tutar yok.')
  const kalem = {
    ad: 'MUHASEBE HİZMET BEDELİ',
    miktar: '1',
    birim: 'Adet',
    birimFiyat: String(brut),
    iskontoOran: '',
    iskontoTutar: '',
    kdvOran: '20',
    gvStopajOran: '20',
    kdvTevkifatOran: '',
    vergiler: []
  }
  const kalemler = [{ ...kalem, ...esmmKalemHesap(kalem) }]
  const toplamlar = { brut: 0, gvStopaj: 0, netUcret: 0, kdv: 0, tevkifat: 0, tahsilEdilenKdv: 0, netTahsilat: 0 }
  for (const k of kalemler) {
    toplamlar.brut += k.brut
    toplamlar.gvStopaj += k.gvStopaj
    toplamlar.netUcret += k.netUcret
    toplamlar.kdv += k.kdv
    toplamlar.tevkifat += k.tevkifat
    toplamlar.tahsilEdilenKdv += k.tahsilEdilenKdv
    toplamlar.netTahsilat += k.netTahsilat
  }
  const iki = (n) => String(n).padStart(2, '0')
  const fatura = {
    tarih: `${tarih.getFullYear()}-${iki(tarih.getMonth() + 1)}-${iki(tarih.getDate())}`,
    saat: `${iki(tarih.getHours())}:${iki(tarih.getMinutes())}`,
    paraBirimi: 'TL',
    dovizKuru: '',
    faturaTipi: 'SATIŞ',
    ...aliciBilgileri(client),
    irsaliyeNo: '',
    irsaliyeTarih: '',
    kalemler,
    vergiler: [],
    iadeFaturalari: [],
    not: aciklama || '',
    // Faturayı kesen serbest meslek erbabı (SMM). GİB formunda oturumdan gelir;
    // MUBiS taslağında ve önizlemede görünmesi için saklanır.
    ...(satici ? { satici } : {})
  }
  const sahipId = satici?.clientId || satici?.id || clientId || client?.id
  const aliciId = clientId || client?.id || null
  if (!sahipId) throw new Error('Fatura taslağı için müşteri bilgisi yok.')
  return {
    key: `efatura_kesim_draft_${sahipId}_${Date.now()}`,
    payload: { tur: 'esmm', durum: 'hazir', olusturma: new Date().toISOString(), client_id: sahipId, alici_client_id: aliciId, fatura, toplamlar },
    toplamlar
  }
}
