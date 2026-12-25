'use strict'

const assert = require('node:assert/strict')
const { ehacizDogrulamaApiOlustur } = require('../gib-yardimci-sunucu/ehaciz-dogrulama-api')

const ilk = '00000000-0000-4000-8000-000000000001'
const ikinci = '00000000-0000-4000-8000-000000000002'
const gorsel = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2])
let personel = true
let erisim = true
let servisHatasi = false
const fetchImpl = async (url, options) => {
  assert.equal(options.redirect, 'error')
  if (servisHatasi) throw new Error('servis hatası')
  const token = options.headers.authorization
  const userId = token === 'Bearer ilk' ? ilk : token === 'Bearer ikinci' ? ikinci : null
  if (!userId) return new Response(null, { status: 401 })
  if (url.endsWith('/auth/v1/user')) return Response.json({ id: userId })
  if (url.endsWith('/rpc/is_staff')) return Response.json(personel)
  if (url.endsWith('/rpc/can_access_client')) return Response.json(erisim && JSON.parse(options.body).p_client_id === 1)
  throw new Error('beklenmeyen istek')
}
const api = ehacizDogrulamaApiOlustur({ supabaseUrl: 'https://example.supabase.co', anonKey: 'public-test-value', fetchImpl, timeoutMs: 1000 })
const istek = (token, body) => api.istek(new Request('https://localhost/dogrulama', { method: 'POST', headers: { ...(token ? { authorization: token } : {}), 'content-type': 'application/json' }, body: JSON.stringify(body) }))

;(async () => {
  await assert.rejects(api.olustur({ authorization: 'Bearer gecersiz', clientId: 1 }))
  await assert.rejects(api.olustur({ authorization: 'Bearer ilk', clientId: 2 }))
  personel = false
  await assert.rejects(api.olustur({ authorization: 'Bearer ilk', clientId: 1 }))
  personel = true
  const is = await api.olustur({ authorization: 'Bearer ilk', clientId: 1 })
  const yanit = is.iste({ gorsel, signal: new AbortController().signal })
  assert.equal((await istek(null, { islem: 'gorsel', isId: is.isId })).status, 401)
  assert.equal((await istek('Bearer gecersiz', { islem: 'gorsel', isId: is.isId })).status, 401)
  assert.equal((await istek('Bearer ikinci', { islem: 'gorsel', isId: is.isId, userId: ilk })).status, 403)
  erisim = false
  assert.equal((await istek('Bearer ilk', { islem: 'gorsel', isId: is.isId })).status, 403)
  assert.equal((await istek('Bearer ilk', { islem: 'yanit', isId: is.isId, kod: 'abcd' })).status, 403)
  erisim = true
  personel = false
  assert.equal((await istek('Bearer ilk', { islem: 'gorsel', isId: is.isId })).status, 403)
  personel = true
  servisHatasi = true
  assert.equal((await istek('Bearer ilk', { islem: 'gorsel', isId: is.isId })).status, 503)
  servisHatasi = false
  const resim = await istek('Bearer ilk', { islem: 'gorsel', isId: is.isId })
  assert.equal(resim.status, 200)
  assert.equal(resim.headers.get('content-type'), 'image/png')
  assert.match(resim.headers.get('cache-control'), /no-store/)
  assert.deepEqual(Buffer.from(await resim.arrayBuffer()), gorsel)
  assert.equal((await istek('Bearer ilk', { islem: 'yanit', isId: is.isId, kod: 'abcd' })).status, 204)
  assert.equal(await yanit, 'abcd')
  assert.equal((await istek('Bearer ilk', { islem: 'yanit', isId: is.isId, kod: 'abcd' })).status, 403)
  const iptalIs = await api.olustur({ authorization: 'Bearer ilk', clientId: 1 })
  const iptal = iptalIs.iste({ gorsel, signal: new AbortController().signal })
  const iptalHatasi = assert.rejects(iptal)
  assert.equal((await istek('Bearer ikinci', { islem: 'iptal', isId: iptalIs.isId })).status, 403)
  assert.equal((await istek('Bearer ilk', { islem: 'iptal', isId: iptalIs.isId })).status, 204)
  await iptalHatasi
  const zamanIs = await api.olustur({ authorization: 'Bearer ilk', clientId: 1 })
  const zaman = zamanIs.iste({ gorsel, signal: new AbortController().signal })
  await assert.rejects(zaman)
  assert.equal((await istek('Bearer ilk', { islem: 'gorsel', isId: zamanIs.isId })).status, 403)
  assert.equal((await istek('Bearer ilk', { islem: 'gorsel', isId: zamanIs.isId, ek: 'x'.repeat(1100) })).status, 400)
  assert.equal((await api.istek(new Request('https://localhost/dogrulama'))).status, 405)
  console.log('Doğrulama API kimlik, müşteri yetkisi, iptal ve süre testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
