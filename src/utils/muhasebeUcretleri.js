import { kapanisSonrasiAy, acilisOncesiAy, acilisAyi } from './beyanKapanis.js'

export const aylikDonem = (yil, ay) => `${yil}-${String(ay).padStart(2, '0')}`
export const tasdikDonemi = (yil) => `Defter Tasdik ${yil}`
export const oncekiYilDonemi = (yil) => `Onceki Donem ${yil}`
const aylar = Array.from({ length: 12 }, (_, index) => index + 1)
const aylikDonemDeseni = /^([1-9]\d{3})-(0[1-9]|1[0-2])$/
const tutar = (deger) => Math.round(Math.max(0, Number(deger) || 0) * 100)

function aylikTarife(fee) {
  if (!fee) return []
  const eskiAnahtar = aylikDonem(Number(fee.baslangic_yil), Number(fee.baslangic_ay) || 1)
  const eskiTarife = tutar(fee.aylik_ucret) && aylikDonemDeseni.test(eskiAnahtar) ? { [eskiAnahtar]: fee.aylik_ucret } : {}
  return Object.entries({ ...eskiTarife, ...fee.aylik_tarifeler })
    .filter(([donem]) => aylikDonemDeseni.test(donem)).sort(([ilk], [ikinci]) => ikinci.localeCompare(ilk))
}

export function ucretTarifeleri(fee) {
  return aylikTarife(fee).reverse().map(([donem, deger]) => ({ donem, tutar: tutar(deger) / 100 }))
}

export function aylikUcretGetir(fee, yil, ay) {
  const donem = aylikDonem(yil, ay)
  if (!aylikDonemDeseni.test(donem)) return 0
  return tutar(aylikTarife(fee).find(([baslangic]) => baslangic <= donem)?.[1]) / 100
}

export function defterTasdikUcretiGetir(fee, yil) {
  const eskiTutar = yil === Number(fee?.baslangic_yil) ? fee?.defter_tasdik_ucreti : 0
  return tutar(fee?.tasdik_tarifeleri?.[yil] ?? eskiTutar) / 100
}

export function normalizeDonem(deger) {
  const metin = String(deger || '').trim()
  if (/önceki|onceki/i.test(metin)) {
    const yil = metin.match(/\b[1-9]\d{3}\b/)?.[0]
    return yil ? oncekiYilDonemi(yil) : 'Onceki Donem'
  }
  if (/defter|tasdik/i.test(metin)) {
    const yil = metin.match(/\b[1-9]\d{3}\b/)?.[0]
    return yil ? tasdikDonemi(yil) : 'Defter Tasdik'
  }
  const ileri = metin.match(/^(\d{4})[\s/.-](\d{1,2})$/)
  const geri = metin.match(/^(\d{1,2})[\s/.-](\d{4})$/)
  return ileri ? aylikDonem(ileri[1], ileri[2]) : geri ? aylikDonem(geri[2], geri[1]) : metin
}

export function odemeDonemi(payment) {
  const donem = normalizeDonem(payment.donem)
  if (donem !== 'Defter Tasdik') return donem
  const yil = String(payment.odeme_tarihi || '').match(/^([1-9]\d{3})-/)?.[1]
  return yil ? tasdikDonemi(yil) : donem
}

export const tahsilEdildi = (payment) => payment.durum !== 'reddedildi' &&
  (['onaylandi', 'uygulandi', 'alindi'].includes(payment.durum) || !payment.durum || payment.odeme_kanali === 'manuel')

// Ücret tahakkuku açılış ayını izleyen aydan başlar:
// açılış ayının kendisi ve öncesi ücrete tabi değildir (Ekim açılışı → Kasım'dan itibaren).
function devirAyi(client) {
  const value = client?.transferDate !== undefined ? client.transferDate : client?.transfer_date
  if (typeof value !== 'string') return null
  const text = value.trim()
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/.exec(text)
  const tr = /^(\d{2})\.(\d{2})\.(\d{4})$/.exec(text)
  if (!iso && !tr) return null
  const year = Number(iso ? iso[1] : tr[3])
  const month = Number(iso ? iso[2] : tr[2])
  const day = Number(iso ? iso[3] : tr[1])
  const date = new Date(Date.UTC(year, month - 1, day))
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null
  return year * 12 + month - 1
}

export function ucretBaslangicOncesiAy(client, yil, ay) {
  if (!Number.isInteger(yil) || !Number.isInteger(ay) || ay < 1 || ay > 12) return false
  const ayIndex = yil * 12 + ay - 1
  const devir = devirAyi(client)
  if (devir !== null) return ayIndex < devir
  if (acilisOncesiAy(client, yil, ay)) return true
  const acilis = acilisAyi(client)
  return acilis !== null && ayIndex <= acilis
}

