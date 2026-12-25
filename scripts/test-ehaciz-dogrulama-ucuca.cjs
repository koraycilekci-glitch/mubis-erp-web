'use strict'

const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')
const { ehacizDogrulamaApiOlustur } = require('../gib-yardimci-sunucu/ehaciz-dogrulama-api')

const kullaniciId = '00000000-0000-4000-8000-000000000001'
const gorsel = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2])
const authFetch = async (url, options) => {
  if (options.headers.authorization !== 'Bearer oturum') return new Response(null, { status: 401 })
  if (url.endsWith('/auth/v1/user')) return Response.json({ id: kullaniciId })
  if (url.endsWith('/rpc/is_staff')) return Response.json(true)
  if (url.endsWith('/rpc/can_access_client')) return Response.json(JSON.parse(options.body).p_client_id === 1)
  throw new Error('Bilinmeyen adres')
}
const api = ehacizDogrulamaApiOlustur({ supabaseUrl: 'https://example.supabase.co', anonKey: 'public-test-value', fetchImpl: authFetch, timeoutMs: 2000 })
const backendFetch = (url, options) => api.istek(new Request(url, options))
const context = vm.createContext({ Response, Request, URL, Uint8Array, TextDecoder, Date, JSON, Array, Number, String, AbortSignal, fetch: backendFetch, supabaseAdmin: () => ({ auth: { getUser: async token => ({ data: { user: token === 'oturum' ? { id: kullaniciId } : null } }) } }) })
const gateway = fs.readFileSync('functions/api/ehaciz-dogrulama.js', 'utf8').replace(/^import .*\n/, '').replace('export async function onRequest', 'async function onRequest')
vm.runInContext(gateway, context)
const env = { EHACIZ_DOGRULAMA_ENABLED: 'true', EHACIZ_DOGRULAMA_URL: 'https://isolated.example.test/dogrulama' }
const client = vm.createContext({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'oturum' } }, error: null }) } },
  fetch: (path, options) => context.onRequest({ request: new Request(`https://example.test${path}`, options), env }),
  Date, Number, String, Error
})
const source = fs.readFileSync('src/services/ehacizDogrulamaService.js', 'utf8').replace(/^import .*\n/, '').replaceAll('export const ', 'const ')
vm.runInContext(source + '\nglobalThis.dogrulama = { ehacizDogrulamaGorseli, ehacizDogrulamaYanitla, ehacizDogrulamaIptal }', client)

;(async () => {
  const is = await api.olustur({ authorization: 'Bearer oturum', clientId: 1 })
  const yanit = is.iste({ gorsel, signal: new AbortController().signal })
  const goruntu = await client.dogrulama.ehacizDogrulamaGorseli(is.isId)
  assert.deepEqual(Buffer.from(await goruntu.gorsel.arrayBuffer()), gorsel)
  await client.dogrulama.ehacizDogrulamaYanitla(is.isId, 'A1b2')
  assert.equal(await yanit, 'A1b2')
  await assert.rejects(client.dogrulama.ehacizDogrulamaGorseli(is.isId))
  const iptalIs = await api.olustur({ authorization: 'Bearer oturum', clientId: 1 })
  const iptal = iptalIs.iste({ gorsel, signal: new AbortController().signal })
  const iptalHatasi = assert.rejects(iptal)
  await client.dogrulama.ehacizDogrulamaIptal(iptalIs.isId)
  await iptalHatasi
  console.log('MUBİS geçidi ve izole doğrulama kanalı uçtan uca sentetik testi geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
