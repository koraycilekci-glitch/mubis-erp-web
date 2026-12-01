const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const source = fs.readFileSync('gib-yardimci-sunucu/index.js', 'utf8').replace(/\r\n/g, '\n')
const start = source.indexOf('      if (!yeniPdf) throw new Error("PDF indirme dogrulanamadi')
const end = source.indexOf('      if (pdfListeCiktisiMi(hedefYol)) {', start)
assert.ok(start >= 0 && end > start)
const code = source.slice(start, end)
const bulkStart = source.indexOf('              if (yeniPdf !== onek + ".pdf") {')
const bulkEnd = source.indexOf('              if (pdfListeCiktisiMi(hedefYol)) {', bulkStart)
assert.ok(bulkStart >= 0 && bulkEnd > bulkStart)
const bulkCode = source.slice(bulkStart, bulkEnd)

function run(yeniPdf, codeToRun = code) {
  const files = new Map([['/downloads/target.pdf', 'captured'], ['/downloads/browser.pdf', 'downloaded']])
  const operations = []
  const context = vm.createContext({
    yeniPdf, dosyaOneki: 'target', onek: 'target', hedefYol: '/downloads/target.pdf', indirmeKlasoru: '/downloads', path: path.posix,
    fs: {
      existsSync: filename => files.has(filename),
      unlinkSync: filename => { operations.push(['unlink', filename]); files.delete(filename) },
      renameSync: (from, to) => { assert.ok(files.has(from)); operations.push(['rename', from, to]); files.set(to, files.get(from)); files.delete(from) }
    }
  })
  vm.runInContext(codeToRun, context)
  return { files, operations }
}

const captured = run('target.pdf')
assert.equal(captured.files.get('/downloads/target.pdf'), 'captured')
assert.equal(captured.operations.length, 0)
const downloaded = run('browser.pdf')
assert.equal(downloaded.files.get('/downloads/target.pdf'), 'downloaded')
assert.equal(downloaded.files.has('/downloads/browser.pdf'), false)
const bulkCaptured = run('target.pdf', bulkCode)
assert.equal(bulkCaptured.files.get('/downloads/target.pdf'), 'captured')
assert.equal(bulkCaptured.operations.length, 0)
const bulkDownloaded = run('browser.pdf', bulkCode)
assert.equal(bulkDownloaded.files.get('/downloads/target.pdf'), 'downloaded')
assert.equal(bulkDownloaded.files.has('/downloads/browser.pdf'), false)
console.log('PASS: individual and bulk e-Tebligat PDF downloads are preserved or renamed')
