import { supabase } from '../lib/supabase'

/**
 * Ödeme Takip ve Aylık Beyan Takip verileri için otomatik yedek/arşiv servisi.
 * Yedekler veritabanı tetikleyicileriyle public.veri_yedekleri tablosuna yazılır;
 * bu servis yalnızca listeleme ve onaylı geri yükleme yapar.
 */

export const YEDEK_MODULLERI = {
  'odeme-takip': 'Ödeme Takip',
  'aylik-beyan-takip': 'Aylık Beyan Takip'
}

export async function getVeriYedekleri(modul, limit = 100) {
  const { data, error } = await supabase
    .from('veri_yedekleri')
    .select('*')
    .eq('modul', modul)
    .order('olusturma', { ascending: false })
    .order('id', { ascending: false })
    .limit(limit)
  if (error) throw error
  return data || []
}

export async function geriYukleVeriYedegi(yedekId) {
  const { data, error } = await supabase.rpc('veri_yedegi_geri_yukle', { p_yedek_id: Number(yedekId) })
  if (error) throw error
  return data
}

const tarihSaat = (deger) => {
  if (!deger) return '-'
  const d = new Date(deger)
  if (Number.isNaN(d.getTime())) return String(deger)
  return d.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const para = (n) => Number(n || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

/**
 * Bir yedek kaydını listede gösterilecek kısa bir özete çevirir.
 */
export function yedekOzeti(yedek, musteriById) {
  const veri = yedek?.veri || {}
  const musteriId = yedek?.tablo === 'clients' ? veri.id : veri.client_id
  const musteri = musteriById instanceof Map ? musteriById.get(String(musteriId)) : null
  const ad = musteri?.name || musteri?.company || veri.name || veri.company
    || (musteriId ? `Müşteri #${musteriId}` : '-')
  if (yedek?.tablo === 'payments') {
    const donem = veri.donem ? String(veri.donem).replace(/Onceki Donem/g, 'Önceki Dönem') : '-'
    return `${ad} · ${donem} · ₺ ${para(veri.tutar)}${veri.odeme_tarihi ? ` · ${veri.odeme_tarihi}` : ''}`
  }
  if (yedek?.tablo === 'accounting_fees') {
    const aylik = Number(veri.aylik_ucret || 0)
    const tasdik = Number(veri.defter_tasdik_ucreti || 0)
    const onceki = Number(veri.onceki_donem_borc || 0)
    return `${ad} · Ücret kaydı · Aylık ₺ ${para(aylik)} · Tasdik ₺ ${para(tasdik)} · Önceki ₺ ${para(onceki)}`
  }
  if (yedek?.tablo === 'clients') {
    const anahtarSayisi = Object.keys(veri.beyan_durumlari || {}).length
    return `${ad} · Beyan verileri (${anahtarSayisi} alan)`
  }
  return ad
}

export function yedekTarihi(deger) {
  return tarihSaat(deger)
}
