import JSZip from 'jszip'
import { getAppSetting, setAppSetting, kayitKlasorleriGetir } from './settingsService'
import * as clientService from './clientService'
import { gibDosyalariListele, gibDosyaGetir } from '../utils/gibOdemeHelper'

// ---------------------------------------------------------------------------
// VPS'te (sunucu yardımcıda) yapılan fatura sorgusunun belgelerini yerel
// G: arşivine aktarır. Bilgisayar kapalıyken VPS'te inen faturalar, MUBİS ERP
// açılıp yerel yardımcı çalıştığında otomatik olarak EDEFTER klasörlerine
// yazılır (C: kullanılmaz).
//
// Akış: VPS /dosyalar listesi -> belge indir (VPS proxy) -> yerel yardımcı
//       POST /arsiv-al -> <kok>/<musteri>/<yil>/<AY>/<GELEN|GIDEN>
//
// Müşteri ve dönem, belgenin İÇİNDEKİ XML'den (alıcı/satıcı VKN + IssueDate)
// bulunur. Dosya adındaki VKN yalnızca yedek ipucudur; satış faturalarında
// oradaki VKN karşı tarafındır.
// ---------------------------------------------------------------------------
const ISLENEN_ANAHTAR = 'vps_arsiv_islenen'
const ISLENEN_UST_SINIR = 4000
const YEREL_TABAN = 'http://127.0.0.1:8765'
const BELGE_DESENI = /\.(pdf|xml|xlsx?|html?|zip)$/i
const ZIP_DESENI = /\.zip$/i
const IC_BELGE_DESENI = /\.(pdf|xml|html?|xlsx?)$/i

let calisiyor = false
let sonSonuc = null

export function vpsArsivSonDurum() {
  return sonSonuc
}

// Yerel yardımcı ayakta mı? (arsiv-al ucu için gerekli)
export async function yerelYardimciHazir() {
  try {
    const r = await fetch(YEREL_TABAN + '/ping', { signal: AbortSignal.timeout(2500) })
    if (!r.ok) return false
    const j = await r.json()
    return j?.app === 'mubis-gib-yardimci'
  } catch {
    return false
  }
}

function kimlikNo(client) {
  const v = String(client?.vkn || client?.tc || '').replace(/\D/g, '')
  return v.length >= 10 ? v : ''
}

// ---- XML çözümleme (tarayıcı DOMParser) ------------------------------------
function yerelAd(el) {
  return String(el?.localName || el?.tagName || '').split(':').pop()
}

function partiVkn(party) {
  if (!party) return ''
  const adaylar = party.getElementsByTagName('*')
  let ilkSayi = ''
  for (let i = 0; i < adaylar.length; i++) {
    const el = adaylar[i]
    const ad = yerelAd(el)
    if (ad !== 'ID' && ad !== 'CompanyID') continue
    const deger = String(el.textContent || '').trim()
    if (!/^\d{10,11}$/.test(deger)) continue
    const sema = el.getAttribute('schemeID') || ''
    if (!sema || /vkn|tckn/i.test(sema)) return deger
    if (!ilkSayi) ilkSayi = deger
  }
  return ilkSayi
}

function ilkEleman(kok, ad) {
  const liste = kok.getElementsByTagName('*')
  for (let i = 0; i < liste.length; i++) {
    if (yerelAd(liste[i]) === ad) return liste[i]
  }
  return null
}

function xmlCoz(metin) {
  try {
    const doc = new DOMParser().parseFromString(metin, 'application/xml')
    if (doc.getElementsByTagName('parsererror').length) return null
    const satici = partiVkn(ilkEleman(doc, 'AccountingSupplierParty'))
    const alici = partiVkn(ilkEleman(doc, 'AccountingCustomerParty'))
    const tarihMetni = String(ilkEleman(doc, 'IssueDate')?.textContent || '').trim()
    const m = tarihMetni.match(/^(\d{4})-(\d{2})-(\d{2})/)
    const tarih = m && Number(m[2]) >= 1 && Number(m[2]) <= 12
      ? { yil: Number(m[1]), ay: Number(m[2]) }
      : null
    return { satici, alici, tarih }
  } catch {
    return null
  }
}

// Zip (ve içindeki zip) belgelerini düz listeye açar.
async function zipBelgeleri(blob, onek = '') {
  const zip = await JSZip.loadAsync(blob)
  const sonuc = []
  for (const ad of Object.keys(zip.files)) {
    const giris = zip.files[ad]
    if (giris.dir) continue
    const kisaAd = String(ad).split('/').pop()
    if (kisaAd.startsWith('.')) continue
    if (ZIP_DESENI.test(kisaAd)) {
      try {
        sonuc.push(...await zipBelgeleri(await giris.async('blob'), kisaAd))
      } catch { /* bozuk iç zip atlanır */ }
      continue
    }
    if (!IC_BELGE_DESENI.test(kisaAd)) continue
    sonuc.push({ ad: kisaAd, onek: onek || belgeOnek(kisaAd), veri: await giris.async('blob') })
  }
  return sonuc
}

