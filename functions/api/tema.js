// MUBIS - Ozel Gunler Tema Sistemi: herkese acik tema ayari okuma.
// GET /api/tema?office_id=1 -> { ok, deger }  ("ozel_gun_temalari" JSON'u)
//
// Tema ayari app_settings tablosunda ofis bazli tutulur; app_settings satirlari
// yalnizca oturum acmis kullanicilara acik oldugundan, giris yapmamis site
// ziyaretcilerinin de temayi gormesi icin bu kopru servis anahtariyla okur.
// Donen veri yalnizca tema yapilandirmasidir (hassas bilgi icermez).
import { CORS, json } from './_lib.js'

const SB_URL = 'https://gxuqrxmpgoeyykoolmwv.supabase.co'

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS })
}

export async function onRequestGet({ request, env }) {
  try {
    const key = env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_SERVICE_KEY
    if (!key) return json({ ok: false, error: 'SUPABASE_SERVICE_ROLE_KEY tanimli degil' }, 500)
    const url = new URL(request.url)
    const officeId = Number(url.searchParams.get('office_id')) || 1
    const q = new URLSearchParams({
      select: 'value',
      key: 'eq.ozel_gun_temalari',
      office_id: `eq.${officeId}`,
      limit: '1'
    })
    const r = await fetch(`${SB_URL}/rest/v1/app_settings?${q}`, {
      headers: { apikey: key, Authorization: 'Bearer ' + key }
    })
    if (!r.ok) return json({ ok: false, error: `app_settings okunamadi (${r.status})` }, 502)
    const rows = await r.json()
    return json({ ok: true, deger: rows?.[0]?.value ?? null }, 200, { 'cache-control': 'no-store' })
  } catch (e) {
    return json({ ok: false, error: e?.message || 'sunucu hatasi' }, 500)
  }
}
