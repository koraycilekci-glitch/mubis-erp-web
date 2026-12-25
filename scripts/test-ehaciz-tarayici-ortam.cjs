'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const kaynak = fs.readFileSync(path.join(__dirname, '../gib-yardimci-sunucu/ehaciz-ozel-tarayici.js'), 'utf8')
const sahteFs = { mkdtemp: async () => '/tmp/yalitilmis-profil', chmod: async () => {}, rm: async () => {} }
const baglam = { module: { exports: {} }, process: { platform: 'linux', geteuid: () => 1001, env: { PRIVATE_CREDENTIAL: 'example-sensitive-value' } }, require: ad => ({ 'node:fs/promises': sahteFs, 'node:os': { tmpdir: () => '/tmp' }, 'node:path': path.posix })[ad] }
vm.runInNewContext(kaynak, baglam)

;(async () => {
  let secenekler
  const browser = { wsEndpoint: () => '', createBrowserContext: async () => ({}), close: async () => {} }
  const oturum = await baglam.module.exports.ehacizOzelTarayiciAc({ executablePath: '/usr/bin/chromium', launch: async secenek => { secenekler = secenek; return browser } })
  assert.equal(secenekler.env.HOME, secenekler.userDataDir)
  assert.equal(secenekler.env.TMPDIR, secenekler.userDataDir)
  assert.equal(secenekler.env.XDG_CONFIG_HOME, path.posix.join(secenekler.userDataDir, 'config'))
  assert.equal(secenekler.env.XDG_CACHE_HOME, path.posix.join(secenekler.userDataDir, 'cache'))
  assert.equal(Object.hasOwn(secenekler.env, 'PRIVATE_CREDENTIAL'), false)
  assert.equal(secenekler.args.includes('--no-sandbox'), false)
  await oturum.kapat()
  console.log('e-Haciz tarayıcısı ortam ve hassas bilgi yalıtımı testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
