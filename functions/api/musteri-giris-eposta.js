// MUBIS - Musteri TC/VKN/kullanici adi -> portal giris e-postasi cozucu
// POST /api/musteri-giris-eposta
// Body: { identifier }
//
// Musteri TC'si ile giris yaptiginda hesap eski kayitta VKN (username) uzerine
// acilmis olabilir. Bu uc, TC/VKN/username eslesen musteri kayitlarinin gercek
// portal giris e-postalarini dondurur; boylece giris ekrani dogru hesapla
// oturum acabilir. Yalnizca verilen kimlikten turetilen adresler dondurulur.
import { createClient } from '@supabase/supabase-js'

export async function onRequestPost({ request, env }) {
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } })

  const url = env?.VITE_SUPABASE_URL || env?.SUPABASE_URL || 'https://gxuqrxmpgoeyykoolmwv.supabase.co'
  const serviceKey = env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_SERVICE_KEY
  if (!serviceKey) return json({ error: 'SUPABASE_SERVICE_ROLE_KEY tanimli degil' }, 500)

  let body = {}
  try { body = await request.json() } catch { return json({ error: 'Gecersiz JSON govdesi' }, 400) }
  const identifier = String(body.identifier || '').trim()
  if (!/^[A-Za-z0-9._-]{3,64}$/.test(identifier)) return json({ emails: [] })

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })

  const { data: clients, error } = await admin
    .from('clients')
    .select('id, username, vkn, tc, office_id, auth_user_id')
    .or(`tc.eq.${identifier},vkn.eq.${identifier},username.eq.${identifier}`)
    .limit(10)
  if (error) {
    console.error('Musteri giris e-posta cozumleme hatasi:', error)
    return json({ error: 'Giris bilgisi cozumlenemedi' }, 500)
  }

  const ofisIds = [...new Set((clients || []).map(c => c.office_id).filter(Boolean))]
  let ofisler = []
  if (ofisIds.length) {
    const { data } = await admin.from('offices').select('id, code').in('id', ofisIds)
    ofisler = data || []
  }
  const ofisKodu = new Map(ofisler.map(o => [Number(o.id), String(o.code || '').toLowerCase()]))

  const emails = []
  for (const c of clients || []) {
    if (!c.auth_user_id) continue
    const adaylar = [c.username, c.vkn, c.tc, identifier]
      .map(v => String(v || '').trim())
      .filter(Boolean)
    const kod = ofisKodu.get(Number(c.office_id)) || ''
    for (const aday of adaylar) {
      const duz = `${aday}@mubis.app`
      emails.push(duz)
      if (Number(c.office_id) !== 1 && kod) emails.push(`${kod}-${aday}@mubis.app`)
    }
  }

  return json({ emails: [...new Set(emails)].slice(0, 12) })
}