// Aynı faturanın XML/PDF/HTML dosyalarını tek grupta toplamak için ortak önek.
// GİB dosya adları "<uuid>#<VKN>.pdf" biçimindedir; yardımcı bazı akışlarda
// adı "<müşteri> <tür> <yön> <tarih> <uuid>.pdf" olarak değiştirebilir. Her iki
// durumda da uuid varsa onu kullanırız; yoksa uzantıyı atarız.
function belgeOnek(ad) {
  const uuid = String(ad).match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i)
  if (uuid) return uuid[0].toLowerCase()
  return String(ad).replace(/\.[^.]+$/, '')
}

// Tek belgeyi yerel yardımcının arşiv ucuna yazar.
async function arsiveYaz(veri, ad, client, tarih, yon, kok) {
  const q = new URLSearchParams({
    ad: String(ad),
    shortName: String(client.shortName || client.name || client.company || ''),
    fullName: String(client.name || client.company || ''),
    yil: String(tarih.yil),
    ay: String(tarih.ay),
    yon: yon === 'satis' ? 'satis' : 'alis',
  })
  if (kok) q.set('edefterKok', kok)
  const r = await fetch(YEREL_TABAN + '/arsiv-al?' + q.toString(), {
    method: 'POST',
    // text/plain => CORS "basit istek"; govde ikili olarak okunur
    headers: { 'Content-Type': 'text/plain' },
    body: veri,
    signal: AbortSignal.timeout(120000),
  })
  const j = await r.json().catch(() => ({}))
  if (!r.ok || !j?.ok) {
    if (r.status === 404) throw new Error('Yerel yardımcı eski sürüm; arşiv ucu yok (güncelleme gerekli).')
    throw new Error(j?.error || `Arşive yazılamadı (HTTP ${r.status})`)
  }
  return j
}

async function islenenOku() {
  try {
    const ham = await getAppSetting(ISLENEN_ANAHTAR)
    const veri = typeof ham === 'string' ? JSON.parse(ham) : ham
    return veri && typeof veri === 'object' ? veri : {}
  } catch {
    return {}
  }
}

async function islenenYaz(harita) {
  const anahtarlar = Object.keys(harita)
  if (anahtarlar.length > ISLENEN_UST_SINIR) {
    const sirali = anahtarlar.sort((a, b) => Number(harita[b]?.zaman || 0) - Number(harita[a]?.zaman || 0))
    const temiz = {}
    for (const k of sirali.slice(0, ISLENEN_UST_SINIR)) temiz[k] = harita[k]
    harita = temiz
  }
  try { await setAppSetting(ISLENEN_ANAHTAR, JSON.stringify(harita)) } catch { /* ayar yazılamazsa devam */ }
}

