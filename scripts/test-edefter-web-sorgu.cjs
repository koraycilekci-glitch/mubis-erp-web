const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const cagrilar = []
let sonucSayisi = 0
const modul = { exports: {} }
const kaynak = `${fs.readFileSync('src/services/edefterSorguService.js', 'utf8')
  .replace("import { supabase } from '../lib/supabase'", '')
  .replace(/export async function/g, 'async function')}\nmodule.exports = { edefterSorgusuBaslat, edefterSorgusuBekle, edefterSorgusuDurdur }`
const context = {
  module: modul,
  exports: modul.exports,
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'temsili-oturum' } } }) } },
  fetch: async (url, secenekler = {}) => {
    cagrilar.push({ url, secenekler })
    if (url === '/api/yardimci/is') return { ok: true, text: async () => JSON.stringify({ success: true, isId: 'is_temsili' }) }
    if (url.startsWith('/api/yardimci/is-sonuc')) {
      sonucSayisi += 1
      return { ok: true, text: async () => JSON.stringify(sonucSayisi === 1 ? { success: true, durum: 'calisiyor', adim: 'paket-sorgusu', yuzde: 40 } : { success: true, durum: 'bitti', musteriId: 7, sonuclar: [] }) }
    }
    if (url === '/api/yardimci/is-durdur') return { ok: true, text: async () => JSON.stringify({ success: true }) }
    throw new Error('Beklenmeyen istek')
  },
  setTimeout: fn => { fn(); return 1 },
}
vm.runInNewContext(kaynak, context)

async function main() {
  const isId = await modul.exports.edefterSorgusuBaslat({ musteri: { id: 7 }, yil: 2026, aylar: [1] })
  assert.equal(isId, 'is_temsili')
  const baslatma = JSON.parse(cagrilar[0].secenekler.body)
  assert.equal(baslatma.is, 'edefter-sorgula')
  assert.equal(baslatma.asenkron, true)
  assert.equal(cagrilar[0].secenekler.headers.Authorization, 'Bearer temsili-oturum')
  const ilerlemeler = []
  const sonuc = await modul.exports.edefterSorgusuBekle(isId, { ilerleme: durum => ilerlemeler.push(durum.adim) })
  assert.equal(sonuc.musteriId, 7)
  assert.deepEqual(ilerlemeler, ['paket-sorgusu'])
  await modul.exports.edefterSorgusuDurdur()
  assert.equal(cagrilar.at(-1).url, '/api/yardimci/is-durdur')
  console.log('e-Defter web iş başlatma, ilerleme, sonuç ve durdurma kontrolleri başarılı.')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
