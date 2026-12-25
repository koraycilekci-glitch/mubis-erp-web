import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { eimzaKullanimi, eimzaKullaniminiAyarla } from '../src/utils/musteriYilBilgileri.js'

const original = { lucaBilgileri: { sinifYil: { 2026: '1. Sinif' }, edefterYil: { 2026: true } } }
assert.equal(eimzaKullanimi(original), '')
const kayit = eimzaKullaniminiAyarla(original, 'musavir')
assert.equal(eimzaKullanimi({ luca_bilgileri: JSON.parse(JSON.stringify(kayit)) }), 'musavir')
assert.deepEqual(kayit.sinifYil, original.lucaBilgileri.sinifYil)
assert.deepEqual(kayit.edefterYil, original.lucaBilgileri.edefterYil)
assert.equal(eimzaKullanimi(original), '')
assert.equal(eimzaKullanimi({ lucaBilgileri: eimzaKullaniminiAyarla({ lucaBilgileri: kayit }, 'mukellef') }), 'mukellef')
assert.equal(eimzaKullanimi({ lucaBilgileri: eimzaKullaniminiAyarla({ lucaBilgileri: kayit }, '') }), '')
assert.equal(eimzaKullanimi({ lucaBilgileri: { eimzaKullanimi: 'yanlis' } }), '')

const takip = readFileSync(new URL('../src/pages/AylikBeyanTakip.jsx', import.meta.url), 'utf8')
const secenekler = takip.slice(takip.indexOf('const EDEFTER_DURUM_SECENEKLERI ='), takip.indexOf('// KDV2 otomatik acilma:'))
const { durumlar, normalize } = runInNewContext(`${secenekler}\n;({ durumlar: EDEFTER_DURUM_SECENEKLERI.map(x => x.v), normalize: edefterDurumu })`)
assert.equal(Array.from(durumlar).join(','), 'yapilmadi,eksik,hazir,yuklendi')
for (const durum of ['', null, undefined]) assert.equal(normalize(durum), 'belirlenmedi')
assert.equal(normalize('yapilamadi'), 'yapilmadi')
for (const durum of ['yapilmadi', 'eksik', 'hazir', 'yuklendi']) assert.equal(normalize(durum), durum)
assert.match(takip, /r\.b\.status === edefterDurum/)
const edefterListe = takip.slice(takip.indexOf('const edRows = clients'), takip.indexOf("{viewMode === 'table' && ("))
assert.doesNotMatch(edefterListe, /Berat Yükle|>Dosyalar</)
assert.match(takip, /mType === 'edefter' \? EDEFTER_DURUM_SECENEKLERI/)
assert.match(takip, /edefterDurumu\(client\.beyanDurumlari\?\.\[key\]\)/)
assert.match(takip, /b\.status === 'yuklendi'/)
assert.equal((takip.match(/<EimzaMusavirYildizi client=/g) || []).length, 3)
const detay = readFileSync(new URL('../src/pages/ClientDetail.jsx', import.meta.url), 'utf8')
assert.match(detay, /saveClient\(\{ lucaBilgileri: eimzaKullaniminiAyarla\(client, deger\) \}\)/)
assert.match(detay, /<option value="mukellef">Mükellef<\/option>/)
assert.match(detay, /<option value="musavir">Müşavir<\/option>/)
const kontrol = readFileSync(new URL('../src/pages/EDefterGonderimListesi.jsx', import.meta.url), 'utf8')
assert.match(kontrol, /<EimzaMusavirYildizi client=\{musteri\}/)
const kayitFonksiyonu = kontrol.slice(kontrol.indexOf('  const sonuclariKaliciKaydet ='), kontrol.indexOf('  const sonuclariKaydet ='))
const writes = []
const kayitZinciriRef = { current: Promise.resolve() }
const kayitAnahtari = `1:${new Date().getFullYear()}`
const sonuclarRef = { current: { [kayitAnahtari]: { durum: 'ilk' } } }
const kaydet = runInNewContext(`${kayitFonksiyonu}; sonuclariKaliciKaydet`, {
  kayitZinciriRef, sonuclarRef, SONUC_ANAHTARI: 'test',
  setAppSetting: async (_key, value) => { await new Promise(resolve => setTimeout(resolve, writes.length ? 0 : 20)); writes.push(JSON.parse(value)[kayitAnahtari].durum) }
})
const first = kaydet()
sonuclarRef.current[kayitAnahtari].durum = 'son'
const second = kaydet()
await Promise.all([first, second])
assert.deepEqual(writes, ['ilk', 'son'])
assert.match(kontrol, /await sonuclariKaliciKaydet\(\)[\s\S]*?const aktarim = await beyanTakipeAktar\(true\)/)
console.log('E-imza tercihi, dört e-Defter durumu, kayıt sırası ve liste bağlantıları doğrulandı.')
