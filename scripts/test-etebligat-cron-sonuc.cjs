const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const source = fs.readFileSync('gib-yardimci-sunucu/index.js', 'utf8').replace(/\r\n/g, '\n')
const start = source.indexOf('function etebligatCronSonucuDogrula(')
const end = source.indexOf('\nvar etebligatCronCalisiyor', start)
assert.ok(start >= 0 && end > start)
const context = vm.createContext({})
vm.runInContext(source.slice(start, end), context)
const validate = context.etebligatCronSonucuDogrula

const empty = { girisOk: true, toplam: 0, tebligatlar: [], bosKanit: true, sayac: { baslangic: 0, bitis: 0, toplam: 0 } }
const full = { girisOk: true, toplam: 1, tebligatlar: [{ belgeNo: 'test' }], sayac: { baslangic: 1, bitis: 1, toplam: 1 } }
assert.equal(validate(empty), true)
assert.equal(validate(full), true)
assert.equal(validate(null), false)
assert.equal(validate({ ...empty, girisOk: false }), false)
assert.equal(validate({ ...empty, bosKanit: false }), false)
assert.equal(validate({ ...empty, sayac: null }), false)
assert.equal(validate({ ...full, toplam: 2 }), false)
assert.equal(validate({ ...full, sayac: { baslangic: 1, bitis: 1, toplam: 2 } }), false)
assert.equal(validate({ ...full, uyari: 'liste eksik' }), false)
assert.equal(validate({ ...full, tebligatlar: [{}] }), false)
assert.equal(validate({ ...full, tebligatlar: null }), false)
console.log('e-Tebligat cron sonuç doğrulama testleri geçti')
