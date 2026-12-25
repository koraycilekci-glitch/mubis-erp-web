const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { ehacizOzelTarayiciAc } = require('../gib-yardimci-sunucu/ehaciz-ozel-tarayici')

;(async () => {
  let secenekler
  let kapandi = 0
  const browser = {
    wsEndpoint: () => '',
    createIncognitoBrowserContext: async () => ({}),
    close: async () => { kapandi++ }
  }
  const oturum = await ehacizOzelTarayiciAc({
    executablePath: process.execPath,
    launch: async opts => { secenekler = opts; return browser }
  })
  assert.equal(secenekler.pipe, true)
  assert.equal(secenekler.headless, 'new')
  assert.equal(secenekler.ignoreHTTPSErrors, undefined)
  assert.equal(secenekler.args.includes('--no-sandbox'), false)
  assert.equal(secenekler.args.some(arg => arg.startsWith('--remote-debugging-port')), false)
  assert.equal((await fs.stat(secenekler.userDataDir)).isDirectory(), true)
  await oturum.kapat()
  await oturum.kapat()
  assert.equal(kapandi, 1)
  await assert.rejects(fs.stat(secenekler.userDataDir), { code: 'ENOENT' })

  let hataProfil
  await assert.rejects(ehacizOzelTarayiciAc({
    executablePath: process.execPath,
    launch: async opts => { hataProfil = opts.userDataDir; throw new Error('gizli bilgi') }
  }), /başlatılamadı/)
  await assert.rejects(fs.stat(hataProfil), { code: 'ENOENT' })

  let acikProfil
  await assert.rejects(ehacizOzelTarayiciAc({
    executablePath: process.execPath,
    launch: async opts => { acikProfil = opts.userDataDir; return { ...browser, wsEndpoint: () => 'ws://127.0.0.1:9222' } }
  }), /başlatılamadı/)
  assert.equal(kapandi, 2)
  await assert.rejects(fs.stat(acikProfil), { code: 'ENOENT' })
  await assert.rejects(ehacizOzelTarayiciAc({ executablePath: 'relative', launch: async () => browser }), /yapılandırılmamış/)
  console.log('e-Haciz özel tarayıcı izolasyonu ve temizlik testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
