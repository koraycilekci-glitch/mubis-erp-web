const assert = require('node:assert/strict')
const { sayfalariIndir } = require('../gib-yardimci-sunucu/luca-fatura-sayfalama')

async function kontrol(menu) {
  const actions = []
  const frame = {
    async evaluate(expression, options) {
      if (typeof expression === 'string') {
        const action = expression.includes('"action":"filter"') ? 'filter' : 'verify'
        assert.ok(expression.includes(`"menu":"${menu}"`))
        actions.push(action)
        return action === 'verify' ? { hazir: true, adet: 0 } : { hazir: false }
      }
      assert.equal(options.menu, menu)
      return { identities: [], records: [], pager: { hasPrevious: false, hasNext: false, nextKnown: true }, total: 0 }
    }
  }
  const result = await sayfalariIndir({
    frame, menu, bas: '01/11/2026', bit: '30/11/2026',
    indir: () => { throw new Error('Boş listede indirme yapılmamalı') },
    log: () => {}, iptal: () => {}
  })
  assert.deepEqual(actions, ['filter', 'verify'])
  assert.deepEqual(result, { pages: 1, listed: 0, downloaded: 0, bilinmeyenSayisi: 0 })
}

;(async () => {
  await kontrol('gib_efatura_alis')
  await kontrol('gib_efatura_satis')
  await assert.rejects(sayfalariIndir({
    frame: { evaluate: async () => { throw new Error('Filtre doğrulanamadı') } },
    menu: 'gib_efatura_alis', bas: '01/11/2026', bit: '30/11/2026',
    indir: () => {}, log: () => {}, iptal: () => {}
  }), /Filtre doğrulanamadı/)
  console.log('PASS: gerçek Luca indirme modülü alış ve satış filtrelerini çalıştırıyor.')
})().catch(error => { console.error(error); process.exitCode = 1 })
