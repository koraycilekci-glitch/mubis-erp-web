import { supabase } from '../lib/supabase'

const bekle = sure => new Promise(resolve => setTimeout(resolve, sure))

// Mubis ekranı → /api/yardimci proxy → VPS iş kuyruğu.
// edefterSorguService ile aynı desen: iş başlat, is-sonuc ile bekle.
async function yardimciIstek(yol, secenekler = {}) {
  const { data: { session }, error: oturumHatasi } = await supabase.auth.getSession()
  if (oturumHatasi || !session?.access_token) throw new Error('Oturum doğrulanamadı. Yeniden giriş yapın.')
  const cevap = await fetch(`/api/yardimci${yol}`, {
    ...secenekler,
    headers: {
      Authorization: `Bearer ${session.access_token}`,
      ...(secenekler.body ? { 'Content-Type': 'application/json' } : {}),
      ...(secenekler.headers || {}),
    },
  })
  const metin = await cevap.text()
  let veri = {}
  try { veri = metin ? JSON.parse(metin) : {} } catch { veri = { error: metin || `HTTP ${cevap.status}` } }
  if (!cevap.ok || veri.success === false) throw new Error(veri.error || `VPS isteği başarısız (HTTP ${cevap.status}).`)
  return veri
}

async function isBekle(isId, { ilerleme, iptalKontrol = () => false, sureMs = 12 * 60 * 1000 } = {}) {
  const baslangic = Date.now()
  let ardisikHata = 0
  while (Date.now() - baslangic < sureMs) {
    if (iptalKontrol()) throw new Error('İşlem durduruldu.')
    try {
      const sonuc = await yardimciIstek(`/is-sonuc?id=${encodeURIComponent(isId)}`)
      ardisikHata = 0
      if (sonuc.durum === 'bitti') return sonuc
      if (sonuc.durum === 'hata') throw new Error(sonuc.error || 'VPS işlemi tamamlanamadı.')
      ilerleme?.(sonuc)
    } catch (error) {
      if (iptalKontrol()) throw new Error('İşlem durduruldu.')
      ardisikHata += 1
      if (ardisikHata >= 3) throw error
      ilerleme?.({ adim: 'baglanti-bekleniyor' })
    }
    await bekle(4000)
  }
  throw new Error('İşlem zaman aşımına uğradı. Lütfen yeniden deneyin.')
}

// ---- SGK e-Borcu Yoktur: PDF üret ve indir ----
export async function sgkBorcuYokIndir({ clientId, isyeriKodu, islem, dokumTipi }, { ilerleme, iptalKontrol } = {}) {
  const basla = await yardimciIstek('/is', {
    method: 'POST',
    body: JSON.stringify({
      is: 'sgk-borcu-yoktur-indir',
      asenkron: true,
      clientId,
      isyeriKodu: isyeriKodu || '',
      islem: islem || '',
      dokumTipi: dokumTipi || '',
    }),
  })
  if (!basla.isId) throw new Error('VPS işlem numarası döndürmedi.')
  return isBekle(basla.isId, { ilerleme, iptalKontrol })
}

// ---- Uzun VPS işini durdur (web "Durdur" düğmesi) ----
// VPS tarafında /is-durdur bayrağı kaldırır; SGK/DVS akışları her adımda
// bu bayrağı kontrol edip anlaşılır "durduruldu" hatasıyla çıkar.
export async function borcuYokIsiDurdur({ tumu = false } = {}) {
  try {
    const sonuc = await yardimciIstek(`/is-durdur${tumu ? '?tumu=1' : ''}`, {
      method: 'POST',
      body: '{}',
    })
    return { ok: sonuc?.success !== false, veri: sonuc }
  } catch (hata) {
    return { ok: false, hata: hata?.message || 'Durdurma isteği gönderilemedi.' }
  }
}

// ---- DVS dilekçe: talep oluştur (borç durum / mükellefiyet) ----
export async function dvsDilekceTalepEt({ clientId, tur, kurum, talepNedeni, bildirimEposta, isyeriTuru }, { ilerleme, iptalKontrol } = {}) {
  const basla = await yardimciIstek('/is', {
    method: 'POST',
    body: JSON.stringify({
      is: 'dvs-dilekce-talep',
      asenkron: true,
      clientId,
      tur,
      kurum,
      talepNedeni,
      bildirimEposta,
      isyeriTuru: isyeriTuru || '',
    }),
  })
  if (!basla.isId) throw new Error('VPS işlem numarası döndürmedi.')
  return isBekle(basla.isId, { ilerleme, iptalKontrol })
}

// ---- DVS Seri:B Sıra No:21 Tecil: bilgi (on-kontrol + vergi dairesi + borç) ----
export async function dvsTecilBilgi({ clientId, vdKodu }, { ilerleme, iptalKontrol } = {}) {
  const basla = await yardimciIstek('/is', {
    method: 'POST',
    body: JSON.stringify({ is: 'dvs-tecil-bilgi', asenkron: true, clientId, vdKodu: vdKodu || '' }),
  })
  if (!basla.isId) throw new Error('VPS işlem numarası döndürmedi.')
  return isBekle(basla.isId, { ilerleme, iptalKontrol, sureMs: 8 * 60 * 1000 })
}

