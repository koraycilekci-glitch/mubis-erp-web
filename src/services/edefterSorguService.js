import { supabase } from '../lib/supabase'

const bekle = sure => new Promise(resolve => setTimeout(resolve, sure))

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

export async function edefterSorgusuBaslat(parametreler) {
  const sonuc = await yardimciIstek('/is', {
    method: 'POST',
    body: JSON.stringify({ ...parametreler, is: 'edefter-sorgula', asenkron: true }),
  })
  if (!sonuc.isId) throw new Error('VPS sorgu numarası döndürmedi.')
  return sonuc.isId
}

export async function edefterSorgusuBekle(isId, { ilerleme, iptalKontrol = () => false } = {}) {
  const baslangic = Date.now()
  let ardisikHata = 0
  while (Date.now() - baslangic < 20 * 60 * 1000) {
    if (iptalKontrol()) throw new Error('Sorgu durduruldu.')
    try {
      const sonuc = await yardimciIstek(`/is-sonuc?id=${encodeURIComponent(isId)}`)
      ardisikHata = 0
      if (sonuc.durum === 'bitti') return sonuc
      if (sonuc.durum === 'hata') throw new Error(sonuc.error || 'VPS e-Defter sorgusu tamamlanamadı.')
      ilerleme?.(sonuc)
    } catch (error) {
      if (iptalKontrol()) throw new Error('Sorgu durduruldu.')
      ardisikHata += 1
      if (ardisikHata >= 3) throw error
      ilerleme?.({ adim: 'baglanti-bekleniyor' })
    }
    await bekle(4000)
  }
  throw new Error('e-Defter sorgusu 20 dakikada tamamlanmadı. Durdurup yeniden deneyin.')
}

export async function edefterSorgusuDurdur() {
  return yardimciIstek('/is-durdur', { method: 'POST', body: '{}' })
}