// Ücret tarifesinin en erken dönemi: tahakkuk bu aydan başlar
export function ucretTarifeBaslangici(fee) {
  const tarifeler = aylikTarife(fee)
  return tarifeler.length ? tarifeler[tarifeler.length - 1][0] : null
}

// 'YYYY-MM' dönemini karşılaştırılabilir sayıya çevirir (yı*12+ay-1)
export function donemIndex(donem) {
  const sonuc = /^([1-9]\d{3})-(0[1-9]|1[0-2])$/.exec(String(donem || ''))
  return sonuc ? Number(sonuc[1]) * 12 + Number(sonuc[2]) - 1 : null
}

export function aylikOdemeDurumu(client, ozet, payments, yil, ay, referansTarih = new Date()) {
  if (kapanisSonrasiAy(client, yil, ay)) return 'kapali'
  const ayIndex = yil * 12 + ay - 1
  const devir = devirAyi(client)
  if (devir !== null && ayIndex < devir) return 'yeni'
  const acilis = acilisAyi(client)
  // Açılış ayı ve öncesinde ücret tahakkuku yoktur (ücret açılışı izleyen aydan başlar).
  if (devir === null && acilis !== null && ayIndex <= acilis) return 'acilmadi'
  if (acilisOncesiAy(client, yil, ay)) return 'acilmadi'
  const baslangic = donemIndex(ozet?.ucretBaslangic)
  if (devir === null && baslangic !== null && ayIndex < baslangic
    && (acilis === null || yil > Math.floor(acilis / 12))) return 'yeni'
  const kalem = ozet.ayKalemleri.find(kayit => kayit.ay === ay)
  const kayitlar = payments.filter(payment => odemeDonemi(payment) === aylikDonem(yil, ay) && payment.durum !== 'reddedildi')
  const tahsilat = Math.max(tutar(kalem?.odenen), kayitlar.filter(tahsilEdildi).reduce((toplam, payment) => toplam + tutar(payment.tutar), 0))
  const bedel = tutar(kalem?.borc ?? ozet.aylikTutarlar[ay])
  if (tahsilat > 0 && !bedel) return 'tahsilat'
  if (bedel > 0 && tahsilat >= bedel) return 'odendi'
  if (tahsilat > 0) return 'kismi'
  if (kayitlar.some(payment => payment.durum === 'bekliyor')) return 'bekliyor'
  if (!kalem) return 'yok'
  return yil === referansTarih.getFullYear() && ay === referansTarih.getMonth() + 1 ? 'bekliyor' : 'geciken'
}

export function hesaplaAylikTahsilatOzeti(clients = [], fees = [], payments = [], yil, ay) {
  const donem = aylikDonem(yil, ay)
  const feeByClient = new Map(fees.map(fee => [String(fee.client_id), fee]))
  const paymentByClient = new Map()
  for (const payment of payments) {
    if (odemeDonemi(payment) !== donem || payment.durum === 'reddedildi') continue
    const key = String(payment.client_id)
    if (!paymentByClient.has(key)) paymentByClient.set(key, [])
    paymentByClient.get(key).push(payment)
  }

  let musteriSayisi = 0
  let toplam = 0
  let odenen = 0
  let bekleyen = 0
  for (const client of clients) {
    if (ucretBaslangicOncesiAy(client, yil, ay) || kapanisSonrasiAy(client, yil, ay)) continue
    const fee = feeByClient.get(String(client.id))
    if (!fee || fee.muhasebe_ucreti_var === false) continue
    const donemOdemeleri = paymentByClient.get(String(client.id)) || []
    const aylikBorc = aylikUcretGetir(fee, yil, ay)
    if (aylikBorc <= 0 && donemOdemeleri.length === 0) continue
    musteriSayisi += 1
    toplam += Math.round((Number(aylikBorc) || 0) * 100)
    for (const payment of donemOdemeleri) {
      const tutarKurus = tutar(payment.tutar)
      if (tahsilEdildi(payment)) odenen += tutarKurus
      else if (payment.durum === 'bekliyor') bekleyen += tutarKurus
    }
  }

  toplam /= 100
  odenen /= 100
  bekleyen /= 100
  return { musteriSayisi, toplam, odenen, bekleyen, kalan: Math.max(0, toplam - odenen - bekleyen) }
}

