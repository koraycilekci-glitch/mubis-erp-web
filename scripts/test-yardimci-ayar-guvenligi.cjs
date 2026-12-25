'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')

const kaynak = fs.readFileSync(path.join(__dirname, '../gib-yardimci-sunucu/index.js'), 'utf8')
const baslangic = kaynak.indexOf('  if (SUNUCU_MODU && req.url === "/ayar") {')
const bitis = kaynak.indexOf('  if (req.method === "GET" && req.url === "/luca-giris") {', baslangic)
assert.ok(baslangic >= 0 && bitis > baslangic)
const calistir = vm.runInNewContext(`(async (req, res, SUNUCU_MODU, lucaAyarSayfasi, lucaAyarKaydet) => {${kaynak.slice(baslangic, bitis)}})`)

async function dene(sunucu, method) {
  let durum = 0
  let govde = ''
  let ayarOkundu = 0
  let ayarYazildi = 0
  const req = { method, url: '/ayar', on: (event, callback) => { if (event === 'data') callback('{}'); if (event === 'end') callback() } }
  const res = { writeHead: code => { durum = code }, end: data => { govde = data } }
  await calistir(req, res, sunucu, () => { ayarOkundu++; return 'yerel ayar' }, () => { ayarYazildi++; return { ok: true } })
  return { durum, govde, ayarOkundu, ayarYazildi }
}

;(async () => {
  for (const method of ['GET', 'POST']) {
    const sonuc = await dene(true, method)
    assert.equal(sonuc.durum, 403)
    assert.equal(sonuc.ayarOkundu, 0)
    assert.equal(sonuc.ayarYazildi, 0)
  }
  const yerelGet = await dene(false, 'GET')
  assert.equal(yerelGet.durum, 200)
  assert.equal(yerelGet.ayarOkundu, 1)
  const yerelPost = await dene(false, 'POST')
  assert.equal(yerelPost.durum, 200)
  assert.equal(yerelPost.ayarYazildi, 1)
  console.log('Sunucu ayar erişimi ve masaüstü davranışı testleri geçti')
})().catch(() => { console.error('Ayar güvenliği testi başarısız'); process.exitCode = 1 })
