'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const kod = fs.readFileSync(path.join(__dirname, '../gib-yardimci-sunucu/ehaciz-ozel-tarayici.js'), 'utf8')

async function dene(platform, geteuid) {
  let profilOlustu = 0
  let tarayiciAcildi = 0
  let profilSilindi = 0
  const sahteFs = { mkdtemp: async () => { profilOlustu++; return '/tmp/mubis-test' }, chmod: async () => {}, rm: async () => { profilSilindi++ } }
  const browser = { wsEndpoint: () => '', createBrowserContext: async () => ({}), close: async () => {} }
  const baglam = { module: { exports: {} }, process: { platform, geteuid }, require: ad => ({ 'node:fs/promises': sahteFs, 'node:os': { tmpdir: () => '/tmp' }, 'node:path': path.posix })[ad] }
  vm.runInNewContext(kod, baglam)
  let hata = ''
  try {
    const oturum = await baglam.module.exports.ehacizOzelTarayiciAc({ executablePath: '/usr/bin/chromium', launch: async () => { tarayiciAcildi++; return browser } })
    await oturum.kapat()
  } catch (error) { hata = error.message }
  return { profilOlustu, tarayiciAcildi, profilSilindi, hata }
}

;(async () => {
  for (const geteuid of [() => 0, undefined]) {
    const sonuc = await dene('linux', geteuid)
    assert.match(sonuc.hata, /root yetkisiyle çalıştırılamaz/)
    assert.equal(sonuc.profilOlustu, 0)
    assert.equal(sonuc.tarayiciAcildi, 0)
  }
  for (const [platform, geteuid] of [['linux', () => 1001], ['win32', undefined]]) {
    const sonuc = await dene(platform, geteuid)
    assert.equal(sonuc.hata, '')
    assert.equal(sonuc.profilOlustu, 1)
    assert.equal(sonuc.tarayiciAcildi, 1)
    assert.equal(sonuc.profilSilindi, 1)
  }
  console.log('e-Haciz root yetkisi ve tarayıcı başlangıç güvenliği testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