// Tecil başvurusu: iş başlar, SMS gönderilir; `smsKoduAl()` kullanıcıdan kodu
// bekler, `onSmsBekleniyor(ek)` telefon bilgisini panelde gösterir. Kod
// girilince /is-girdi ile VPS'e iletilir ve dilekçe kaydedilir.
async function isBekleTecil(isId, { ilerleme, iptalKontrol = () => false, smsKoduAl, onSmsBekleniyor, sureMs = 12 * 60 * 1000 } = {}) {
  const baslangic = Date.now()
  let ardisikHata = 0
  let kodIsteniyor = false
  while (Date.now() - baslangic < sureMs) {
    if (iptalKontrol()) throw new Error('İşlem durduruldu.')
    let sonuc
    try {
      sonuc = await yardimciIstek(`/is-sonuc?id=${encodeURIComponent(isId)}`)
      ardisikHata = 0
    } catch (error) {
      if (iptalKontrol()) throw new Error('İşlem durduruldu.')
      ardisikHata += 1
      if (ardisikHata >= 3) throw error
      await bekle(4000)
      continue
    }
    if (sonuc.durum === 'bitti') return sonuc
    if (sonuc.durum === 'hata') throw new Error(sonuc.error || 'VPS işlemi tamamlanamadı.')
    ilerleme?.(sonuc)
    if (sonuc.adim === 'sms-kodu-bekliyor' && !kodIsteniyor) {
      kodIsteniyor = true
      onSmsBekleniyor?.(sonuc.ek || {})
      const kod = await smsKoduAl()
      if (!/^\d{6}$/.test(String(kod || ''))) throw new Error('SMS kodu 6 haneli olmalıdır.')
      await yardimciIstek('/is-girdi', {
        method: 'POST',
        body: JSON.stringify({ isId, kod: String(kod) }),
      })
    }
    await bekle(4000)
  }
  throw new Error('İşlem zaman aşımına uğradı. Lütfen yeniden deneyin.')
}

export async function dvsTecilBasvuru({ clientId, vdKodu, taksitler, evIsTel, ePosta, smsTelefon, ekler }, { ilerleme, iptalKontrol, smsKoduAl, onSmsBekleniyor } = {}) {
  const basla = await yardimciIstek('/is', {
    method: 'POST',
    body: JSON.stringify({
      is: 'dvs-tecil-basvuru', asenkron: true, clientId,
      vdKodu: vdKodu || '',
      taksitler: taksitler || {},
      evIsTel: evIsTel || '',
      ePosta: ePosta || '',
      smsTelefon: smsTelefon || '',
      ekler: Array.isArray(ekler) ? ekler : [],
    }),
  })
  if (!basla.isId) throw new Error('VPS işlem numarası döndürmedi.')
  return isBekleTecil(basla.isId, { ilerleme, iptalKontrol, smsKoduAl, onSmsBekleniyor })
}

// ---- DVS dilekçe listesi (Onay Durumu) ----
export async function dvsDilekceListele({ clientId }, { ilerleme, iptalKontrol } = {}) {
  const basla = await yardimciIstek('/is', {
    method: 'POST',
    body: JSON.stringify({ is: 'dvs-dilekce-listele', asenkron: true, clientId }),
  })
  if (!basla.isId) throw new Error('VPS işlem numarası döndürmedi.')
  return isBekle(basla.isId, { ilerleme, iptalKontrol, sureMs: 6 * 60 * 1000 })
}

// ---- Cevap verilmiş dilekçeyi indir ----
export async function dvsDilekceIndir({ clientId, satir }) {
  const basla = await yardimciIstek('/is', {
    method: 'POST',
    body: JSON.stringify({
      is: 'dvs-dilekce-indir',
      asenkron: true,
      clientId,
      dilekceAdi: satir?.dilekceAdi || '',
      onayTarihi: satir?.onayTarihi || '',
    }),
  })
  if (!basla.isId) throw new Error('VPS işlem numarası döndürmedi.')
  return isBekle(basla.isId, { sureMs: 6 * 60 * 1000 })
}

// ---- PDF'i Storage'a yükle + talebi cevaplandı olarak işaretle ----
export async function borcuYokBelgeKaydet({ clientId, talepId, pdfBase64, dosyaAdi }) {
  const { data: { session }, error: oturumHatasi } = await supabase.auth.getSession()
  if (oturumHatasi || !session?.access_token) throw new Error('Oturum doğrulanamadı.')
  const cevap = await fetch('/api/borcu-yok-belge-kaydet', {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: clientId, talep_id: talepId, pdf_base64: pdfBase64, dosya_adi: dosyaAdi }),
  })
  const veri = await cevap.json().catch(() => ({}))
  if (!cevap.ok) throw new Error(veri.error || 'Belge kaydedilemedi.')
  return veri
}

// ---- Talepleri oku (RLS: personel tüm ofis, müşteri yalnız kendi) ----
export async function borcuYokTalepleriGetir(clientId) {
  const { data, error } = await supabase
    .from('borcu_yok_talepleri')
    .select('*')
    .eq('client_id', clientId)
    .order('created_at', { ascending: false })
  if (error) throw new Error('Talepler alınamadı: ' + (error.message || 'bilinmeyen hata'))
  return data || []
}

export async function borcuYokTalebiKaydet(kayit) {
  const { data, error } = await supabase.from('borcu_yok_talepleri').insert(kayit).select().single()
  if (error) throw new Error('Talep kaydedilemedi: ' + (error.message || 'bilinmeyen hata'))
  return data
}

export async function borcuYokTalebiGuncelle(id, alanlar) {
  const { data, error } = await supabase.from('borcu_yok_talepleri').update(alanlar).eq('id', id).select().single()
  if (error) throw new Error('Talep güncellenemedi: ' + (error.message || 'bilinmeyen hata'))
  return data
}

// ---- Talebi sil (yalnız personel/admin — RLS politikası is_staff ister) ----
export async function borcuYokTalebiSil(id) {
  const { error } = await supabase.from('borcu_yok_talepleri').delete().eq('id', id)
  if (error) throw new Error('Talep silinemedi: ' + (error.message || 'bilinmeyen hata'))
  return true
}
