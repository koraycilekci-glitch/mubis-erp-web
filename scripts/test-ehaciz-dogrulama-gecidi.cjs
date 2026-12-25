'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const isId = '00000000-0000-4000-8000-000000000001'
const image = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1])
let backendCalls = 0
let backendMode = 'ok'
const fetch = async (url, options) => {
  backendCalls++
  assert.equal(url, 'https://isolated.example.test/dogrulama')
  assert.equal(options.redirect, 'error')
  assert.equal(options.headers.Authorization, 'Bearer valid')
  assert.deepEqual(Object.keys(options.headers).sort(), ['Authorization', 'Content-Type'])
  const body = JSON.parse(options.body)
  assert.equal(body.userId, undefined)
  assert.equal(body.clientId, undefined)
  if (backendMode === 'error') throw new Error('unavailable')
  if (backendMode === 'deny') return new Response(null, { status: 403 })
  if (body.islem !== 'gorsel') return new Response(null, { status: 204 })
  return new Response(backendMode === 'invalid' ? new Uint8Array([0]) : image, { headers: { 'content-type': 'image/png', 'x-dogrulama-son-tarih': String(Date.now() + 100000) } })
}
const supabase = { auth: { getUser: async token => ({ data: { user: token === 'valid' ? { id: isId } : null }, error: null }) } }
const source = fs.readFileSync('functions/api/ehaciz-dogrulama.js', 'utf8').replace(/^import .*\n/, '').replace('export async function onRequest', 'async function onRequest')
const context = vm.createContext({ Response, URL, Uint8Array, TextDecoder, Date, JSON, Array, Number, String, AbortSignal, fetch, supabaseAdmin: () => supabase })
vm.runInContext(source, context)
const env = { EHACIZ_DOGRULAMA_ENABLED: 'true', EHACIZ_DOGRULAMA_URL: 'https://isolated.example.test/dogrulama' }
async function istek(body, { token = 'valid', config = env, method = 'POST' } = {}) {
  const headers = token ? { authorization: `Bearer ${token}` } : {}
  const request = new Request('https://example.test/api/ehaciz-dogrulama', { method, headers, ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}) })
  const response = await context.onRequest({ request, env: config })
  assert.match(response.headers.get('cache-control'), /no-store/)
  return response
}

;(async () => {
  const gorsel = { islem: 'gorsel', isId }
  assert.equal((await istek(gorsel, { config: {} })).status, 503)
  assert.equal((await istek(gorsel, { method: 'GET' })).status, 405)
  assert.equal((await istek(gorsel, { token: '' })).status, 401)
  assert.equal((await istek(gorsel, { token: 'invalid' })).status, 401)
  assert.equal((await istek(gorsel, { config: { ...env, EHACIZ_DOGRULAMA_URL: 'http://isolated.example.test/dogrulama' } })).status, 503)
  assert.equal((await istek('x'.repeat(1025))).status, 400)
  assert.equal((await istek({ ...gorsel, isId: 'invalid' })).status, 400)
  assert.equal((await istek({ ...gorsel, islem: 'yanit', kod: 'invalid code' })).status, 400)
  assert.equal(backendCalls, 0)
  const res = await istek({ ...gorsel, userId: 'forged', clientId: 2 })
  assert.equal(res.status, 200)
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()), image)
  assert.equal((await istek({ islem: 'yanit', isId, kod: 'ab12' })).status, 204)
  assert.equal((await istek({ islem: 'iptal', isId })).status, 204)
  backendMode = 'deny'
  assert.equal((await istek(gorsel)).status, 403)
  backendMode = 'invalid'
  assert.equal((await istek(gorsel)).status, 503)
  backendMode = 'error'
  assert.equal((await istek(gorsel)).status, 503)
  console.log('e-Haciz doğrulama geçidi kimlik, sınır ve güvenlik testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
