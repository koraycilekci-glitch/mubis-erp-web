const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

async function main() {
  const { sinifYilHaritasi } = await import('../src/utils/musteriYilBilgileri.js')
  const page = fs.readFileSync('src/pages/ClientDetail.jsx', 'utf8')
  const start = page.indexOf('function SinifYillariListesi(')
  const end = page.indexOf('  return (', start)
  assert.ok(start >= 0 && end > start)
  const kayitlariGetir = vm.runInNewContext(`${page.slice(start, end)}  return kayitlar\n}\nSinifYillariListesi`, { sinifYilHaritasi })
  const client = { musteriSinifi: '1. Sinif', lucaBilgileri: { sinifYil: { 2027: '2. Sinif', 2026: '1. Sinif' } } }
  assert.deepEqual(JSON.parse(JSON.stringify(kayitlariGetir({ musteri: client }))), [['2026', '1. Sinif'], ['2027', '2. Sinif']])
  assert.deepEqual(JSON.parse(JSON.stringify(kayitlariGetir({ musteri: { musteriSinifi: '1. Sinif' } }))), [])
  const draft = { lucaBilgileri: { sinifYil: { 2028: 'Serbest Meslek', 2026: '1. Sinif', 2027: '' } } }
  assert.deepEqual(JSON.parse(JSON.stringify(kayitlariGetir({ musteri: draft }))), [['2026', '1. Sinif'], ['2028', 'Serbest Meslek']])
  assert.equal((page.match(/<SinifYillariListesi musteri=\{isEditing \? editData : client\} duzenleniyor=\{isEditing\} onSil=\{yil => sinifSecildi\('', yil\)\} \/>/g) || []).length, 2)
  assert.match(page, /onClick=\{\(\) => onSil\(yil\)\}/)
  assert.match(page, /Silme işlemini tamamlamak için Kaydet’e basın/)
  assert.match(page, /kayitlar\.map\(\(\[yil, sinif\]\)/)
  assert.match(page, /Henüz yıl bazında sınıf kaydedilmemiş/)
  console.log('Yıl ve sınıf listesi: sıralama, kayıtlı ve düzenlenen değerler doğrulandı.')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
