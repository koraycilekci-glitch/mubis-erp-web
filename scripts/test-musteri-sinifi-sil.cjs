const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

async function main() {
  const { musteriSinifiYil, sinifYiliniAyarla } = await import('../src/utils/musteriYilBilgileri.js')
  const page = fs.readFileSync('src/pages/ClientDetail.jsx', 'utf8')
  const start = page.indexOf('  const sinifYiliDegistir =')
  const end = page.indexOf('  // E-imza bayraklari', start)
  assert.ok(start >= 0 && end > start)
  const client = { musteriSinifi: '1. Sinif', lucaBilgileri: { sinifYil: { 2026: '1. Sinif', 2027: '2. Sinif' }, diger: 'korunur' } }
  let draft = { ...client }
  const context = {
    client,
    sinifYili: '2026',
    setSinifYili: yil => { context.sinifYili = yil },
    setEditData: update => { draft = update(draft) },
    sinifYiliniAyarla,
    Date: class extends Date { getFullYear() { return 2026 } }
  }
  const { sinifSecildi } = vm.runInNewContext(`${page.slice(start, end)}\n({ sinifSecildi })`, context)
  sinifSecildi('', '2027')
  assert.equal(musteriSinifiYil(draft, 2027), '')
  assert.equal(musteriSinifiYil(draft, 2026), '1. Sinif')
  assert.equal(musteriSinifiYil(draft, 2028), '1. Sinif')
  assert.equal(draft.lucaBilgileri.diger, 'korunur')
  assert.equal(musteriSinifiYil(client, 2027), '2. Sinif')
  const saved = { musteri_sinifi: draft.musteriSinifi, luca_bilgileri: JSON.parse(JSON.stringify(draft.lucaBilgileri)) }
  assert.equal(musteriSinifiYil(saved, 2027), '')
  sinifSecildi('', '2026')
  assert.equal(musteriSinifiYil(draft, 2026), '')
  assert.equal(musteriSinifiYil(draft, 2028), '1. Sinif')
  sinifSecildi('2. Sinif', '2027')
  assert.equal(musteriSinifiYil(draft, 2027), '2. Sinif')
  assert.equal(musteriSinifiYil(draft, 2026), '')
  assert.equal(draft.lucaBilgileri.sinifYil['2028'], undefined)
  sinifSecildi('1. Sinif', '2028')
  assert.equal(draft.lucaBilgileri.sinifYil['2028'], '1. Sinif')
  const tekrarYuklenen = { musteri_sinifi: draft.musteriSinifi, luca_bilgileri: JSON.parse(JSON.stringify(draft.lucaBilgileri)) }
  assert.equal(tekrarYuklenen.luca_bilgileri.sinifYil['2028'], '1. Sinif')
  assert.equal(musteriSinifiYil(tekrarYuklenen, 2026), '')
  console.log('Yıl bazlı sınıf seçimi, silme, kaydetme ve diğer yılları koruma doğrulandı.')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
