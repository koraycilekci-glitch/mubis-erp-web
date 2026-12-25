const assert = require('node:assert/strict')
const Module = require('node:module')
const originalLoad = Module._load
Module._load = function (request, ...args) {
  if (request === 'adm-zip') return class AdmZip {}
  return originalLoad.call(this, request, ...args)
}
const { faturaSayfaEylemi, iptalTakipSonucunuOku, sayfalariIndir } = require('../gib-yardimci-sunucu/luca-fatura-sayfalama')
Module._load = originalLoad

const records = [
  { no: 'AAA2026000000001', ettn: 'uuid-a', key: 'a' },
  { no: 'BBB2026000000002', ettn: 'uuid-b', key: 'b' }
]
const log = '[1/2] AAA2026000000001: Fatura var/geçerli\n[2/2] BBB2026000000002: Ticari fatura iptal (RED)'
assert.equal(iptalTakipSonucunuOku(log.slice(0, log.indexOf('\n')), records), null)
assert.deepEqual([...iptalTakipSonucunuOku(log, records).values()], ['gecerli', 'iptal'])
assert.deepEqual([...iptalTakipSonucunuOku(log.replace('Ticari fatura iptal (RED)', 'FATURA İPTAL'), records).values()], ['gecerli', 'iptal'])
const progress = []
iptalTakipSonucunuOku(log.slice(0, log.indexOf('\n')), records, (sayi, toplam) => progress.push([sayi, toplam]))
assert.deepEqual(progress, [[1, 2]])
assert.throws(() => iptalTakipSonucunuOku(log.replace('[2/2]', '[2/3]'), records), /eşleşmedi/)
assert.throws(() => iptalTakipSonucunuOku(log.replace('Ticari fatura iptal (RED)', 'bağlantı hatası'), records), /hata bildirdi/)
// 2.8.404: GİB doğrulama servisinin kalıcı "Parametre hatası" döndürdüğü
// belge bloke etmez; "bilinmiyor" olarak işaretlenip liste onay durumuna bırakılır.
const dogrulamaHatasi = log.replace('Ticari fatura iptal (RED)', 'GİB doğrulama servisi Parametre hatası döndü. (EARSVDOGRULAMA)')
assert.deepEqual([...iptalTakipSonucunuOku(dogrulamaHatasi, records).values()], ['gecerli', 'bilinmiyor'])
assert.throws(() => iptalTakipSonucunuOku(log.replace('Ticari fatura iptal (RED)', 'bilinmeyen'), records), /tanınmadı/)
assert.throws(() => iptalTakipSonucunuOku(log, [records[0], records[0]]), /birden fazla/)

function testVisibleSelection() {
  let queried = 0
  const button = { innerText: 'Seçilenleri İptal/İtiraz Sorgula', value: '', title: '', querySelector: () => null, getAttribute: () => null, getClientRects: () => [1], click: () => { queried++ } }
  const rows = records.map((record, index) => {
    const box = { checked: false, getClientRects: () => [1], click() { this.checked = !this.checked } }
    const row = {
      cells: [{ innerText: '20/10/2026' }, { innerText: index ? 'İptal Kabul Edildi' : 'Onaylandı' }],
      getAttribute: () => JSON.stringify({ belge_numarasi: record.no, ettn: record.ettn })
    }
    box.closest = () => row
    return box
  })
  global.window = { menu_tur: 'gib_efatura_alis', gib_efatura_alis: Object.fromEntries(records.map(record => [record.no, { ettn: record.ettn }])), __mubisListeYenileme: { degisti: true } }
  global.document = {
    readyState: 'complete', body: { innerText: '' },
    querySelectorAll(selector) {
      if (selector === '.sec') return rows
      if (selector === 'a,button,input[type="button"],input[type="image"]') return [button]
      if (selector === 'tr') return [{ cells: [{ innerText: 'Belge Tarihi' }, { innerText: 'Onay Durumu' }] }]
      return []
    }
  }
  global.getComputedStyle = () => ({ display: 'block', visibility: 'visible' })
  try {
    const options = { menu: 'gib_efatura_alis', bas: '01/10/2026', bit: '31/10/2026' }
    const snapshot = faturaSayfaEylemi(options)
    assert.equal(snapshot.records.length, 2)
    const keys = snapshot.records.map(record => record.key)
    faturaSayfaEylemi({ ...options, eylem: 'sec', kimlikler: keys })
    faturaSayfaEylemi({ ...options, eylem: 'iptal-sorgula', kimlikler: keys })
    assert.equal(queried, 1)
    assert.equal(faturaSayfaEylemi({ ...options, durumDogrula: true }).records[1].durum, 'İptal Kabul Edildi')
    assert.throws(() => faturaSayfaEylemi({ ...options, eylem: 'iptal-sorgula', kimlikler: keys.slice(0, 1) }), /seçimi doğrulanamadı/)
  } finally {
    delete global.window
    delete global.document
    delete global.getComputedStyle
  }
}
testVisibleSelection()

