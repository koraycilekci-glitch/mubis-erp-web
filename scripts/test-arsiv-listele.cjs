'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const kaynak = fs.readFileSync(path.join(__dirname, '../gib-yardimci-sunucu/index.js'), 'utf8')
const baslangic = kaynak.indexOf('  "eb-arsiv-listele": async (p) => {')
const bitis = kaynak.indexOf('  // ----- 9)', baslangic)
if (baslangic < 0 || bitis < 0) throw new Error('Arşiv listeleme kodu bulunamadı.')
const tanim = `({${kaynak.slice(baslangic, bitis)}})`

;(async () => {
  let erisim = 0
  const baglam = {
    SUNUCU_MODU: true,
    beyanHedefKlasor: () => { erisim++; return '/ornek' },
    fs: { readdirSync: () => { erisim++; return ['ornek.pdf'] }, statSync: () => ({ size: 10, mtimeMs: 1 }) },
    path,
    console: { log() {} }
  }
  const sunucu = vm.runInNewContext(tanim, baglam)
  await assert.rejects(sunucu['eb-arsiv-listele']({ beyanKok: '/' }), /güvenli biçimde yapılandırılmadı/)
  assert.equal(erisim, 0)
  baglam.SUNUCU_MODU = false
  const yerel = vm.runInNewContext(tanim, baglam)
  const sonuc = await yerel['eb-arsiv-listele']({})
  assert.equal(sonuc.ok, true)
  assert.equal(sonuc.adet, 1)
  assert.equal(sonuc.dosyalar[0].ad, 'ornek.pdf')
  console.log('Beyan arşivi listeleme güvenlik testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
