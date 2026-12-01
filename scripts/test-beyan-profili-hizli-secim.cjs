const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

async function main() {
const { sgkBeyanTipleri, sgkProfiliniNormalizeEt } = await import('../src/utils/sgkIsyerleri.js')
const source = fs.readFileSync('src/pages/ClientBeyanProfile.jsx', 'utf8')
const helpers = source.slice(source.indexOf('const UC_AYLIK_DONEM_AYLARI'), source.indexOf('export default function')).replaceAll('export function', 'function')
const generatorStart = source.indexOf('const generateDefaultProfile = useCallback(')
const generatorEnd = source.indexOf('\n  }, [])', generatorStart) + '\n  }'.length
const generator = source.slice(generatorStart, generatorEnd).replace('useCallback((clientData)', '(clientData)')
const generatorTipleri = generator
const generatorIcerik = generator
const { beyanSatiriOlustur, beyanTopluSecim, generateDefaultProfile, HIZLI_BEYAN_SECENEKLERI } = vm.runInNewContext(
  `${helpers}\n${generatorIcerik}\n({ beyanSatiriOlustur, beyanTopluSecim, generateDefaultProfile, HIZLI_BEYAN_SECENEKLERI })`,
  { sgkBeyanTipleri, sgkProfiliniNormalizeEt }
)

const profile = generateDefaultProfile({ type: 'company', taxType: 'Kurumlar Vergisi' })
assert.equal(beyanTopluSecim(profile.kdv2), 'yok')
assert.equal(beyanTopluSecim(profile.muhtasar), '3aylik')
assert.equal(beyanTopluSecim(profile.sgk), 'yok')
assert.equal(Object.values(profile.muhtasar).filter(month => month.active).length, 4)
for (const month of [2, 5, 8, 11]) {
  assert.equal(JSON.stringify(profile.muhtasar[month]), JSON.stringify({ period: '3aylik', active: true }))
}
for (const month of [0, 1, 3, 4, 6, 7, 9, 10]) {
  assert.equal(JSON.stringify(profile.muhtasar[month]), JSON.stringify({ period: 'yok', active: false }))
}
assert.equal(Object.values(beyanSatiriOlustur('aylik')).filter(month => month.active).length, 12)
assert.equal(Object.values(beyanSatiriOlustur('yok')).filter(month => month.active).length, 0)
assert.equal(beyanTopluSecim(beyanSatiriOlustur('aylik')), 'aylik')
assert.equal(beyanTopluSecim(beyanSatiriOlustur('3aylik')), '3aylik')
assert.equal(beyanTopluSecim(beyanSatiriOlustur('yok')), 'yok')
const eskiPasifSatir = beyanSatiriOlustur('aylik')
Object.values(eskiPasifSatir).forEach(month => { month.active = false })
assert.equal(beyanTopluSecim(eskiPasifSatir), 'yok')

const karisik = beyanSatiriOlustur('yok')
karisik[0] = { period: 'aylik', active: true }
assert.equal(beyanTopluSecim(karisik), '')
assert.equal(HIZLI_BEYAN_SECENEKLERI.map(secenek => secenek.id).join(','), 'kdv2,muhtasar,sgk')
assert.equal(HIZLI_BEYAN_SECENEKLERI[0].options.map(option => option.label).join(','), 'Var,Yok')
assert.equal(HIZLI_BEYAN_SECENEKLERI[1].options.map(option => option.label).join(','), 'Aylık,3 Aylık,Yok')
assert.equal(HIZLI_BEYAN_SECENEKLERI[2].options.map(option => option.label).join(','), 'Var,Yok')
assert.match(source, /handleBulkPeriodChange\(secenek\.id, event\.target\.value\)/)
assert.match(source, /idler\.forEach\(id => \{ yeni\[id\] = beyanSatiriOlustur\(period\) \}\)/)
assert.match(generatorTipleri, /sgkBeyanTipleri\(clientData \|\| \{\}\)/)
console.log('Beyan profili varsayılanları, hızlı seçimler ve ay dağılımları doğrulandı.')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
