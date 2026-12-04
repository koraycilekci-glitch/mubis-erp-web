const assert = require('node:assert/strict')
const fs = require('node:fs')

const source = fs.readFileSync('gib-yardimci-sunucu/index.js', 'utf8')
const start = source.indexOf('async function lucaCerceveEvaluate')
const end = source.indexOf('var lucaSsoTakilmaSayac', start)
assert.ok(start >= 0 && end > start, 'yıl seçimi ve çerçeve bekçisi bulunamadı')
const context = new Function('console', 'setTimeout', 'clearTimeout',
  `${source.slice(start, end)}\nreturn { lucaCerceveEvaluate, lucaYilSec }`
)(console, setTimeout, clearTimeout)

const keepAlive = setInterval(() => {}, 1000)

;(async () => {
  assert.equal(await context.lucaCerceveEvaluate({ evaluate: async () => 42 }, () => 0, undefined, 20), 42)
  await assert.rejects(
    context.lucaCerceveEvaluate({ evaluate: () => new Promise(() => {}) }, () => 0, undefined, 10),
    error => error.code === 'LUCA_CERCEVE_YANIT_VERMIYOR'
  )

  assert.ok(source.includes('sonuc = await lucaCerceveEvaluate(frame, yilFn, { yil: yilStr, ayStr })'))
  assert.ok(source.includes('if (e?.code === "LUCA_CERCEVE_YANIT_VERMIYOR")'))

  let ikinciCerceveOkundu = false
  const devam = await context.lucaYilSec({ frames: () => [
    { evaluate: async () => { throw new Error('detached frame') } },
    { evaluate: async () => { ikinciCerceveOkundu = true; return { ok: false, select: 0 } } }
  ] }, 'test', 2026)
  assert.equal(devam, false)
  assert.equal(ikinciCerceveOkundu, true)

  for (const snippet of [
    'const yonParametreleri = { ...p, yon }',
    'if (akisOk && yonParametreleri._sorguDogrulandi === true) sorguDogrulananYonler++',
    'sorguDogrulandi: akisTamam && yonler.length > 0 && sorguDogrulananYonler === yonler.length',
    'bosDogrulandi: akisTamam && yonler.length > 0 && bosDogrulananYonler === yonler.length',
    'iptalItirazDogrulandi: akisTamam && yonler.length > 0 && iptalDogrulananYonler === yonler.length',
    'const takipSonuc = await lucaGibIslemTakibiniBekle(browser, etiket)',
    'const liste = await lucaListeHazirBekle(',
    'p._sorguDogrulandi = liste.durum === "hazir" || liste.durum === "bos"',
    'p._bosDogrulandi = isonuc === "bos"',
    'p._iptalItirazDogrulandi = true'
  ]) assert.ok(source.includes(snippet), `eksik sonuç sözleşmesi: ${snippet}`)
  assert.ok(!source.includes('GIB islem bitis sinyali 4 dk icinde gelmedi \\u2014 siradaki periyoda geciliyor'))

  console.log('PASS: donan Luca çerçevesi sınırlı bekleniyor; sorgu, boş liste ve iptal/itiraz sonuç bayrakları web sözleşmesini karşılıyor.')
})().catch(error => { console.error(error); process.exitCode = 1 }).finally(() => clearInterval(keepAlive))
