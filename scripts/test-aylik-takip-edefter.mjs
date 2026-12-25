import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { edefterAktifYil, edefterPeriyotYil, vergiMukellefTuru } from '../src/utils/musteriYilBilgileri.js'
import { beyanDonemiKapandi, beyanDonemiAcilmadi, yillikBeyanTekAyi } from '../src/utils/beyanKapanis.js'
import { getFormattedBeyanDeadline } from '../src/utils/dateUtils.js'

const page = readFileSync(new URL('../src/pages/AylikBeyanTakip.jsx', import.meta.url), 'utf8')
const start = page.indexOf('  const generateMonthlyBeyanlar =')
const end = page.indexOf('  const getBeyanSummary =', start)
assert.ok(start >= 0 && end > start)
const edefterDurumu = runInNewContext(`${page.slice(page.indexOf('const edefterDurumu ='), page.indexOf('// KDV2 otomatik acilma:'))}; edefterDurumu`)
const generate = (client, year, month) => runInNewContext(`${page.slice(start, end)}\ngenerateMonthlyBeyanlar(client)`, {
  client, selectedYear: year, selectedMonth: month, edefterAktifYil, edefterPeriyotYil, vergiMukellefTuru, edefterDurumu,
  beyanDonemiKapandi, beyanDonemiAcilmadi, yillikBeyanTekAyi,
  sgkBeyanTipleri: () => [], kdv2FaturaRef: { current: new Map() },
  getMonthName: value => String(value), getFormattedBeyanDeadline, getFormattedSgkOdemeGunu: () => ''
}).filter(item => item.type === 'edefter')

const quarterly = Object.fromEntries(Array.from({ length: 12 }, (_, month) => [month, { active: [2, 5, 8, 11].includes(month), period: [2, 5, 8, 11].includes(month) ? '3aylik' : 'yok' }]))
const client = { id: 1, type: 'individual', edefter: true, edefterPeriod: '3aylik', beyanProfile: { edefter: quarterly }, openDate: '2025-06-20' }
for (const [month, quarterStart] of [[4, 0], [7, 3], [10, 6]]) {
  const result = generate(client, 2026, month)
  assert.equal(result.length, 3)
  assert.deepEqual(Array.from(result, item => item.belongYear), [2026, 2026, 2026])
  assert.deepEqual(Array.from(result, item => item.belongMonths[0]), [quarterStart, quarterStart + 1, quarterStart + 2])
  assert.equal(new Set(result.map(item => item.id)).size, 3)
}
assert.equal(generate(client, 2026, 9).length, 0)
assert.equal(generate(client, 2027, 2)[0].belongYear, 2026)
assert.equal(generate({ ...client, edefter: false }, 2026, 10).length, 0)
assert.equal(generate({ ...client, beyanProfile: { edefter: { ...quarterly, 8: { active: false, period: 'yok' } } } }, 2026, 10).length, 0)
const yearSpecific = { ...client, lucaBilgileri: { edefterYil: { 2026: true, 2027: false }, edefterPeriodYil: { 2026: '3aylik', 2027: 'aylik' } } }
assert.equal(generate(yearSpecific, 2027, 2)[0].belongYear, 2026)
assert.equal(generate(yearSpecific, 2027, 10).length, 0)
const monthly = { id: 2, type: 'individual', edefter: true, edefterPeriod: 'aylik', beyanProfile: { edefter: { 7: { active: true, period: 'aylik' }, 10: { active: false, period: 'yok' } } } }
assert.equal(generate(monthly, 2026, 10)[0].belongMonths[0], 7)
assert.equal(generate(monthly, 2026, 10)[0].status, 'belirlenmedi')
for (const status of ['yapilmadi', 'eksik', 'hazir', 'yuklendi']) {
  assert.equal(generate({ ...monthly, beyanDurumlari: { '2026_7_edefter': status } }, 2026, 10)[0].status, status)
}
const quarterStatuses = generate({ ...client, beyanDurumlari: { '2026_7_edefter': 'yuklendi' } }, 2026, 10)
assert.deepEqual(Array.from(quarterStatuses, item => item.status), ['belirlenmedi', 'yuklendi', 'belirlenmedi'])
assert.equal(generate({ ...monthly, beyanProfile: { edefter: { 7: { active: false, period: 'yok' } } } }, 2026, 10).length, 0)
assert.ok(generate(monthly, 2026, 9)[0].deadline.startsWith('2026-11-'))
assert.ok(generate(client, 2026, 10).every(item => item.deadline.startsWith('2026-12-')))
assert.ok(generate(client, 2026, 7).every(item => item.deadline.startsWith('2026-09-')))
console.log('e-Defter aylık ve üç aylık dönem, yıl ve profil kontrolleri başarılı.')