export function hesaplaBorcOzeti(fee, payments = [], referansTarih = new Date(), client = null, yil = referansTarih.getFullYear()) {
  const uygulanan = (fee ? payments : []).filter(tahsilEdildi)
  const tahsilatlar = new Map()
  for (const payment of uygulanan) {
    const donem = odemeDonemi(payment)
    tahsilatlar.set(donem, (tahsilatlar.get(donem) || 0) + tutar(payment.tutar))
  }
  const tarife = aylikTarife(fee)
  const aktifAy = (hedefYil, ay) => !ucretBaslangicOncesiAy(client, hedefYil, ay) && !kapanisSonrasiAy(client, hedefYil, ay)
  const sonAy = (hedefYil) => hedefYil < referansTarih.getFullYear() ? 12
    : hedefYil === referansTarih.getFullYear() ? referansTarih.getMonth() + 1 : 0
  const kalem = (donem, borc) => {
    const odenen = Math.min(borc, tahsilatlar.get(donem) || 0)
    return { donem, borc: borc / 100, odenen: odenen / 100, kalan: (borc - odenen) / 100 }
  }
  const yilKalemleri = (hedefYil) => {
    const aylik = aylar.filter(ay => aktifAy(hedefYil, ay)).map(ay => {
      const donem = aylikDonem(hedefYil, ay)
      const tarifeTutari = tutar(tarife.find(([baslangic]) => baslangic <= donem)?.[1])
      return { ...kalem(donem, ay <= sonAy(hedefYil) ? tarifeTutari : 0), ay, tarife: tarifeTutari / 100 }
    })
    // Tasdik ücreti yıl bazlıdır: seçilen yılın kendi kalemi (gelecek yıl için de girilip ödenebilir).
    const tasdik = kalem(tasdikDonemi(hedefYil), aylik.length > 0 && (hedefYil > referansTarih.getFullYear() || aylik.some(({ ay }) => ay <= sonAy(hedefYil))) ? tutar(defterTasdikUcretiGetir(fee, hedefYil)) : 0)
    let yillikOdeme = tahsilatlar.get(oncekiYilDonemi(hedefYil)) || 0
    for (const kayit of [...aylik, tasdik]) {
      const uygulanan = Math.min(tutar(kayit.kalan), yillikOdeme)
      kayit.odenen = (tutar(kayit.odenen) + uygulanan) / 100
      kayit.kalan = (tutar(kayit.kalan) - uygulanan) / 100
      yillikOdeme -= uygulanan
    }
    return { aylik, tasdik }
  }
  const topla = (kalemler, alan) => kalemler.reduce((toplam, kayit) => toplam + tutar(kayit[alan]), 0)
  const guncel = yilKalemleri(yil)
  const manuelYillar = fee?.onceki_borc_yillari && typeof fee.onceki_borc_yillari === 'object' ? fee.onceki_borc_yillari : {}
  const ilkYil = Math.min(yil, ...tarife.map(([donem]) => Number(donem.slice(0, 4))),
    Number(fee?.baslangic_yil) || yil, ...Object.keys(fee?.tasdik_tarifeleri || {}).filter(deger => /^[1-9]\d{3}$/.test(deger)).map(Number),
    ...Object.keys(manuelYillar).filter(deger => /^[1-9]\d{3}$/.test(deger)).map(Number))
  const gecmisKalemler = []
  const gecmisYillar = []
  for (let gecmisYil = ilkYil; gecmisYil < yil && gecmisYil <= referansTarih.getFullYear(); gecmisYil++) {
    if (gecmisYil <= 2025 && Object.hasOwn(manuelYillar, String(gecmisYil))) {
      const manuel = kalem(oncekiYilDonemi(gecmisYil), tutar(manuelYillar[gecmisYil]))
      gecmisKalemler.push(manuel)
      gecmisYillar.push({ yil: gecmisYil, ...manuel, manuel: true })
      continue
    }
    const gecmis = yilKalemleri(gecmisYil)
    const kayitlar = [...gecmis.aylik.filter(ay => ay.borc > 0), ...[gecmis.tasdik].filter(kayit => kayit.borc > 0)]
    gecmisKalemler.push(...kayitlar)
    if (kayitlar.length) gecmisYillar.push({ yil: gecmisYil, borc: topla(kayitlar, 'borc') / 100, odenen: topla(kayitlar, 'odenen') / 100, kalan: topla(kayitlar, 'kalan') / 100, tasdikKalemleri: kayitlar.filter(kayit => kayit.donem.startsWith('Defter Tasdik ')), manuel: false })
  }
  const onceki = kalem('Onceki Donem', tutar(fee?.onceki_donem_borc) + topla(gecmisKalemler, 'kalan'))
  const ayKalemleri = guncel.aylik.filter(ay => ay.borc > 0)
  // Gelecek yıllara girilmiş defter tasdik ücretleri (ör. 2027 ücreti 2026 görünümünde):
  // yıl bazlı kalem olarak listelenir ve toplam borca dahil edilir.
  const gelecekYillar = new Set(Object.keys(fee?.tasdik_tarifeleri || {})
    .map(Number).filter(deger => Number.isInteger(deger) && deger > yil))
  if (Number(fee?.baslangic_yil) > yil && tutar(fee?.defter_tasdik_ucreti) > 0) gelecekYillar.add(Number(fee.baslangic_yil))
  for (const payment of uygulanan) {
    const eslesme = /^Defter Tasdik ([1-9]\d{3})$/.exec(odemeDonemi(payment))
    if (eslesme && Number(eslesme[1]) > yil) gelecekYillar.add(Number(eslesme[1]))
  }
  const gelecekTasdik = [...gelecekYillar].sort((a, b) => a - b)
    .map(yilKalemi => yilKalemleri(yilKalemi).tasdik)
    .filter(kayit => kayit.borc > 0 || kayit.kalan > 0)
  const kalemler = [onceki, guncel.tasdik, ...gelecekTasdik, ...ayKalemleri]
  const aylikTutarlar = Object.fromEntries(guncel.aylik.map(({ ay, tarife: bedel }) => [ay, bedel]))
  const durumToplami = (durum) => (fee ? payments : []).filter(payment => payment.durum === durum)
    .reduce((toplam, payment) => toplam + tutar(payment.tutar), 0) / 100
  // Yıl bazlı tasdik dökümü: geçmiş yıllar, güncel yıl ve gelecek yıllar (ör. 2027)
  const tasdikYillari = []
  for (const kayit of gecmisYillar) {
    for (const tasdik of kayit.tasdikKalemleri || []) {
      if (tasdik.borc > 0 || tasdik.odenen > 0 || tasdik.kalan > 0) {
        tasdikYillari.push({ yil: kayit.yil, donem: tasdik.donem, borc: tasdik.borc, odenen: tasdik.odenen, kalan: tasdik.kalan })
      }
    }
  }
  if (guncel.tasdik.borc > 0 || guncel.tasdik.odenen > 0 || guncel.tasdik.kalan > 0) {
    tasdikYillari.push({ yil, ...guncel.tasdik })
  }
  for (const kayit of gelecekTasdik) {
    tasdikYillari.push({ yil: Number(String(kayit.donem).slice(-4)), ...kayit })
  }
  tasdikYillari.sort((a, b) => a.yil - b.yil)
  // Dönem Borcu yalnız seçili yılın aylık ücret kalanıdır; defter tasdik
  // (güncel + gelecek yıl) Toplam Borç'a dahildir, Dönem Borcu'na dahil değildir.
  const donemBorc = topla(guncel.aylik, 'kalan') / 100
  const toplamBorc = topla(kalemler, 'borc') / 100
  const kalanBorc = topla(kalemler, 'kalan') / 100
  return {
    yil, aylikTutarlar, ayKalemleri, gecmisKalemler, gecmisYillar, ucretBaslangic: ucretTarifeBaslangici(fee),
    oncekiDonem: onceki.borc, oncekiDonemToplam: onceki.borc, oncekiKalan: onceki.kalan,
    defterTasdik: guncel.tasdik.borc, defterKalan: guncel.tasdik.kalan + topla(gelecekTasdik, 'kalan') / 100,
    tasdikYillari,
    aylikUcret: guncel.aylik.filter(kayit => kayit.ay <= (sonAy(yil) || 12)).at(-1)?.tarife || 0,
    sonrakiYilAylikUcret: aylikTarife(fee).some(([donem]) => donem.startsWith(`${yil + 1}-`)) ? aylikUcretGetir(fee, yil + 1, 12) : 0,
    gecenAy: ayKalemleri.length, aylikToplam: topla(ayKalemleri, 'borc') / 100, aylikKalan: topla(ayKalemleri, 'kalan') / 100,
    donemBorc,
    toplamBorc, toplamOdeme: topla(kalemler, 'odenen') / 100, kalanBorc,
    alindiOdeme: durumToplami('alindi'), bekleyenOdeme: durumToplami('bekliyor'), reddedilenOdeme: durumToplami('reddedildi'),
    sonOdeme: uygulanan[0]?.odeme_tarihi || null,
    odenenAylar: ayKalemleri.filter(ay => ay.kalan === 0).map(ay => ay.ay),
    odenmeyenAylar: ayKalemleri.filter(ay => ay.kalan > 0).map(ay => ay.ay)
  }
}
