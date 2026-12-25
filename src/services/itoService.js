import { yardimciIsYerel } from '../utils/gibOdemeHelper'
import { getClientPortalCredentials, saveClientPortalCredentials } from './automationService'

// İTO (İstanbul Ticaret Odası) eportal işlemleri.
//
// ÖNEMLİ: eportal.ito.org.tr veri merkezi IP'lerini WAF ile engelliyor.
// Bu yüzden işler YALNIZCA ofisteki yerel yardımcı programda çalışır
// (yardimciIsYerel). Ödeme adımında banka penceresi kullanıcıya açık bırakılır;
// kart bilgisi Mubis'e girilmez, saklanmaz.

const HATA_METNI = {
  'kurulu-degil': 'İTO işlemleri için bu bilgisayarda Mubis yardımcı programı çalışmalı (İTO sunucu IP’lerini engelliyor).',
  'servis-yanit-vermedi': 'Yardımcı program yanıt vermedi; tekrar deneyin.',
  'servis-hatasi': 'Yardımcı programda işlem başlatılamadı.',
  KULLANICI_DURDURDU: 'İşlem durduruldu.',
}

function hataCevir(sonuc) {
  if (sonuc?.ok) return null
  const ham = String(sonuc?.reason || sonuc?.error || sonuc?.mesaj || '')
  return HATA_METNI[ham] || ham || 'İTO işlemi tamamlanamadı.'
}

export const ITO_BELGE_DILLERI = ['Türkçe', 'İngilizce', 'Fransızca', 'Almanca']
// İTO faaliyet belgesi formundaki "Nefes Kredisi için" listesi.
// Varsayılan Seçiniz'dir; Seçiniz iken parametre gönderilmez.
export const ITO_NEFES_SECENEKLERI = ['Seçiniz', 'Nefes Kredisi']
export const ITO_KULLANIM_AMACLARI = ITO_NEFES_SECENEKLERI
export const ITO_EPOSTA_SAGLAYICILARI = ['gmail.com', 'hotmail.com', 'outlook.com', 'yahoo.com', 'yandex.com', 'icloud.com', 'superonline.com', 'mynet.com', 'ttnet.net.tr']

// İTO işlerini içeren en düşük yerel yardımcı sürümü.
const ITO_MIN_YARDIMCI_SURUM = '2.8.420'

const surumParca = v => String(v || '').split('.').map(n => parseInt(n, 10) || 0)
function surumKucukMu(a, b) {
  const x = surumParca(a), y = surumParca(b)
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const f = x[i] || 0, g = y[i] || 0
    if (f !== g) return f < g
  }
  return false
}

// Yerel yardımcının İTO işlerini içerip içermediğini denetler.
// /ping "isler" listesi yoksa sürüm numarasına göre karar verilir.
async function itoYardimciDenetle() {
  let ping = null
  try {
    const r = await fetch('http://127.0.0.1:8765/ping', { signal: AbortSignal.timeout(3000) })
    ping = await r.json().catch(() => null)
  } catch { return { durum: 'kapali' } }
  if (ping?.app !== 'mubis-gib-yardimci') return { durum: 'kapali' }
  const isler = Array.isArray(ping.isler) ? ping.isler : null
  if (isler) {
    const eksik = ['ito-sorgu', 'ito-odeme'].filter(i => !isler.includes(i))
    if (eksik.length) return { durum: 'eski', version: ping.version || '' }
    return { durum: 'uygun', version: ping.version || '' }
  }
  if (surumKucukMu(ping.version, ITO_MIN_YARDIMCI_SURUM)) return { durum: 'eski', version: ping.version || '' }
  return { durum: 'uygun', version: ping.version || '' }
}

async function itoYardimciHazirla() {
  const d = await itoYardimciDenetle()
  if (d.durum === 'kapali') throw new Error(HATA_METNI['kurulu-degil'])
  if (d.durum === 'eski') {
    throw new Error(
      `Yardımcı program eski sürüm (${d.version || 'bilinmiyor'}). İTO işlemleri için yardımcı programı güncelleyin ` +
      `(Ayarlar > Yardımcı Program > Güncelle veya Mubis indirme sayfasından yeniden kurun).`
    )
  }
}

// ---- Mükerrer no saklama (portal_credentials JSON içinde, şifreli) --------
export async function getItoMukerrerNo(clientId) {
  if (!clientId) return ''
  try {
    const creds = await getClientPortalCredentials(clientId)
    return String(creds?.itoMukerrerNo || '')
  } catch { return '' }
}

export async function setItoMukerrerNo(clientId, deger) {
  if (!clientId) throw new Error('Müşteri kimliği yok.')
  const creds = (await getClientPortalCredentials(clientId).catch(() => ({}))) || {}
  creds.itoMukerrerNo = String(deger || '').trim()
  await saveClientPortalCredentials(clientId, creds)
  return creds.itoMukerrerNo
}

// ---- Sorgulama ------------------------------------------------------------
export async function itoSorgula({ tur = 'faaliyet', ticaretSicilNo, mukerrerNo, musteriAdi, unvan, dil, amac }, { iptalKontrol } = {}) {
  await itoYardimciHazirla()
  const sonuc = await yardimciIsYerel('ito-sorgu', {
    tur, ticaretSicilNo: String(ticaretSicilNo || '').trim(),
    mukerrerNo: String(mukerrerNo || '').trim(),
    musteriAdi: musteriAdi || '', unvan: unvan || musteriAdi || '',
    dil: dil || '', amac: amac || '',
  }, 6 * 60 * 1000, undefined, { iptalKontrol })
  const hata = hataCevir(sonuc)
  if (hata) throw new Error(hata)
  return sonuc
}

// ---- Ödeme hazırlama (banka penceresi açık bırakılır) ---------------------
export async function itoOdemeyeGec({ tur = 'faaliyet', ticaretSicilNo, mukerrerNo, musteriAdi, unvan, dil, amac, adSoyad, telefon, eposta }, { iptalKontrol } = {}) {
  await itoYardimciHazirla()
  const sonuc = await yardimciIsYerel('ito-odeme', {
    tur, ticaretSicilNo: String(ticaretSicilNo || '').trim(),
    mukerrerNo: String(mukerrerNo || '').trim(),
    musteriAdi: musteriAdi || '', unvan: unvan || musteriAdi || '',
    dil: dil || '', amac: amac || '',
    adSoyad: adSoyad || '', telefon: telefon || '', eposta: eposta || '',
  }, 12 * 60 * 1000, undefined, { iptalKontrol })
  const hata = hataCevir(sonuc)
  if (hata) throw new Error(hata)
  return sonuc
}

export async function itoIsiDurdur() {
  try {
    const r = await fetch('http://127.0.0.1:8765/is-durdur', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    const j = await r.json().catch(() => ({}))
    return { ok: j?.success !== false }
  } catch { return { ok: false } }
}
