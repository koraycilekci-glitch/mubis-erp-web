import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { EDEFTER_AYLAR, edefterAktif, edefterAyAraligi, edefterDonemEtiketi, edefterPeriyot } from '../src/utils/edefterGonderim.js'

const menu = readFileSync(new URL('../src/components/AdminSidebar.jsx', import.meta.url), 'utf8')
const rota = '/admin/edefter-gonderim-listesi'
assert.equal(menu.split(rota).length - 1 >= 2, true, 'Menü ve varsayılan personel erişimi tanımlı olmalı')
assert.match(menu, /      \{ to: '\/admin\/edefter-gonderim-listesi', icon: FileCheck, label: 'e-Defter Kontrol' \}/)
assert.doesNotMatch(menu, /^  \{ to: '\/admin\/edefter-gonderim-listesi'/m, 'e-Defter bağımsız menüye taşınmamalı')
const beyanGrubu = menu.slice(menu.indexOf("id: 'beyan-takip'"), menu.indexOf("id: 'beyanname-gonderim'"))
assert.equal(beyanGrubu.includes("      { to: '/admin/edefter-gonderim-listesi'"), true, 'e-Defter Beyan Takip altında kalmalı')

assert.equal(EDEFTER_AYLAR.length, 12)
for (const value of [true, 1, 'true', ' TRUE ']) assert.equal(edefterAktif({ edefter: value }), true)
for (const value of [false, 0, 'false', '1', null]) assert.equal(edefterAktif({ edefter: value }), false)
assert.equal(edefterPeriyot({ edefterPeriod: '3aylik' }), '3aylik')
assert.equal(edefterPeriyot({ edefter_period: 'ÜÇ AYLIK' }), '3aylik')
assert.equal(edefterPeriyot({ edefterPeriod: 'AYLIK' }), 'aylik')
assert.equal(edefterPeriyot({}), 'aylik')
assert.equal(edefterPeriyot({ edefterPeriod: 'bilinmiyor' }), 'belirsiz')
assert.deepEqual(edefterAyAraligi([8, 3, 3]), [3, 4, 5, 6, 7, 8])
assert.deepEqual(edefterAyAraligi([0, 13, '3']), [])
assert.deepEqual(edefterAyAraligi([12]), [12])
assert.equal(edefterDonemEtiketi('3aylik', 1), '1. dönem')
assert.equal(edefterDonemEtiketi('3aylik', 3), '1. dönem')
assert.equal(edefterDonemEtiketi('3aylik', 4), '2. dönem')
assert.equal(edefterDonemEtiketi('3aylik', 12), '4. dönem')
assert.equal(edefterDonemEtiketi('aylik', 12), 'Aylık')
assert.equal(edefterDonemEtiketi('belirsiz', 12), 'Periyot belirsiz')
assert.equal(edefterDonemEtiketi('aylik', 13), '—')
console.log('e-Defter mükellef, periyot ve ay aralığı kontrolleri başarılı.')
