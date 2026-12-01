import { CORS, json, supabaseAdmin } from './_lib.js'

const PREFIX = 'enc:'
const MAX_VALUES = 40
const MAX_VALUE_LENGTH = 10000

function base64(bytes) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function bytesFromBase64(value) {
  const binary = atob(value)
  return Uint8Array.from(binary, char => char.charCodeAt(0))
}

async function keyFor(env) {
  const raw = String(env?.PORTAL_CRYPTO_KEY || '')
  if (!raw) throw new Error('PORTAL_CRYPTO_KEY sunucu Secrets alanında tanımlı değil.')
  const data = new TextEncoder().encode(raw.padEnd(32, ' ').slice(0, 32))
  return crypto.subtle.importKey('raw', data, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
}

async function transformValues(values, action, key) {
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new Error('Şifrelenecek alanlar nesne olmalı.')
  const entries = Object.entries(values)
  if (entries.length > MAX_VALUES) throw new Error('Şifrelenecek alan sayısı sınırı aşıldı.')
  const output = {}
  for (const [name, value] of entries) {
    if (typeof value !== 'string' || !value) { output[name] = value; continue }
    if (value.length > MAX_VALUE_LENGTH) throw new Error('Şifrelenecek alan çok uzun.')
    if (action === 'encrypt') {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(value))
      const combined = new Uint8Array(iv.length + encrypted.byteLength)
      combined.set(iv)
      combined.set(new Uint8Array(encrypted), iv.length)
      output[name] = PREFIX + base64(combined)
    } else if (value.startsWith(PREFIX)) {
      try {
        const combined = bytesFromBase64(value.slice(PREFIX.length))
        if (combined.length < 13) throw new Error('Geçersiz şifreli veri.')
        const decrypted = await crypto.subtle.decrypt(
          { name: 'AES-GCM', iv: combined.slice(0, 12) }, key, combined.slice(12)
        )
        output[name] = new TextDecoder().decode(decrypted)
      } catch {
        throw new Error('Portal kimlik bilgisi çözülemedi; sunucu anahtarını kontrol edin.')
      }
    } else {
      output[name] = value
    }
  }
  return output
}

async function authorize(request, admin, clientId) {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  if (!token) return { error: 'Oturum gerekli.', status: 401 }
  const { data, error } = await admin.auth.getUser(token)
  if (error || !data?.user) return { error: 'Oturum doğrulanamadı.', status: 401 }
  const { data: profile } = await admin.from('profiles').select('role,office_id').eq('id', data.user.id).maybeSingle()
  if (!['admin', 'personel', 'super_admin'].includes(String(profile?.role || ''))) return { error: 'Bu işlem için yetki yok.', status: 403 }
  const { data: client } = await admin.from('clients').select('id,office_id').eq('id', clientId).maybeSingle()
  if (!client) return { error: 'Müşteri bulunamadı.', status: 404 }
  if (profile.role !== 'super_admin' && Number(profile.office_id) !== Number(client.office_id)) {
    return { error: 'Bu müşteri için yetki yok.', status: 403 }
  }
  return { ok: true }
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS })
}

export async function onRequestPost({ request, env }) {
  const admin = supabaseAdmin(env)
  if (!admin) return json({ ok: false, error: 'Sunucu veritabanı yapılandırması eksik.' }, 500)
  let body
  try { body = await request.json() } catch { return json({ ok: false, error: 'Geçersiz istek.' }, 400) }
  const clientId = Number(body?.clientId)
  if (!Number.isInteger(clientId) || clientId < 1 || !['encrypt', 'decrypt'].includes(body?.action)) {
    return json({ ok: false, error: 'Geçerli müşteri ve işlem gerekli.' }, 400)
  }
  const access = await authorize(request, admin, clientId)
  if (!access.ok) return json({ ok: false, error: access.error }, access.status)
  try {
    const key = await keyFor(env)
    const values = await transformValues(body.values, body.action, key)
    return json({ ok: true, values })
  } catch (error) {
    return json({ ok: false, error: error.message || 'Şifreleme servisi kullanılamıyor.' }, 503)
  }
}
