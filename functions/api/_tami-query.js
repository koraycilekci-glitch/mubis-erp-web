import { yetkiBasligi } from './_tami.js'

const ADRESLER = {
  sandbox: 'https://sandbox-paymentapi.tami.com.tr/api/v0/payment/orderQuery',
  production: 'https://paymentapi.tami.com.tr/api/v0/payment/orderQuery'
}
const encoder = new TextEncoder()
const decoder = new TextDecoder()

function base64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_')
}

function cozumle(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) throw new Error('Geçersiz Tami tokenı.')
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4))
  const result = Uint8Array.from(binary, character => character.charCodeAt(0))
  if (base64url(result) !== value) throw new Error('Geçersiz Tami tokenı.')
  return result
}

function json64(value) {
  return base64url(encoder.encode(JSON.stringify(value)))
}

function oku(value) {
  return JSON.parse(decoder.decode(cozumle(value)))
}

async function anahtarlar(k) {
  const bytes = cozumle(k)
  if (bytes.length < 32) throw new Error('Tami imza anahtarı geçersiz.')
  const hmac = await crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-512' }, false, ['sign', 'verify'])
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const aes = await crypto.subtle.importKey('raw', digest, 'AES-GCM', false, ['encrypt'])
  return { hmac, aes }
}

async function istekTokeni({ merchantNumber, terminalNumber, kid, anahtarlar, body }) {
  const now = Math.floor(Date.now() / 1000)
  const header = json64({ alg: 'HS512', kid, typ: 'JWT' })
  const payload = json64({ iss: `${merchantNumber}:${terminalNumber}`, aud: 'tami', jti: crypto.randomUUID(), iat: now, nbf: now, exp: now + 600, 'tami:body': body, 'tami:apiVersion': 'v4' })
  const unsigned = `${header}.${payload}`
  const signature = await crypto.subtle.sign('HMAC', anahtarlar.hmac, encoder.encode(unsigned))
  const jws = `${unsigned}.${base64url(new Uint8Array(signature))}`
  const protectedHeader = json64({ alg: 'dir', enc: 'A256GCM', cty: 'JWT' })
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(protectedHeader), tagLength: 128 }, anahtarlar.aes, encoder.encode(jws)))
  return `${protectedHeader}..${base64url(iv)}.${base64url(encrypted.slice(0, -16))}.${base64url(encrypted.slice(-16))}`
}

async function yanitiDogrula(token, anahtar, merchantNumber, terminalNumber) {
  if (typeof token !== 'string' || token.length > 100000) throw new Error('Tami imzalı yanıtı eksik.')
  const parts = token.split('.')
  if (parts.length !== 3) throw new Error('Tami imzalı yanıtı geçersiz.')
  let header, claims, signature
  try {
    header = oku(parts[0])
    claims = oku(parts[1])
    signature = cozumle(parts[2])
  } catch {
    throw new Error('Tami imzalı yanıtı geçersiz.')
  }
  if (header?.alg !== 'HS512' || header.crit || !await crypto.subtle.verify('HMAC', anahtar, signature, encoder.encode(`${parts[0]}.${parts[1]}`))) {
    throw new Error('Tami yanıt imzası doğrulanamadı.')
  }
  const now = Math.floor(Date.now() / 1000)
  if (claims?.iss !== 'tami' || claims.aud !== `${merchantNumber}:${terminalNumber}` || claims['tami:apiVersion'] !== 'v4' ||
      !Number.isInteger(claims.iat) || claims.iat > now + 60 || !Number.isInteger(claims.exp) || claims.exp <= now ||
      (claims.nbf != null && (!Number.isInteger(claims.nbf) || claims.nbf > now + 60)) ||
      !claims['tami:body'] || typeof claims['tami:body'] !== 'object' || Array.isArray(claims['tami:body'])) {
    throw new Error('Tami yanıt bilgileri doğrulanamadı.')
  }
  return claims['tami:body']
}

export async function tamiIslemSorgula({ ortam, merchantNumber, terminalNumber, secretKey, kid, k, orderId, expectedAmount, fetchFn = fetch }) {
  const url = Object.hasOwn(ADRESLER, ortam) ? ADRESLER[ortam] : null
  if (!url || !/^\d+$/.test(String(merchantNumber || '')) || !/^\d+$/.test(String(terminalNumber || '')) ||
      typeof secretKey !== 'string' || !secretKey.trim() || typeof kid !== 'string' || !kid.trim() ||
      typeof orderId !== 'string' || !/^[A-Za-z0-9](?:[A-Za-z0-9_-]{0,34}[A-Za-z0-9])$/.test(orderId) || /[-_]{2}/.test(orderId) ||
      typeof expectedAmount !== 'number' || !Number.isFinite(expectedAmount) || expectedAmount <= 0 ||
      !Number.isSafeInteger(Math.round(expectedAmount * 100)) || Math.abs(expectedAmount * 100 - Math.round(expectedAmount * 100)) > 1e-7) {
    throw new Error('Tami sorgu bilgileri geçersiz.')
  }
  const keys = await anahtarlar(k)
  const correlationId = crypto.randomUUID()
  const body = { orderId, isTransactionDetail: true }
  const signedRequest = await istekTokeni({ merchantNumber, terminalNumber, kid, anahtarlar: keys, body })
  const response = await fetchFn(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'PG-Api-Version': 'v4', 'PG-Auth-Token': await yetkiBasligi(merchantNumber, terminalNumber, secretKey), correlationId },
    body: JSON.stringify({ signedRequest }),
    signal: AbortSignal.timeout(15000)
  })
  if (!response.ok) throw new Error('Tami işlem sorgusu tamamlanamadı.')
  let json
  try { json = await response.json() } catch { throw new Error('Tami işlem sorgusu yanıtı okunamadı.') }
  const result = await yanitiDogrula(json?.signedResponse, keys.hmac, merchantNumber, terminalNumber)
  if (result.success !== true || result.correlationId !== correlationId || !Array.isArray(result.content) || result.content.length !== 1 || result.content[0]?.orderId !== orderId) {
    throw new Error('Tami işlem sonucu doğrulanamadı.')
  }
  const record = result.content[0]
  if (record.currency !== 'TRY' || typeof record.amount !== 'number' || !Number.isFinite(record.amount) ||
      Math.abs(record.amount * 100 - Math.round(record.amount * 100)) > 1e-7 || Math.round(record.amount * 100) !== Math.round(expectedAmount * 100)) {
    throw new Error('Tami işlem tutarı veya para birimi eşleşmedi.')
  }
  return { orderId, status: record.orderStatus === 'AUTH' && record.paymentStatus === 'SUCCESS' ? 'dogrulandi' : 'incelenmeli', orderStatus: record.orderStatus, paymentStatus: record.paymentStatus }
}
