// Cari Bilgi Sorgulama servisi — VKN / TCKN -> unvan, ad-soyad, adres, vergi dairesi.
// Sunucu tarafinda TÜRMOB e-Birlik (API anahtari varsa) ve GİB e-Arşiv sicil
// servisi kullanilir; bkz. functions/api/cari-sorgula.js
import { supabase } from '../lib/supabase'

async function istekGovdesi(body) {
  const { data: { session } } = await supabase.auth.getSession()
  const r = await fetch('/api/cari-sorgula', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {})
    },
    body: JSON.stringify(body)
  })
  const text = await r.text()
  let j = null
  try { j = text ? JSON.parse(text) : null } catch { /* html */ }
  if (!r.ok || !j) throw new Error(j?.error || `Cari sorgu servisi yanıt vermedi (${r.status})`)
  return j
}

/** Tek VKN/TCKN sorgusu. Donus: { vknTckn, unvan, adi, soyadi, vergiDairesi, adres, il, ilce, kaynak } veya null */
export async function cariBilgiSorgula(numara, opsiyon = {}) {
  const no = String(numara || '').replace(/\D/g, '')
  if (!/^\d{10,11}$/.test(no)) throw new Error('VKN 10 hane, TCKN 11 hane olmalıdır')
  const j = await istekGovdesi({ vkn: no, ...(opsiyon.clientId ? { clientId: opsiyon.clientId } : {}), ...(opsiyon.saglayici ? { saglayici: opsiyon.saglayici } : {}) })
  const sonuc = j?.sonuclar?.[no] || null
  const hata = j?.hatalar?.[no] || ''
  if (!sonuc && hata) throw new Error(hata)
  return sonuc
}

/** Toplu sorgu (en fazla 50 numara). Donus: { sonuclar: {no: kayit}, hatalar: {no: mesaj} } */
export async function cariBilgiTopluSorgula(liste, opsiyon = {}) {
  const numaralar = [...new Set((Array.isArray(liste) ? liste : []).map(v => String(v || '').replace(/\D/g, '')).filter(Boolean))]
  if (!numaralar.length) throw new Error('Sorgulanacak numara girilmedi')
  if (numaralar.length > 50) throw new Error('Tek seferde en fazla 50 numara sorgulanabilir')
  const gecersiz = numaralar.filter(n => !/^\d{10,11}$/.test(n))
  if (gecersiz.length) throw new Error(`Geçersiz numara: ${gecersiz.slice(0, 5).join(', ')}`)
  return await istekGovdesi({ vknler: numaralar, ...(opsiyon.clientId ? { clientId: opsiyon.clientId } : {}), ...(opsiyon.saglayici ? { saglayici: opsiyon.saglayici } : {}) })
}
