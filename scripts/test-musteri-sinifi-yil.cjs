const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

async function main() {
  const { musteriSinifiYil, sinifYiliniAyarla, vergiMukellefTuru } = await import('../src/utils/musteriYilBilgileri.js')
  const page = fs.readFileSync('src/pages/ClientDetail.jsx', 'utf8')
  const start = page.indexOf('  const sinifYiliDegistir =')
  const end = page.indexOf('  // E-imza bayraklari', start)
  assert.ok(start >= 0 && end > start)
  const client = { musteriSinifi: '2. Sinif', taxType: 'Gelir', lucaBilgileri: { sinifYil: { 2026: '2. Sinif' }, diger: 'korunur' } }
  let draft = { ...client }
  const context = {
    client,
    sinifYili: '2026',
    setSinifYili: yil => { context.sinifYili = yil },
    setEditData: update => { draft = update(draft) },
    sinifYiliniAyarla,
    Date: class extends Date { getFullYear() { return 2026 } }
  }
  const { sinifYiliDegistir, sinifSecildi } = vm.runInNewContext(`${page.slice(start, end)}\n({ sinifYiliDegistir, sinifSecildi })`, context)
  sinifYiliDegistir('2027')
  assert.equal(musteriSinifiYil(draft, '2027'), '2. Sinif')
  sinifSecildi('1. Sinif')
  assert.equal(musteriSinifiYil(draft, '2027'), '1. Sinif')
  assert.equal(musteriSinifiYil(draft, '2026'), '2. Sinif')
  assert.equal(draft.musteriSinifi, '2. Sinif')
  sinifYiliDegistir('2026')
  sinifSecildi('Serbest Meslek')
  assert.equal(musteriSinifiYil(draft, '2026'), 'Serbest Meslek')
  assert.equal(musteriSinifiYil(draft, '2027'), '1. Sinif')
  assert.equal(draft.musteriSinifi, 'Serbest Meslek')
  assert.equal(draft.lucaBilgileri.diger, 'korunur')
  const saved = { musteri_sinifi: draft.musteriSinifi, luca_bilgileri: JSON.parse(JSON.stringify(draft.lucaBilgileri)), tax_type: 'Gelir' }
  assert.equal(musteriSinifiYil(saved, 2026), 'Serbest Meslek')
  assert.equal(musteriSinifiYil(saved, 2027), '1. Sinif')
  assert.equal(vergiMukellefTuru(saved, 2027), 'gelir')
  assert.equal((page.match(/value=\{sinifYilHaritasi\(editData\)\[sinifYili\]/g) || []).length, 2)
  assert.match(page, /setEditData\(\{ \.\.\.client \}\); setIsEditing\(true\)/)
  const beyan = fs.readFileSync('src/pages/BeyanHazirlama.jsx', 'utf8')
  assert.match(beyan, /\[isletmeMusterileri, secilen\]/)
  assert.match(beyan, /musteriSinifiYil\(c, yil\)/)
  console.log('Müşteri sınıfı: yıl değiştirme, ayrı kayıtlar, kaydetme ve yıl bazlı kriterler başarılı.')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