async function simulate({ cancelledStatus = 'İptal Kabul Edildi', tracker = log, stale = false } = {}) {
  const actions = []
  let panel = stale ? 'İşlem Takip\nönceki işlem' : null
  let refreshed = false
  const initial = [
    { ...records[0], durum: 'Onaylandı' },
    { ...records[1], durum: cancelledStatus }
  ]
  const updated = [
    { ...records[0], key: 'a-updated', durum: 'Onaylandı' },
    { ...records[1], key: 'b-updated', durum: cancelledStatus }
  ]
  const snapshot = (list) => ({ identities: list.map(item => item.key), records: list, pager: { hasPrevious: false, hasNext: false, nextKnown: true, pageNumber: 1 }, total: null })
  const frame = {
    page: () => ({ frames: () => [frame] }),
    evaluate: async (fn, request) => {
      // faturaListelemeKapsaminiAyarla, sayfa içinde çalışan hazır bir metin
      // ifadesi gönderir ('filter' / 'verify'); bu testte doğrudan hazır yanıtı verilir.
      if (typeof fn === 'string') {
        const eylem = (fn.match(/"action":"(filter|verify)"/) || [])[1]
        return eylem === 'filter' ? { hazir: false } : { hazir: true, adet: records.length }
      }
      if (fn.name === 'iptalTakipEkrani') {
        if (request === 'kapat') { actions.push('kapat'); panel = null; return 'İşlem Takip' }
        return panel
      }
      actions.push(request.eylem || (request.durumDogrula ? 'oku-durum' : 'oku'))
      if (request.eylem === 'sec') { actions.push([...request.kimlikler]); return { secili: request.kimlikler.length } }
      if (request.eylem === 'iptal-sorgula') { panel = `İşlem Takip\n${tracker}`; return { clicked: true } }
      if (request.eylem === 'refresh') { refreshed = true; return { clicked: true } }
      return snapshot(refreshed ? updated : initial)
    }
  }
  const downloaded = []
  const run = () => sayfalariIndir({ frame, menu: 'gib_efatura_alis', bas: '01/10/2026', bit: '31/10/2026', iptal() {}, log() {}, indir: async batch => downloaded.push(...batch) })
  return { actions, downloaded, run }
}

;(async () => {
  const success = await simulate()
  const result = await success.run()
  assert.equal(result.downloaded, 1)
  assert.deepEqual(success.downloaded.map(item => item.no), [records[0].no])
  assert.equal(success.actions.includes('iptal-sorgula'), false)
  const valid = await simulate({ cancelledStatus: 'Onaylandı' })
  assert.equal((await valid.run()).downloaded, 2)
  const unknown = await simulate({ cancelledStatus: '' })
  await assert.rejects(unknown.run(), /onay durumu doğrulanamadı/)
  assert.equal(unknown.downloaded.length, 0)
  const stale = await simulate({ stale: true })
  assert.equal((await stale.run()).downloaded, 1)
  assert.equal(stale.actions.includes('iptal-sorgula'), false)
  assert.deepEqual([...iptalTakipSonucunuOku(log.replace('Ticari fatura iptal (RED)', 'Fatura yok'), records).values()], ['gecerli', 'bulunamadi'])
  const { runCancellation } = require('../gib-yardimci-sunucu/invoice-cancellation')
  const calls = []
  let pageNumber = 1
  const adapter = {
    log() {}, delay: async () => {},
    sessionState: async () => ({ companyId: '1', period: '2026' }),
    openInvoiceScreen: async () => true,
    executeCurrentInvoiceJavaScript: async expression => {
      const request = JSON.parse(expression.slice(expression.lastIndexOf(')(') + 2, -1))
      calls.push(request.action)
      if (request.action === 'filter') return { supported: true }
      if (request.action === 'verify') { pageNumber = request.pageNumber; return { ready: true, empty: false, count: pageNumber === 1 ? 500 : 1 } }
      if (request.action === 'inspect') return { identities: [`page-${pageNumber}`] }
      if (request.action === 'start') return { started: true }
      if (request.action === 'state') return { done: true }
      if (request.action === 'close' || request.action === 'stop') return true
      throw new Error('Beklenmeyen işlem')
    }
  }
  const ortak = await runCancellation(adapter, { menu: 'ortak_fatura_alis', source: 'gib_efatura_alis', label: 'e-Fatura', mode: 'documents' }, { start: '01/10/2026', end: '31/10/2026' }, () => {})
  assert.equal(ortak.complete, true)
  assert.equal(ortak.steps.length, 2)
  assert.equal(ortak.steps.reduce((sum, step) => sum + step.count, 0), 501)
  assert.equal(calls.filter(action => action === 'start').length, 2)
  const fs = require('node:fs')
  const vm = require('node:vm')
  const service = fs.readFileSync('src/services/efaturaService.js', 'utf8')
  const start = service.indexOf('export async function lucaIptalItirazSorgula(')
  const end = service.indexOf('export async function efaturaSorgula(', start)
  let answer = { ok: true, girisOk: true, akisTamam: true }
  const sandbox = { lucaBilgileriGetir: async () => ({ username: 'u', password: 'p', member: 'm' }), vergiKimligi: () => 'test', yardimciIsSunucu: async (is, params, timeout, onDurum, options) => { assert.equal(is, 'iptal-itiraz-sorgula'); assert.equal(options.yerelYedek, false); assert.equal(options.devralma, false); return answer } }
  vm.runInNewContext(service.slice(start, end).replace('export async function', 'async function'), sandbox)
  assert.equal((await sandbox.lucaIptalItirazSorgula({ name: 'test' }, 2026, 10, 'efatura', 'alis')).ok, false)
  answer = { ...answer, iptalItirazDogrulandi: true, iptalItirazSonuclari: [{ sayi: 1 }] }
  assert.equal((await sandbox.lucaIptalItirazSorgula({ name: 'test' }, 2026, 10, 'efatura', 'alis')).ok, true)
  console.log('PASS: İndirme ayrı iptal sorgusu başlatmaz; Luca onay durumları doğrulanır.')
})().catch(error => { console.error(error); process.exitCode = 1 })
