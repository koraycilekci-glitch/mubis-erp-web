// MUBIS - Musteri portal hesabina GECICI SIFRE ata (Cloudflare Pages Function)
// POST /api/reset-client-password
// Body: { clientId, password }
// Supabase service key ile auth.admin.updateUserById + profiles.temp_password=true.
// Yetki: super_admin / admin / personel (ayni ofis), create-client-user ile ayni kural.
import { createClient } from '@supabase/supabase-js'

export async function onRequestPost({ request, env }) {
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json' } })

  const url = env?.VITE_SUPABASE_URL || env?.SUPABASE_URL || 'https://gxuqrxmpgoeyykoolmwv.supabase.co'
  const serviceKey = env?.SUPABASE_SERVICE_ROLE_KEY || env?.SUPABASE_SERVICE_KEY
  if (!serviceKey) {
    return json({ error: 'SUPABASE_SERVICE_ROLE_KEY degiskeni tanimli degil (Production ortami).' }, 500)
  }

  let body = {}
  try { body = await request.json() } catch { return json({ error: 'Gecersiz JSON govdesi' }, 400) }
  const password = String(body.password || '')
  if (password.length < 6) return json({ error: 'Gecici sifre en az 6 karakter olmalidir' }, 400)

  const parsedClientId = Number(body.clientId)
  const clientId = Number.isInteger(parsedClientId) && parsedClientId > 0 ? parsedClientId : null
  if (!clientId) return json({ error: 'Gecerli musteri kimligi gerekli' }, 400)

  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } })
  const token = (request.headers.get('authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1]
  if (!token) return json({ error: 'Oturum bilgisi gerekli' }, 401)
  const { data: caller, error: authError } = await admin.auth.getUser(token)
  if (authError || !caller?.user) return json({ error: 'Oturum dogrulanamadi' }, 401)
  const { data: profile, error: profileError } = await admin.from('profiles').select('role,office_id').eq('id', caller.user.id).maybeSingle()
  if (profileError || !['super_admin', 'admin', 'personel'].includes(profile?.role)) return json({ error: 'Bu islem icin yetkiniz yok' }, 403)
  const { data: client, error: clientError } = await admin.from('clients').select('id,office_id,auth_user_id').eq('id', clientId).maybeSingle()
  if (clientError || !client) return json({ error: 'Musteri bulunamadi' }, 404)
  if (profile.role !== 'super_admin' && (!profile.office_id || String(profile.office_id) !== String(client.office_id))) {
    return json({ error: 'Bu musteri icin yetkiniz yok' }, 403)
  }
  if (!client.auth_user_id) return json({ error: 'Bu musterinin portal hesabi yok. Once "Portal Hesabi Olustur" ile acin.' }, 404)

  try {
    const { error: updErr } = await admin.auth.admin.updateUserById(client.auth_user_id, {
      password,
      email_confirm: true
    })
    if (updErr) throw updErr

    // Gecici sifre: musteri bir sonraki giriste sifresini degistirmek zorunda kalsin
    const { error: profErr } = await admin.from('profiles')
      .update({ temp_password: true })
      .eq('id', client.auth_user_id)
    if (profErr) console.error('profiles.temp_password guncelleme hatasi:', profErr.message)

    return json({ success: true })
  } catch (err) {
    console.error('Gecici sifre atama hatasi:', err)
    return json({ error: err.message || 'Sifre atanamadi' }, 500)
  }
}