// VPS'teki belgeleri tarayıp eksik olanları yerel arşive yazar.
export async function vpsArsivEsitle({ onDurum } = {}) {
  if (calisiyor) return { ok: true, atlandi: true, mesaj: 'Eşitleme zaten çalışıyor.' }
  calisiyor = true
  const durum = (m) => { try { onDurum?.(m) } catch { /* yoksay */ } }
  const sonuc = { ok: true, bakilan: 0, yazilan: 0, atlanan: 0, hata: 0, ayrinti: [] }
  try {
    if (!(await yerelYardimciHazir())) {
      sonuc.ok = false
      sonuc.mesaj = 'Yerel yardımcı çalışmıyor; VPS belgeleri arşive aktarılamadı.'
      sonSonuc = sonuc
      return sonuc
    }
    durum('VPS dosya listesi alınıyor')
    let vpsDosyalar = []
    try {
      vpsDosyalar = await gibDosyalariListele('sunucu')
    } catch (e) {
      sonuc.ok = false
      sonuc.mesaj = 'VPS dosya listesi alınamadı: ' + (e?.message || e)
      sonSonuc = sonuc
      return sonuc
    }
    if (!Array.isArray(vpsDosyalar) || !vpsDosyalar.length) {
      sonuc.mesaj = "VPS'te bekleyen belge yok."
      sonSonuc = sonuc
      return sonuc
    }

    const dbClients = await clientService.getClients()
    const clients = clientService.dbToFrontendList(dbClients) || []
    const vknMap = new Map()
    for (const c of clients) {
      const no = kimlikNo(c)
      if (no) vknMap.set(no, c)
    }

    let kokler = {}
    try { kokler = await kayitKlasorleriGetir() || {} } catch { kokler = {} }
    const kok = (yon) => (yon === 'satis' ? kokler.faturaGidenKlasoru : kokler.faturaGelenKlasoru) || ''

    const islenen = await islenenOku()
    const adaylar = vpsDosyalar
      .filter(d => d?.ad && BELGE_DESENI.test(d.ad))
      .filter(d => !islenen[`${d.ad}|${d.boyut || 0}`])

    sonuc.bakilan = adaylar.length
    if (!adaylar.length) {
      sonuc.mesaj = 'Yeni belge yok (hepsi arşivde).'
      sonSonuc = sonuc
      return sonuc
    }
    durum(`${adaylar.length} yeni belge inceleniyor`)

    // Aynı çalıştırmada aynı faturayı iki kez yazma
    const buTurYazilan = new Set()

    for (const d of adaylar) {
      const dAd = String(d.ad)
      const isaret = `${dAd}|${d.boyut || 0}`
      try {
        const blob = await gibDosyaGetir(dAd, 'sunucu', d)
        let belgeler
        if (ZIP_DESENI.test(dAd)) {
          belgeler = await zipBelgeleri(blob, '')
        } else {
          belgeler = [{ ad: dAd, onek: belgeOnek(dAd), veri: blob }]
        }
        if (!belgeler.length) { sonuc.atlanan += 1; islenen[isaret] = { zaman: Date.now(), kopya: 0 }; continue }

        // Fatura (uuid) bazında grupla
        const gruplar = new Map()
        for (const b of belgeler) {
          if (!gruplar.has(b.onek)) gruplar.set(b.onek, [])
          gruplar.get(b.onek).push(b)
        }

        let yazilan = 0
        for (const [uuid, grup] of gruplar.entries()) {
          const xmller = grup.filter(b => /\.xml$/i.test(b.ad))
          let bilgi = null
          for (const x of xmller) {
            try {
              const metin = await x.veri.text()
              bilgi = xmlCoz(metin)
              if (bilgi?.tarih && (bilgi.alici || bilgi.satici)) break
            } catch { /* sonraki xml */ }
          }
          // XML yoksa tarih/dönem bilinmiyor; dosya adındaki VKN ile tarih
          // bulunamayacağı için belge atlanır (silinmez, sonraki turda denenir).
          if (!bilgi || !bilgi.tarih) {
            sonuc.atlanan += 1
            continue
          }
          // Alıcı da satıcı da bizim müşterimiz olabilir (ofis iki tarafın da
          // muhasebesini tutuyorsa). Bu durumda belge HER İKİ tarafın arşivine
          // de girer: alıcıda GELEN (alış), satıcıda GİDEN (satış). Böylece
          // dosya adındaki VKN ipucuna bağlı kalınmaz ve satış faturası yanlış
          // müşteriye yazılmaz.
          const hedefler = []
          const aliciClient = vknMap.get(bilgi.alici)
          const saticiClient = vknMap.get(bilgi.satici)
          if (aliciClient) hedefler.push({ client: aliciClient, yon: 'alis' })
          if (saticiClient && String(saticiClient.id) !== String(aliciClient?.id)) hedefler.push({ client: saticiClient, yon: 'satis' })
          if (!hedefler.length) { sonuc.atlanan += 1; continue }

          for (const hedef of hedefler) {
            const anahtar = `${uuid}|${hedef.yon}|${bilgi.tarih.yil}|${bilgi.tarih.ay}|${hedef.client.id}`
            if (buTurYazilan.has(anahtar)) continue
            buTurYazilan.add(anahtar)

            let grupKopya = 0
            let grupHata = ''
            for (const b of grup) {
              try {
                const r = await arsiveYaz(b.veri, b.ad, hedef.client, bilgi.tarih, hedef.yon, kok(hedef.yon))
                grupKopya += Number(r.kopya) || 0
              } catch (e) {
                grupHata = e?.message || 'hata'
              }
            }
            yazilan += grupKopya
            if (grupKopya) {
              sonuc.ayrinti.push(`${hedef.client.shortName || hedef.client.name || kimlikNo(hedef.client)}: ${grupKopya} belge (${bilgi.tarih.yil}-${bilgi.tarih.ay}, ${hedef.yon === 'satis' ? 'GİDEN' : 'GELEN'})`)
            } else if (grupHata) {
              throw new Error(grupHata)
            }
          }
        }

        sonuc.yazilan += yazilan
        islenen[isaret] = { zaman: Date.now(), kopya: yazilan }
      } catch (e) {
        sonuc.hata += 1
        if (sonuc.ayrinti.length < 12) sonuc.ayrinti.push(`${dAd}: ${e?.message || 'hata'}`)
      }
    }

    await islenenYaz(islenen)
    sonuc.mesaj = sonuc.yazilan
      ? `${sonuc.yazilan} belge arşive yazıldı.`
      : (sonuc.bakilan ? 'Yeni belge yok (hepsi arşivde).' : "VPS'te bekleyen belge yok.")
    sonSonuc = sonuc
    return sonuc
  } finally {
    calisiyor = false
  }
}
