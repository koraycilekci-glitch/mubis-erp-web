'use strict'

const assert = require('node:assert/strict')
const { ehacizDogrulamaApiOlustur } = require('../gib-yardimci-sunucu/ehaciz-dogrulama-api')
const { ehacizDogrulamaSunucusuOlustur } = require('../gib-yardimci-sunucu/ehaciz-dogrulama-sunucu')

const userId = '00000000-0000-4000-8000-000000000001'
const gorsel = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1])
const fetchImpl = async (url, options) => {
  if (options.headers.authorization !== 'Bearer valid') return new Response(null, { status: 401 })
  if (url.endsWith('/auth/v1/user')) return Response.json({ id: userId })
  if (url.endsWith('/rpc/is_staff')) return Response.json(true)
  if (url.endsWith('/rpc/can_access_client')) return Response.json(JSON.parse(options.body).p_client_id === 1)
  throw new Error('Bilinmeyen adres')
}
const api = ehacizDogrulamaApiOlustur({ supabaseUrl: 'https://example.supabase.co', anonKey: 'public-test-value', fetchImpl, timeoutMs: 2000 })
const server = ehacizDogrulamaSunucusuOlustur({ api })

;(async () => {
  const port = await server.dinle(0)
  try {
    const base = `http://127.0.0.1:${port}`
    const is = await api.olustur({ authorization: 'Bearer valid', clientId: 1 })
    const yanit = is.iste({ gorsel, signal: new AbortController().signal })
    const query = (body, token = 'valid', path = '/dogrulama') => fetch(base + path, { method: 'POST', headers: { authorization: `Bearer ${token}` }, body: JSON.stringify(body) })
    assert.equal((await query({ isId: is.isId, islem: 'gorsel' }, 'invalid')).status, 401)
    assert.equal((await query({ isId: is.isId, islem: 'gorsel' }, 'valid', '/dogrulama?diger=1')).status, 404)
    assert.equal((await query({ isId: is.isId, islem: 'gorsel', fazla: 'x'.repeat(1100) })).status, 413)
    const cevap = await query({ isId: is.isId, islem: 'gorsel' })
    assert.equal(cevap.status, 200)
    assert.match(cevap.headers.get('cache-control'), /no-store/)
    assert.deepEqual(Buffer.from(await cevap.arrayBuffer()), gorsel)
    assert.equal((await query({ isId: is.isId, islem: 'yanit', kod: 'a1b2' })).status, 204)
    assert.equal(await yanit, 'a1b2')
    assert.equal((await query({ isId: is.isId, islem: 'gorsel' })).status, 403)
  } finally { await server.kapat() }
  console.log('Yalıtılmış yerel HTTP doğrulama servisi testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
