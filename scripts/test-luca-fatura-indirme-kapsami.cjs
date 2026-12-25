const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

const source = fs.readFileSync('gib-yardimci-sunucu/luca-fatura-sayfalama.js', 'utf8')
const start = source.indexOf('function faturaIndirmeKapsami(')
const end = source.indexOf('async function sayfalariIndir(', start)
assert.ok(start >= 0 && end > start, 'Luca indirme kapsamı işlevleri bulunmalı')
const { faturaListelemeKapsaminiAyarla } = new Function('guardedFrame', `${source.slice(start, end)}; return { faturaListelemeKapsaminiAyarla }`)(
  (frame, fn) => frame.evaluate(fn)
)

function ornekCerceve({ yanit = [1, 2], liste = [1, 2] } = {}) {
  const alanlar = Object.fromEntries(['baslangic', 'bitis', 'sayfaNo', 'muhasebelesmis', 'belgeTuru', 'vkn', 'belgeNo', 'unvan']
    .map(ad => [ad, { value: '', dispatchEvent() {} }]))
  const dinleyiciler = {}
  const jq = () => ({
    off() { return this },
    on(ad, fn) { dinleyiciler[ad.split('.')[0]] = fn; return this }
  })
  const ayar = {
    url: '/Luca/gib530/fatura_list.jq',
    data: JSON.stringify({ tur: 'gib_efatura_alis', baslangic: '01/11/2026', bitis: '30/11/2026', sayfaNo: '1', muhasebelesmis: '-1', belgeTuru: '', vkn: '', belgeNo: '', unvan: '' })
  }
  const window = {
    menu_tur: 'gib_efatura_alis',
    $j: jq,
    ara() {
      const xhr = { status: 200, responseJSON: yanit }
      dinleyiciler.ajaxSend?.(null, xhr, ayar)
      dinleyiciler.ajaxComplete?.(null, xhr, ayar)
    }
  }
  const document = {
    querySelectorAll(secici) {
      const alan = secici.match(/^#arama-window-div \[name="([^"]+)"\]$/)
      if (alan) return [alanlar[alan[1]]]
      if (secici === '.sec') return liste.map(() => ({ closest: () => ({ getAttribute: () => '{}' }) }))
      return []
    }
  }
  return {
    alanlar,
    evaluate(fn) { return vm.runInNewContext(fn, { window, document, Event: class {}, JSON, Array, String, Number, Error }) }
  }
}

;(async () => {
  const frame = ornekCerceve()
  const sonuc = await faturaListelemeKapsaminiAyarla(frame, { menu: 'gib_efatura_alis', bas: '01/11/2026', bit: '30/11/2026' })
  assert.equal(sonuc.hazir, true)
  assert.equal(sonuc.adet, 2)
  assert.equal(frame.alanlar.baslangic.value, '01/11/2026')
  assert.equal(frame.alanlar.bitis.value, '30/11/2026')
  assert.equal(frame.alanlar.muhasebelesmis.value, '-1')

  const bos = await faturaListelemeKapsaminiAyarla(ornekCerceve({ yanit: [], liste: [] }), { menu: 'gib_efatura_alis', bas: '01/11/2026', bit: '30/11/2026' })
  assert.equal(bos.hazir, true)
  assert.equal(bos.adet, 0)

  const eksik = ornekCerceve({ liste: [1] })
  await assert.rejects(
    faturaListelemeKapsaminiAyarla(eksik, { menu: 'gib_efatura_alis', bas: '01/11/2026', bit: '30/11/2026', zamanAsimi: 30 }),
    /seçilen dönemle yüklendiği doğrulanamadı/
  )
  await assert.rejects(faturaListelemeKapsaminiAyarla(null, {}), /doğrulanmış çerçeve yok/)

  let sayfa = 1
  let filtreSayisi = 0
  const indirilen = []
  const sayfalar = {
    1: { identities: ['a'], records: [{ no: 'A-1', ettn: '', key: 'a', durum: 'Onaylandı' }], pager: { nextKnown: true, hasNext: true, hasPrevious: false, pageNumber: 1 }, total: 2 },
    2: { identities: ['b'], records: [{ no: 'A-2', ettn: '', key: 'b', durum: 'Onaylandı' }], pager: { nextKnown: true, hasNext: false, hasPrevious: true, pageNumber: 2 }, total: 2 }
  }
  const olustur = new Function(
    'faturaListelemeKapsaminiAyarla', 'faturaSayfaEylemi', 'iptalItirazSorgula',
    `${source.slice(source.indexOf('async function sayfalariIndir(')).replace(/module\.exports[\s\S]*$/, '')}; return { sayfalariIndir }`
  )
  const { sayfalariIndir } = olustur(
    async () => { filtreSayisi++ },
    () => {},
    async ({ records }) => ({ page: sayfalar[records[0].key === 'a' ? 1 : 2], records })
  )
  const ozet = await sayfalariIndir({
    frame: { evaluate: async (_fn, { eylem, kimlikler } = {}) => {
      if (eylem === 'next') { sayfa++; return { clicked: true } }
      if (eylem === 'sec') return { secili: kimlikler.length }
      return sayfalar[sayfa] || (() => { throw Error('Beklenmeyen sayfa: ' + sayfa + ', eylem: ' + eylem) })()
    } },
    menu: 'gib_efatura_alis', bas: '01/11/2026', bit: '30/11/2026',
    indir: async satirlar => { indirilen.push(...satirlar.map(satir => satir.no)) },
    log: () => {}, iptal: () => {}
  })
  assert.equal(filtreSayisi, 1, 'Liste filtresi indirmeden önce bir kez doğrulanmalı')
  assert.deepEqual(indirilen, ['A-1', 'A-2'], 'Her sayfanın seçili faturası indirilmeli')
  assert.deepEqual(ozet, { listed: 2, pages: 2, downloaded: 2, bilinmeyenSayisi: 0 })
  console.log('PASS: Luca dönem filtresi, tüm sayfalar ve ZIP öncesi satır seçimi doğrulandı.')
})().catch(error => { console.error(error); process.exitCode = 1 })
