import { supabaseAdmin } from './_lib.js'

const headers = { 'Cache-Control': 'no-store, private', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Content-Security-Policy': "default-src 'none'" }
const hata = status => new Response(JSON.stringify({ error: 'Doğrulama işlemi tamamlanamadı.' }), { status, headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8' } })

async function sinirliOku(stream, limit) {
  if (!stream) throw new Error('Gövde eksik')
  const reader = stream.getReader()
  const parcalar = []
  let boyut = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    boyut += value.byteLength
    if (boyut > limit) { await reader.cancel(); throw new Error('Gövde çok büyük') }
    parcalar.push(value)
  }
  const sonuc = new Uint8Array(boyut)
  let konum = 0
  for (const parca of parcalar) { sonuc.set(parca, konum); konum += parca.byteLength }
  return sonuc
}

export async function onRequest({ request, env }) {
  if (request.method !== 'POST') return hata(405)
  if (env?.EHACIZ_DOGRULAMA_ENABLED !== 'true') return hata(503)
  let hedef
  try {
    hedef = new URL(env.EHACIZ_DOGRULAMA_URL)
    if (hedef.protocol !== 'https:' || hedef.username || hedef.password || hedef.search || hedef.hash || hedef.pathname !== '/dogrulama') throw new Error()
  } catch { return hata(503) }
  const token = (request.headers.get('authorization') || '').match(/^Bearer ([A-Za-z0-9._-]{1,8192})$/i)?.[1]
  if (!token) return hata(401)
  const supabase = supabaseAdmin(env)
  if (!supabase) return hata(503)
  try {
    const { data, error } = await supabase.auth.getUser(token)
    if (error || !data?.user?.id) return hata(401)
  } catch { return hata(503) }
  let body
  try { body = JSON.parse(new TextDecoder().decode(await sinirliOku(request.body, 1024))) } catch { return hata(400) }
  if (!body || typeof body !== 'object' || Array.isArray(body) || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(body.isId || '') || !['gorsel', 'yanit', 'iptal'].includes(body.islem)) return hata(400)
  if (body.islem === 'yanit' && (typeof body.kod !== 'string' || !/^[A-Za-z0-9]{1,32}$/.test(body.kod))) return hata(400)
  const govde = { isId: body.isId, islem: body.islem, ...(body.islem === 'yanit' ? { kod: body.kod } : {}) }
  let yanit
  try {
    yanit = await fetch(hedef.toString(), {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(govde), redirect: 'error', signal: AbortSignal.timeout(15000)
    })
  } catch { return hata(503) }
  if (!yanit.ok) return hata([401, 403, 429, 503].includes(yanit.status) ? yanit.status : 503)
  if (body.islem !== 'gorsel') return yanit.status === 204 ? new Response(null, { status: 204, headers }) : hata(503)
  if (yanit.status !== 200 || (yanit.headers.get('content-type') || '').toLowerCase() !== 'image/png') return hata(503)
  try {
    const gorsel = await sinirliOku(yanit.body, 300000)
    if (gorsel.length < 8 || ![137, 80, 78, 71, 13, 10, 26, 10].every((byte, index) => gorsel[index] === byte)) return hata(503)
    const sonTarih = yanit.headers.get('x-dogrulama-son-tarih') || ''
    if (!/^\d{13}$/.test(sonTarih) || Number(sonTarih) <= Date.now() || Number(sonTarih) > Date.now() + 300000) return hata(503)
    return new Response(gorsel, { status: 200, headers: { ...headers, 'Content-Type': 'image/png', 'X-Dogrulama-Son-Tarih': sonTarih } })
  } catch { return hata(503) }
}
