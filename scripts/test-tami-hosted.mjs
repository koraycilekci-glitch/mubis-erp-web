import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { tamiOrtakOdemeTokeni } from '../functions/api/_tami.js'

const girdi = {
  ortam: 'sandbox',
  merchantNumber: '12345',
  terminalNumber: '67890',
  secretKey: 'yalnizca-test-anahtari',
  amount: 125.5,
  orderId: 'mubis-test-1',
  mobilePhoneNumber: '905551234567',
  callbackUrl: 'https://mubiserp.com/api/tami-callback'
}
let istek
const fetchFn = async (url, options) => {
  istek = { url, options }
  return new Response(JSON.stringify({ oneTimeToken: 'abc+/=' }), { status: 200 })
}
const sonuc = await tamiOrtakOdemeTokeni({ ...girdi, fetchFn })
assert.equal(istek.url, 'https://sandbox-paymentapi.tami.com.tr/hosted/create-one-time-hosted-token')
assert.equal(istek.options.method, 'POST')
const hash = createHash('sha256').update('1234567890yalnizca-test-anahtari').digest('base64')
assert.equal(istek.options.headers['PG-Auth-Token'], `12345:67890:${hash}`)
assert.ok(istek.options.headers.correlationId)
assert.deepEqual(JSON.parse(istek.options.body), {
  amount: 125.5,
  orderId: 'mubis-test-1',
  successCallbackUrl: girdi.callbackUrl,
  failCallbackUrl: girdi.callbackUrl,
  mobilePhoneNumber: girdi.mobilePhoneNumber
})
const url = new URL(sonuc.paymentUrl)
assert.equal(url.origin, 'https://sandbox-portal.tami.com.tr')
assert.equal(url.pathname, '/hostedPaymentPage')
assert.equal(url.searchParams.get('token'), 'abc+/=')

const gecersiz = [
  { ortam: 'toString' }, { ortam: 'prod' }, { merchantNumber: '123:45' }, { secretKey: '' },
  { amount: 0 }, { amount: -1 }, { amount: 1.001 }, { amount: Infinity }, { amount: '10' },
  { orderId: '../test' }, { orderId: 'a'.repeat(51) }, { mobilePhoneNumber: '05551234567' },
  { callbackUrl: 'https://mubiserp.com.evil.example/api/tami-callback' },
  { callbackUrl: 'http://mubiserp.com/api/tami-callback' },
  { callbackUrl: 'https://mubiserp.com/api/tami-callback?client=1' },
  { callbackUrl: 'https://mubiserp.com/portal' }
]
for (const degisiklik of gecersiz) {
  await assert.rejects(() => tamiOrtakOdemeTokeni({ ...girdi, ...degisiklik, fetchFn: () => { throw new Error('Geçersiz istekte ağa çıkılmamalı') } }))
}
await assert.rejects(() => tamiOrtakOdemeTokeni({ ...girdi, fetchFn: async () => new Response('hata', { status: 503 }) }), /oturumu oluşturulamadı/)
await assert.rejects(() => tamiOrtakOdemeTokeni({ ...girdi, fetchFn: async () => new Response('geçersiz', { status: 200 }) }), /yanıtı okunamadı/)
await assert.rejects(() => tamiOrtakOdemeTokeni({ ...girdi, fetchFn: async () => new Response(JSON.stringify({ oneTimeToken: '" onload="x' })) }), /geçerli bir ödeme oturumu/)
const canli = await tamiOrtakOdemeTokeni({ ...girdi, ortam: 'production', fetchFn })
assert.equal(istek.url, 'https://paymentapi.tami.com.tr/hosted/create-one-time-hosted-token')
assert.equal(new URL(canli.paymentUrl).origin, 'https://portal.tami.com.tr')
console.log('Tami ortak ödeme tokenı güvenlik ve doğrulama testleri başarılı.')
