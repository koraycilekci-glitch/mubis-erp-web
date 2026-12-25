const assert = require('node:assert/strict')
const fs = require('node:fs')

const source = fs.readFileSync('gib-yardimci-sunucu/luca-fatura-sayfalama.js', 'utf8')
const classifierStart = source.indexOf('function kurtarilabilirArsivHatasi(')
const classifierEnd = source.indexOf('\nfunction ', classifierStart + 1)
const downloaderStart = source.indexOf('async function sayfalariIndir(')
const downloaderEnd = source.indexOf('\nfunction modernZipYakala(', downloaderStart)
assert.ok(classifierStart >= 0 && classifierEnd > classifierStart && downloaderStart >= 0 && downloaderEnd > downloaderStart)
const classify = new Function(`${source.slice(classifierStart, classifierEnd)}; return kurtarilabilirArsivHatasi`)()
const download = new Function('faturaListelemeKapsaminiAyarla', 'faturaSayfaEylemi', 'kurtarilabilirArsivHatasi', `${source.slice(downloaderStart, downloaderEnd)}; return sayfalariIndir`)(async () => {}, () => {}, classify)
const lucaError = 'Luca toplu ZIP hatasi: null belge numaralı fatura indirilirken hata oluştu. (Beklenmedik hata.)'
const recoverableError = 'Luca toplu ZIP hatasi: Beklenmeyen hata.'

async function run(indir) {
  const records = ['A', 'B', 'C'].map(no => ({ no, ettn: '', key: no, durum: 'Onaylandı' }))
  const page = { identities: records.map(record => record.key), records, pager: { nextKnown: true, hasNext: false, hasPrevious: false, pageNumber: 1 }, total: 3 }
  return download({
    frame: { evaluate: async (_fn, { eylem } = {}) => eylem === 'sec' ? { secili: true } : page },
    menu: 'gib_efatura_alis', bas: '01/11/2026', bit: '30/11/2026', indir, log: () => {}, iptal: () => {}
  })
}

;(async () => {
  assert.equal(classify(new Error(lucaError)), false)
  assert.equal(classify(new Error(recoverableError)), true)
  assert.equal(classify(new Error('Luca toplu ZIP hatasi: yetki hatası')), false)
  assert.equal(classify(new Error('Luca toplu ZIP hatasi: başka bir hata')), false)
  const attempts = [], completed = []
  const result = await run(async records => {
    attempts.push(records.length)
    if (records.length > 1) throw new Error(recoverableError)
    completed.push(records[0].no)
  })
  assert.deepEqual(attempts, [3, 2, 1, 1, 1])
  assert.deepEqual(completed, ['A', 'B', 'C'])
  assert.equal(result.downloaded, 3)

  const partial = []
  await assert.rejects(run(async records => {
    if (records.some(record => record.no === 'B')) throw new Error(recoverableError)
    partial.push(...records.map(record => record.no))
  }), error => error.code === 'LUCA_INVOICES_INCOMPLETE' && error.failedInvoices.length === 1 && error.failedInvoices[0].record.no === 'B')
  assert.deepEqual(partial, ['A', 'C'])

  let unauthorizedAttempts = 0
  await assert.rejects(run(async () => { unauthorizedAttempts++; throw new Error('Luca toplu ZIP hatasi: yetki hatası') }), /yetki hatası/)
  assert.equal(unauthorizedAttempts, 1)
  let nullAttempts = 0
  await assert.rejects(run(async () => { nullAttempts++; throw new Error(lucaError) }), /null belge numaralı/)
  assert.equal(nullAttempts, 1)
  console.log('PASS: Belirsiz Luca hatası tekrarlanmaz; paket ve yetki güvenliği doğrulandı.')
})().catch(error => { console.error(error); process.exitCode = 1 })
