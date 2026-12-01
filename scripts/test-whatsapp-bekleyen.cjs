const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const serviceSource = fs.readFileSync('src/services/whatsappService.js', 'utf8').replace(/\r\n/g, '\n')
const serviceFunction = serviceSource.slice(serviceSource.indexOf('export async function sendShareDocumentsViaWhatsApp'), serviceSource.indexOf('/**\n * Onayli mesaj sablonu'))
  .replace('export async function', 'async function')

async function testService() {
  const calls = []
  let response = { ok: true, json: async () => ({ messages: [{ id: 'test-id' }] }) }
  const context = {
    getWhatsAppChannel: settings => settings.channel,
    getWhatsAppConfig: () => ({ phoneNumberId: 'test', accessToken: 'test' }),
    normalizePhone: phone => phone,
    getWhatsAppApiUrl: () => 'https://example.test/messages',
    fetch: async (url, options) => { calls.push(JSON.parse(options.body)); return response },
    gibYardimciIs: async () => ({ ok: false, reason: 'uygulama yok' }),
    openWhatsAppWeb: async () => ({ ok: true })
  }
  const send = vm.runInNewContext(serviceFunction + '\nsendShareDocumentsViaWhatsApp', context)
  await send({ phone: '905000000000', message: 'ödeme bağlantısı', settings: { channel: 'api' } })
  assert.equal(calls.length, 1)
  assert.equal(calls[0].type, 'text')
  assert.equal(calls[0].text.body, 'ödeme bağlantısı')
  response = { ok: false, json: async () => ({ error: { message: 'Mesaj reddedildi' } }) }
  await assert.rejects(send({ phone: '905000000000', message: 'ödeme', settings: { channel: 'api' } }), /Mesaj reddedildi/)
  response = { ok: true, json: async () => ({}) }
  await assert.rejects(send({ phone: '905000000000', message: 'ödeme', settings: { channel: 'api' } }), /doğrulamadı/)
  await assert.rejects(send({ phone: '905000000000', message: 'ödeme', settings: { channel: 'masaustu' } }), /uygulama yok/)
}

async function testPartialResults() {
  const source = fs.readFileSync('src/pages/MusteriBorcDokumu.jsx', 'utf8')
  const start = source.indexOf('  const kanalGonder = async')
  const end = source.indexOf('\n  const kanalEtiket', start)
  assert.ok(start >= 0 && end > start)
  const calls = []
  const context = {
    telefonlar: () => ['bir', 'iki'],
    epostalar: () => ['test@example.test'],
    openWhatsAppWeb: async ({ phone }) => { calls.push(phone); return phone === 'bir' ? { ok: true } : { ok: false, not: 'QR hatası' } },
    sendEmail: async () => {},
    musteriAdi: () => 'Test',
    bugunTR: () => '01.01.2026'
  }
  const send = vm.runInNewContext(source.slice(start, end) + '\nkanalGonder', context)
  const result = await send('ikisi', {}, 'borç')
  assert.equal(result.kismi, true)
  assert.match(result.ozet, /bir: işlem başlatıldı/)
  assert.match(result.ozet, /iki: QR hatası/)
  assert.match(result.ozet, /e-posta test@example.test: gönderildi/)
  assert.match(result.ozet, /Tekrar göndermeden/)
  calls.length = 0
  const optedOut = await send('ikisi', { whatsappOptOut: true }, 'borç')
  assert.equal(calls.length, 0)
  assert.equal(optedOut.kismi, true)
}

Promise.all([testService(), testPartialResults()]).then(() => console.log('WhatsApp API ve kısmi gönderim kontrolleri başarılı.')).catch(error => { console.error(error); process.exitCode = 1 })
