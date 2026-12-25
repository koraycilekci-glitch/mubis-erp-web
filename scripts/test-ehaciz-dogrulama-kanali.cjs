'use strict'

const assert = require('node:assert/strict')
const { ehacizDogrulamaKanaliOlustur } = require('../gib-yardimci-sunucu/ehaciz-dogrulama-kanali')

const userId = '00000000-0000-4000-8000-000000000001'
const digerUser = '00000000-0000-4000-8000-000000000002'
const gorsel = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2])

;(async () => {
  let yetkili = true
  const kanal = ehacizDogrulamaKanaliOlustur({ yetkiDogrula: async ({ userId: kullanici, clientId }) => yetkili && kullanici === userId && clientId === 1, timeoutMs: 1000, maxBekleyen: 1 })
  await assert.rejects(kanal.olustur({ userId: digerUser, clientId: 1 }), /başlatılamadı/)
  const is = await kanal.olustur({ userId, clientId: 1 })
  await assert.rejects(kanal.olustur({ userId, clientId: 1 }), /başlatılamadı/)
  await assert.rejects(kanal.gorselAl({ isId: is.isId, userId }), /bulunamadı/)
  const controller = new AbortController()
  const yanit = is.iste({ gorsel, signal: controller.signal })
  await assert.rejects(kanal.gorselAl({ isId: is.isId, userId: digerUser }), /yetkiniz yok/)
  await assert.rejects(kanal.yanitla({ isId: is.isId, userId: digerUser, kod: 'a1b2' }), /yetkiniz yok/)
  const kopya = await kanal.gorselAl({ isId: is.isId, userId })
  assert.deepEqual(kopya.gorsel, gorsel)
  kopya.gorsel.fill(0)
  assert.deepEqual((await kanal.gorselAl({ isId: is.isId, userId })).gorsel, gorsel)
  yetkili = false
  await assert.rejects(kanal.gorselAl({ isId: is.isId, userId }), /yetkiniz yok/)
  await assert.rejects(kanal.yanitla({ isId: is.isId, userId, kod: 'a1b2' }), /yetkiniz yok/)
  yetkili = true
  await assert.rejects(kanal.yanitla({ isId: is.isId, userId, kod: 'geçersiz kod' }), /yetkiniz yok/)
  const denemeler = await Promise.allSettled([kanal.yanitla({ isId: is.isId, userId, kod: 'a1b2' }), kanal.yanitla({ isId: is.isId, userId, kod: 'diger' })])
  assert.equal(denemeler.filter(deneme => deneme.status === 'fulfilled').length, 1)
  assert.equal(await yanit, 'a1b2')
  await assert.rejects(kanal.gorselAl({ isId: is.isId, userId }), /yetkiniz yok/)
  await assert.rejects(kanal.yanitla({ isId: is.isId, userId, kod: 'a1b2' }), /yetkiniz yok/)
  const iptalIs = await kanal.olustur({ userId, clientId: 1 })
  const iptalController = new AbortController()
  const iptalYaniti = iptalIs.iste({ gorsel, signal: iptalController.signal })
  const iptalHatasi = assert.rejects(iptalYaniti, /tamamlanamadı/)
  await kanal.iptalEt({ isId: iptalIs.isId, userId })
  await iptalHatasi
  const bekleyen = await kanal.olustur({ userId, clientId: 1 })
  const bekleyenController = new AbortController()
  const timeoutYaniti = bekleyen.iste({ gorsel, signal: bekleyenController.signal })
  await assert.rejects(timeoutYaniti, /tamamlanamadı/)
  await assert.rejects(kanal.gorselAl({ isId: bekleyen.isId, userId }), /yetkiniz yok/)
  const iptalSinyali = await kanal.olustur({ userId, clientId: 1 })
  const signalController = new AbortController()
  const signalYaniti = iptalSinyali.iste({ gorsel, signal: signalController.signal })
  const signalHatasi = assert.rejects(signalYaniti, /tamamlanamadı/)
  signalController.abort()
  await signalHatasi
  const gecersiz = await kanal.olustur({ userId, clientId: 1 })
  await assert.rejects(gecersiz.iste({ gorsel: Buffer.from('abc'), signal: new AbortController().signal }), /başlatılamadı/)
  console.log('Doğrulama kanalı yetki, tek kullanım, süre ve iptal testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
