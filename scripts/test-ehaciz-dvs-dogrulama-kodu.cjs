'use strict'

const assert = require('node:assert/strict')
const vm = require('node:vm')
const { ehacizDvsGirisYap } = require('../gib-yardimci-sunucu/ehaciz-dvs-giris')

async function kontrol({ origin = 'https://dijital.gib.gov.tr', pathname = '/portal/login', alan = null, gorunurluk = 'visible', hata = false }) {
  let degerGirildi = false
  const page = {
    async waitForFunction() { throw new Error('timeout') },
    async evaluate(fonksiyon) {
      if (hata) throw new Error('context closed')
      return vm.runInNewContext(`(${fonksiyon.toString()})()`, {
        location: { origin, pathname },
        document: { querySelector: () => alan },
        getComputedStyle: () => ({ visibility: gorunurluk })
      })
    },
    async evaluateHandle() { degerGirildi = true; throw new Error('beklenmeyen giriş') }
  }
  const mesaj = await ehacizDvsGirisYap({ page, kullanici: 'ornek', parola: 'ornek' }).then(() => '', error => error.message)
  assert.equal(degerGirildi, false)
  return mesaj
}

;(async () => {
  const alan = { disabled: false, readOnly: false, getClientRects: () => [1] }
  assert.match(await kontrol({ alan }), /GİB doğrulama kodu istiyor/)
  assert.doesNotMatch(await kontrol({ alan, origin: 'https://ornek.invalid' }), /GİB doğrulama kodu istiyor/)
  assert.doesNotMatch(await kontrol({ alan, pathname: '/portal/ana' }), /GİB doğrulama kodu istiyor/)
  assert.doesNotMatch(await kontrol({ alan, gorunurluk: 'hidden' }), /GİB doğrulama kodu istiyor/)
  assert.doesNotMatch(await kontrol({ alan: { ...alan, disabled: true } }), /GİB doğrulama kodu istiyor/)
  assert.doesNotMatch(await kontrol({ hata: true }), /GİB doğrulama kodu istiyor/)
  console.log('DVS doğrulama kodu ve güvenli hata testleri geçti')
})().catch(error => { console.error(error); process.exitCode = 1 })
