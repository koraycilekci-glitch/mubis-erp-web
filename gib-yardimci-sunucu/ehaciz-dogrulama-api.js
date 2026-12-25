'use strict'

const { ehacizDogrulamaKanaliOlustur } = require('./ehaciz-dogrulama-kanali')

function ehacizDogrulamaApiOlustur({ supabaseUrl, anonKey, fetchImpl = fetch, timeoutMs = 120000 }) {
  let origin
  try {
    const url = new URL(supabaseUrl)
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error()
    origin = url.origin
  } catch { throw new Error('Kimlik doğrulama adresi yapılandırılmadı.') }
  if (typeof anonKey !== 'string' || !anonKey || typeof fetchImpl !== 'function') throw new Error('Kimlik doğrulama yapılandırılmadı.')

  class OturumHatasi extends Error {}
  const cagri = async (path, token, body) => {
    const response = await fetchImpl(origin + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { apikey: anonKey, authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      redirect: 'error', signal: AbortSignal.timeout(10000)
    })
    if (!response.ok) {
      if (path === '/auth/v1/user' && (response.status === 401 || response.status === 403)) throw new OturumHatasi()
      throw new Error('Doğrulama başarısız.')
    }
    return response.json()
  }
  const oturum = async authorization => {
    const token = typeof authorization === 'string' ? authorization.match(/^Bearer ([A-Za-z0-9._-]{1,8192})$/i)?.[1] : null
    if (!token) throw new OturumHatasi()
    const user = await cagri('/auth/v1/user', token)
    if (!user || typeof user.id !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(user.id)) throw new Error('Oturum geçersiz.')
    return { userId: user.id, token }
  }
  const yetkiliMi = async ({ userId, clientId, yetkiBaglami }) => {
    if (!yetkiBaglami || yetkiBaglami.userId !== userId) return false
    const [personel, musteri] = await Promise.all([
      cagri('/rest/v1/rpc/is_staff', yetkiBaglami.token, {}),
      cagri('/rest/v1/rpc/can_access_client', yetkiBaglami.token, { p_client_id: clientId })
    ])
    return personel === true && musteri === true
  }
  const kanal = ehacizDogrulamaKanaliOlustur({ timeoutMs, yetkiDogrula: yetkiliMi })
  const headers = { 'cache-control': 'no-store, private', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'none'" }
  const hata = status => new Response(JSON.stringify({ error: 'Doğrulama bulunamadı veya yetkiniz yok.' }), { status, headers: { ...headers, 'content-type': 'application/json; charset=utf-8' } })

  return {
    async olustur({ authorization, clientId }) {
      const kimlik = await oturum(authorization)
      const is = await kanal.olustur({ userId: kimlik.userId, clientId, yetkiBaglami: kimlik })
      return { ...is, userId: kimlik.userId }
    },
    async yetkiKontrol({ authorization, userId, clientId }) {
      try {
        const kimlik = await oturum(authorization)
        return await yetkiliMi({ userId, clientId, yetkiBaglami: kimlik })
      } catch { return false }
    },
    async istek(request) {
      if (request.method !== 'POST') return hata(405)
      let kimlik
      try { kimlik = await oturum(request.headers.get('authorization')) } catch (error) { return hata(error instanceof OturumHatasi ? 401 : 503) }
      let body
      try {
        if (!request.body) return hata(400)
        const reader = request.body.getReader()
        const parcalar = []
        let uzunluk = 0
        while (true) {
          const { done, value } = await reader.read()
          if (done) break
          uzunluk += value.byteLength
          if (uzunluk > 1024) { await reader.cancel(); return hata(400) }
          parcalar.push(value)
        }
        body = JSON.parse(Buffer.concat(parcalar.map(parca => Buffer.from(parca))).toString('utf8'))
      } catch { return hata(400) }
      if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.isId !== 'string' || !/^[0-9a-f-]{36}$/i.test(body.isId) || !['gorsel', 'yanit', 'iptal'].includes(body.islem)) return hata(400)
      const bilgi = { isId: body.isId, userId: kimlik.userId, yetkiBaglami: kimlik }
      try {
        if (body.islem === 'gorsel') {
          const { gorsel, sonTarih } = await kanal.gorselAl(bilgi)
          return new Response(gorsel, { status: 200, headers: { ...headers, 'content-type': 'image/png', 'x-dogrulama-son-tarih': String(sonTarih) } })
        }
        if (body.islem === 'yanit') await kanal.yanitla({ ...bilgi, kod: body.kod })
        else await kanal.iptalEt(bilgi)
        return new Response(null, { status: 204, headers })
      } catch { return hata(403) }
    }
  }
}

module.exports = { ehacizDogrulamaApiOlustur }
