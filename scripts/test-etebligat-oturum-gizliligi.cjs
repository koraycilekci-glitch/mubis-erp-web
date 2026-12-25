const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const source = fs.readFileSync(path.join(__dirname, '..', 'gib-yardimci-sunucu', 'index.js'), 'utf8')
const aralik = (baslangic, bitis) => {
  const start = source.indexOf(baslangic)
  const end = source.indexOf(bitis, start + baslangic.length)
  assert.ok(start >= 0 && end > start)
  return source.slice(start, end)
}
const hizli = aralik('async function dvsEtebligatHizliYakala', 'async function dvsEtebligatMenuSec')
const diyalog = aralik('async function dvsEtebligatDiyaloglariniGec', 'function pdfListeCiktisiMi')
const sorgu = aralik('"vergi-etebligat-sorgula": async (p)', '"vergi-etebligat-belge-indir": async (p)')
const belge = aralik('"vergi-etebligat-belge-indir": async (p)', '"edefter-sorgula": async (p)')
assert.match(hizli, /https:\/\/dijital\.gib\.gov\.tr\/portal\/e-tebligat/)
assert.doesNotMatch(hizli, /etebligat-liste-url|readFileSync/)
for (const parca of [diyalog, sorgu, belge]) {
  assert.doesNotMatch(parca, /etebligat-(?:sayfa|detay|frame-|liste-debug)/)
  assert.doesNotMatch(parca, /writeFileSync\([^\n]*page\.content/)
}
assert.doesNotMatch(diyalog, /console\.log\([^\n]*pdfSrc/)
assert.doesNotMatch(sorgu, /url:\s*(?:location\.href|page\.url\(\))/)
assert.doesNotMatch(sorgu, /text:\s*duzMetin/)
assert.doesNotMatch(sorgu, /apiIz:\s*apiIz/)
console.log('e-Tebligat oturum verisi saklama kontrolleri geçti')
