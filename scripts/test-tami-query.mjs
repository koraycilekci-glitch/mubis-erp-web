import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import { tamiIslemSorgula } from '../functions/api/_tami-query.js'

globalThis.crypto ||= webcrypto
const keyBytes = new Uint8Array(64).fill(42)
const keyText = Buffer.from(keyBytes).toString('base64url')
const input = { ortam: 'sandbox', merchantNumber: '12345', terminalNumber: '67890', secretKey: 'test-only', kid: 'test-key', k: keyText, orderId: 'order-123', expectedAmount: 100.25 }
const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
const hmac = await crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-512' }, false, ['sign', 'verify'])
const aes = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', keyBytes), 'AES-GCM', false, ['decrypt'])

async function mockFetch(url, request, modify = {}) {
  assert.equal(url, 'https://sandbox-paymentapi.tami.com.tr/api/v0/payment/orderQuery')
  assert.equal(request.headers['PG-Api-Version'], 'v4')
  const token = JSON.parse(request.body).signedRequest.split('.')
  assert.equal(token.length, 5)
  assert.equal(token[1], '')
  const ciphertext = Buffer.concat([Buffer.from(token[3], 'base64url'), Buffer.from(token[4], 'base64url')])
  const plaintext = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(token[2], 'base64url'), additionalData: new TextEncoder().encode(token[0]) }, aes, ciphertext)
  const [header, payload, signature] = new TextDecoder().decode(plaintext).split('.')
  assert.equal(await crypto.subtle.verify('HMAC', hmac, Buffer.from(signature, 'base64url'), new TextEncoder().encode(`${header}.${payload}`)), true)
  const claims = JSON.parse(Buffer.from(payload, 'base64url'))
  assert.equal(claims.iss, '12345:67890')
  assert.deepEqual(claims['tami:body'], { orderId: 'order-123', isTransactionDetail: true })
  const now = Math.floor(Date.now() / 1000)
  const result = { success: true, correlationId: request.headers.correlationId, content: [{ orderId: input.orderId, amount: input.expectedAmount, currency: 'TRY', orderStatus: 'AUTH', paymentStatus: 'SUCCESS', ...modify.record }], ...modify.body }
  const resultClaims = { iss: 'tami', aud: '12345:67890', iat: now, exp: now + 600, 'tami:apiVersion': 'v4', 'tami:body': result, ...modify.claims }
  const signed = `${encode({ alg: 'HS512', typ: 'JWT' })}.${encode(resultClaims)}`
  const resultSignature = Buffer.from(await crypto.subtle.sign('HMAC', hmac, new TextEncoder().encode(signed))).toString('base64url')
  return new Response(JSON.stringify({ signedResponse: `${signed}.${modify.badSignature ? Buffer.alloc(64).toString('base64url') : resultSignature}` }))
}

const call = modify => tamiIslemSorgula({ ...input, fetchFn: (url, request) => mockFetch(url, request, modify) })
assert.equal((await call()).status, 'dogrulandi')
assert.equal((await call({ record: { orderStatus: 'PRE_AUTH' } })).status, 'incelenmeli')
assert.equal((await call({ record: { paymentStatus: 'FAIL' } })).status, 'incelenmeli')
await assert.rejects(call({ badSignature: true }), /imzası/)
await assert.rejects(call({ claims: { aud: 'other' } }), /doğrulanamadı/)
await assert.rejects(call({ claims: { exp: 1 } }), /doğrulanamadı/)
await assert.rejects(call({ body: { correlationId: 'other' } }), /doğrulanamadı/)
await assert.rejects(call({ body: { success: false } }), /doğrulanamadı/)
await assert.rejects(call({ record: { orderId: 'other' } }), /doğrulanamadı/)
await assert.rejects(call({ record: { amount: 100.24 } }), /eşleşmedi/)
await assert.rejects(call({ record: { currency: 'USD' } }), /eşleşmedi/)
await assert.rejects(tamiIslemSorgula({ ...input, orderId: 'bad--id', fetchFn: () => { throw new Error('Ağa çıkılmamalı') } }), /geçersiz/)
await assert.rejects(tamiIslemSorgula({ ...input, fetchFn: async () => new Response(JSON.stringify({ success: true, content: [] })) }), /imzalı yanıtı/)
console.log('Tami işlem sorgusu imza, şifreleme ve işlem doğrulama testleri başarılı.')
