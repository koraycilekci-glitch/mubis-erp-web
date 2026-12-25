const assert = require('node:assert/strict')
const { createRequire } = require('node:module')
const AdmZip = createRequire(require.resolve('../gib-yardimci-sunucu/luca-fatura-sayfalama'))('adm-zip')
const { arsiviDogrula, sayfalariIndir } = require('../gib-yardimci-sunucu/luca-fatura-sayfalama')

const uuidA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
const uuidB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
const uuidC = 'cccccccc-cccc-cccc-cccc-cccccccccccc'
const xml = (no, uuid) => `<Invoice><ID>${no}</ID><UUID>${uuid}</UUID></Invoice>`
const archive = new AdmZip()
archive.addFile('first.xml', Buffer.from(xml('A', uuidA)))
archive.addFile('second.xml', Buffer.from(xml('B', uuidC)))
archive.addFile('third.xml', Buffer.from(xml('OTHER', uuidB)))
archive.addFile('ignored.txt', Buffer.from('test'))
const records = [
  { no: 'A', ettn: `${uuidA}#1234567890` },
  { no: 'B', ettn: uuidB },
  { no: 'C', ettn: uuidC },
  { no: 'D', ettn: '' }
]
let failure
try { arsiviDogrula(archive.toBuffer(), records) } catch (error) { failure = error }
assert.equal(failure?.code, 'LUCA_ARCHIVE_INCOMPLETE')
assert.deepEqual(failure.tani, { dosya: 4, xml: 3, aday: 3, numaraUyusmazligi: 1, uuidUyusmazligi: 1, adayBulunamadi: 1 })
assert.equal(arsiviDogrula(archive.toBuffer(), [records[0]]), true)
assert.doesNotMatch(JSON.stringify(failure.tani), new RegExp(`${uuidA}|${uuidB}|${uuidC}|OTHER`))

;(async () => {
  const logs = []
  const record = { no: 'PRIVATE', ettn: uuidA, key: 'PRIVATE', durum: 'Onaylandı' }
  const page = { identities: [record.key], records: [record], pager: { nextKnown: true, hasNext: false, hasPrevious: false, pageNumber: 1 }, total: 1 }
  await assert.rejects(sayfalariIndir({
    frame: { evaluate: async (expression, options = {}) => typeof expression === 'string' ? expression.includes('"action":"verify"') ? { hazir: true, adet: 1 } : { hazir: false } : options.eylem === 'sec' ? { secili: 1 } : page },
    menu: 'gib_efatura_alis', bas: '01/11/2026', bit: '30/11/2026',
    indir: async () => { throw failure }, log: line => logs.push(line), iptal: () => {}
  }), error => error.code === 'LUCA_INVOICES_INCOMPLETE')
  const diagnosis = logs.find(line => line.startsWith('Luca arşiv tanısı:'))
  assert.ok(diagnosis)
  assert.doesNotMatch(diagnosis, /PRIVATE|aaaaaaaa|bbbbbbbb|cccccccc|OTHER/)
  console.log('PASS: arşiv tanısı kimlik içermeyen sayımlar sunar ve eksik belgeyi reddeder.')
})().catch(error => { console.error(error); process.exitCode = 1 })
