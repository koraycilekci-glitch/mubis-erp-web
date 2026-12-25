'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const kaynak = fs.readFileSync(path.join(__dirname, '../gib-yardimci-sunucu/index.js'), 'utf8')
function ayir(baslik, sonraki) {
  const baslangic = kaynak.indexOf(baslik)
  const bitis = kaynak.indexOf(sonraki, baslangic)
  if (baslangic < 0 || bitis <= baslangic) throw new Error('Beyan arşiv kodu bulunamadı.')
  return kaynak.slice(baslangic, bitis)
}
const kod = [
  ayir('function beyanTurKlasoru(tur) {', 'function beyanHedefKlasor(p) {'),
  ayir('function beyanHedefKlasor(p) {', 'function beyanBelgeKopyala(dosyaAdi, hedefKlasor) {'),
  ayir('function beyanBelgeKopyala(dosyaAdi, hedefKlasor) {', 'var beyanKimlikCache ='),
  ayir('function beyanPdfGuvenlik() {', 'var edtIslenen ='),
  ayir('async function ebBeyanOtomatikIndir(p) {', '// e-Devlet (turkiye.gov.tr) ortak akisi')
].join('\n')

;(async () => {
  let erisim = 0
  let kopya = 0
  let indirildi = 0
  const sahteFs = {
    readdirSync: () => { erisim++; return [] },
    existsSync: () => { erisim++; return erisim === 1 },
    mkdirSync: () => { erisim++ },
    copyFileSync: () => { erisim++; kopya++ }
  }
  const baglam = {
    SUNUCU_MODU: true, fs: sahteFs, path, CONFIG: {}, indirmeKlasoru: '/indirilenler', beyanPdfIslenen: new Set(),
    console: { log() {} }, beyanKimlikCacheKaydet: () => {},
    ebVergiBeyanOtomatikIndir: async () => { indirildi++; return { ok: true } }
  }
  vm.runInNewContext(kod, baglam)
  assert.throws(() => baglam.beyanHedefKlasor({ beyanKok: '/etc' }), /otomatik arşivleme durduruldu/)
  assert.throws(() => baglam.beyanBelgeKopyala('ornek.pdf', '/etc'), /otomatik arşivleme durduruldu/)
  baglam.beyanPdfGuvenlik()
  await assert.rejects(baglam.ebBeyanOtomatikIndir({ beyanKok: '/etc' }), /otomatik arşivleme durduruldu/)
  assert.equal(erisim, 0)
  assert.equal(kopya, 0)
  assert.equal(indirildi, 0)
  baglam.SUNUCU_MODU = false
  const hedef = baglam.beyanHedefKlasor({ beyanKok: '/arsiv', musteriAd: 'ornek', yil: 2026, ay: 1 })
  assert.equal(hedef, path.join('/arsiv', 'ornek', 'KDV', '2026', 'OCAK'))
  erisim = 0
  assert.equal(baglam.beyanBelgeKopyala('ornek.pdf', '/arsiv'), path.join('/arsiv', 'ornek.pdf'))
  assert.equal(kopya, 1)
  const sonuc = await baglam.ebBeyanOtomatikIndir({ beyanKok: '/arsiv', musteriAd: 'ornek', yil: 2026, ay: 1 })
  assert.equal(sonuc.ok, true)
  assert.equal(indirildi, 1)
  console.log('Beyan arşivi yazma sınırı ve masaüstü davranışı testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
