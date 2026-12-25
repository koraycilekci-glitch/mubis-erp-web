import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { ODEME_TEST_MESAJI, odemeGonderimAdresleri, odemeGonderimKuyrugunuCalistir } from '../src/utils/odemeGonderimKuyrugu.js'

assert.equal(ODEME_TEST_MESAJI, 'MUBİS test mesajı - lütfen dikkate almayın')
assert.deepEqual(odemeGonderimAdresleri({ phone: '05321234567', whatsappOptOut: true }, 'whatsapp'), [])
assert.deepEqual(odemeGonderimAdresleri({ phoneNumbers: [{ phone: '05321234567', isWhatsapp: true }] }, 'whatsapp'), ['05321234567'])
assert.deepEqual(odemeGonderimAdresleri({ email: 'a@example.com', emails: [{ email: 'a@example.com' }, { email: 'b@example.com' }] }, 'email'), ['a@example.com', 'b@example.com'])

async function checkQueue(otomatik, durdurAfter) {
  const liste = ['bir', 'iki', 'üç'].map(name => ({ name, durum: 'bekliyor' }))
  const sent = []
  let stop = false
  await odemeGonderimKuyrugunuCalistir({ liste, otomatik, durduruldu: () => stop, durumGuncelle: (index, patch) => Object.assign(liste[index], patch), gonder: async item => {
    sent.push(item.name)
    if (sent.length === durdurAfter) stop = true
    return { durum: 'gonderildi' }
  } })
  return { liste, sent }
}
assert.deepEqual((await checkQueue(false, 0)).sent, ['bir'])
assert.deepEqual((await checkQueue(true, 0)).sent, ['bir', 'iki', 'üç'])
const stopped = await checkQueue(true, 1)
assert.deepEqual(stopped.sent, ['bir'])
assert.equal(stopped.liste[1].durum, 'bekliyor')

const page = readFileSync(new URL('../src/pages/OdemeTakip.jsx', import.meta.url), 'utf8')
const start = page.indexOf('  const kuyrukMesajiGonder =')
const end = page.indexOf('  const kuyruguBaslat =', start)
assert.ok(start >= 0 && end > start)
const calls = []
let client = { phone: '05321234567', email: 'a@example.com' }
let stop = false
const mocks = {
  ODEME_TEST_MESAJI, odemeGonderimAdresleri,
  getClient: async () => client,
  buildDebtPayload: async () => { calls.push('borc'); return { message: 'borç' } },
  getSettings: async () => ({}),
  getWhatsAppChannel: () => 'api',
  sendShareDocumentsViaWhatsApp: async data => { calls.push(data); return { ok: true } },
  sendEmail: async data => { calls.push(data) },
  logWhatsAppWebSend: async () => {}
}
const gonder = runInNewContext(`${page.slice(start, end)}\nkuyrukMesajiGonder`, mocks)
const item = { clientId: 1, clientName: 'Müşteri' }
assert.equal((await gonder(item, () => stop, 'test', 'whatsapp')).durum, 'gonderildi')
assert.equal(calls[0].message, ODEME_TEST_MESAJI)
assert.equal(calls[0].fallbackOnHelperFailure, false)
assert.equal(calls.includes('borc'), false)
calls.length = 0
client = { ...client, whatsappOptOut: true }
assert.equal((await gonder(item, () => stop, 'test', 'whatsapp')).durum, 'atlandi')
assert.equal(calls.length, 0)
client = { email: 'a@example.com', emails: [{ email: 'b@example.com' }] }
assert.equal((await gonder(item, () => stop, 'test', 'email')).durum, 'gonderildi')
assert.equal(calls.length, 2)
assert.ok(calls.every(call => call.message === ODEME_TEST_MESAJI && call.fallbackOnHelperFailure === false))
calls.length = 0
stop = true
assert.equal((await gonder(item, () => stop, 'test', 'email')).durum, 'bekliyor')
assert.equal(calls.length, 0)
assert.match(page, /Otomatik gönder/)
assert.match(page, /kuyruguDurdur/)
console.log('Gönderim sırası, durdurma, test mesajı ve izin kontrolleri başarılı.')
