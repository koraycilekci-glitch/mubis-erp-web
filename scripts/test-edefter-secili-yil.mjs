import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { edefterAktif, edefterPeriyot } from '../src/utils/edefterGonderim.js'
import { musteriSinifiYil } from '../src/utils/musteriYilBilgileri.js'

const musteri = {
  musteriSinifi: '1. Sinif',
  edefter: true,
  edefterPeriod: 'aylik',
  lucaBilgileri: {
    sinifYil: { 2026: '1. Sinif', 2027: '2. Sinif' },
    edefterYil: { 2026: true, 2027: false },
    edefterPeriodYil: { 2026: '3aylik', 2027: 'aylik' }
  }
}
assert.equal(musteriSinifiYil(musteri, 2026), '1. Sinif')
assert.equal(musteriSinifiYil(musteri, 2027), '2. Sinif')
assert.equal(edefterAktif(musteri, 2026), true)
assert.equal(edefterAktif(musteri, 2027), false)
assert.equal(edefterPeriyot(musteri, 2026), '3aylik')
assert.equal(edefterPeriyot(musteri, 2027), 'aylik')
assert.equal(edefterAktif({ ...musteri, lucaBilgileri: { ...musteri.lucaBilgileri, edefterYil: { 2027: true } } }, 2027), true)
assert.equal(edefterAktif({ edefter: true }, 2026), true)
assert.equal(edefterPeriyot({ edefter_period: '3aylik' }, 2026), '3aylik')
assert.equal(edefterPeriyot({ luca_bilgileri: { edefterPeriodYil: { 2026: 'bilinmiyor' } } }, 2026), 'belirsiz')

const page = readFileSync(new URL('../src/pages/EDefterGonderimListesi.jsx', import.meta.url), 'utf8')
assert.match(page, /edefterAktif\(musteri, yil\)/)
assert.equal((page.match(/edefterPeriyot\(musteri, yil\)/g) || []).length, 2)
assert.match(page, /setYil\(Number\(olay\.target\.value\)\); setSecim\(new Set\(\)\)/)
console.log('e-Defter: seçili yılın aktiflik ve periyot bilgileri doğrulandı.')
