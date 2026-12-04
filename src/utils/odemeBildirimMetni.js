// Ödeme bilgilendirme metinleri — saf fonksiyonlar (yan etkisiz, test edilebilir).
import { adSoyadAyir, ilceTahmini, sahisMi, vergiKimligi } from './mukellefKimlik'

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

// Müşteri kaydından alıcı bilgileri.
// Şahıs işletmeleri TCKN ile, şirketler VKN ile alıcı olur; ilçe adresten
// otomatik çıkarılır (boş kalırsa e-SMM formu eksik kalıyordu).
export function aliciBilgileri(client = {}) {
  const sahis = sahisMi(client)
  const kimlik = vergiKimligi(client)
  const unvan = String(client.company || client.name || '').trim()
  const { ad, soyad } = sahis ? adSoyadAyir(unvan) : { ad: '', soyad: '' }
  const il = String(client.city || client.il || '').trim()
  return {
    aliciVknTckn: kimlik,
    aliciUnvan: sahis ? '' : unvan,
    aliciAd: sahis ? ad : '',
    aliciSoyad: sahis ? soyad : '',
    aliciVergiDairesi: String(client.tax_office || client.vergi_dairesi || '').trim(),
    aliciUlke: 'TÜRKİYE',
    aliciIl: il,
    aliciIlce: ilceTahmini(il, client.address, client.district || client.ilce || ''),
    aliciAdres: String(client.address || '').trim()
  }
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
  const sahipId = clientId || client?.id
  if (!sahipId) throw new Error('Fatura taslağı için müşteri bilgisi yok.')
  return {
    key: `efatura_kesim_draft_${sahipId}_${Date.now()}`,
    payload: { tur: 'esmm', durum: 'hazir', olusturma: new Date().toISOString(), client_id: sahipId, fatura, toplamlar },
    toplamlar
  }
}
