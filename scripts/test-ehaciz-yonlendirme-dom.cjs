const assert = require('node:assert/strict')
const vm = require('node:vm')
const { yonlendirmeHedefi } = require('../gib-yardimci-sunucu/ehaciz-oturum')

class Eleman {
  constructor(metin, { kontrol = false, gizli = false } = {}) {
    this.innerText = metin
    this.textContent = metin
    this.kontrol = kontrol
    this.gizli = gizli
    this.children = []
    this.parentElement = null
  }
  ekle(...cocuklar) {
    for (const cocuk of cocuklar) { cocuk.parentElement = this; this.children.push(cocuk) }
    return this
  }
  querySelectorAll() { return this.children.flatMap(cocuk => [cocuk, ...cocuk.querySelectorAll()]) }
  contains(diger) { return this === diger || this.children.some(cocuk => cocuk.contains(diger)) }
  closest(secici) {
    if (secici.includes('aria-hidden')) return this.gizli ? this : this.parentElement?.closest(secici) || null
    return this.kontrol ? this : this.parentElement?.closest(secici) || null
  }
  getAttribute() { return null }
  getClientRects() { return this.gizli ? [] : [1] }
}

function calistir(body, adim, origin = 'https://dijital.gib.gov.tr') {
  const document = { body, querySelectorAll: () => body.querySelectorAll() }
  const kapsam = { document, location: { origin }, getComputedStyle: () => ({ visibility: 'visible' }), adim }
  return vm.runInNewContext(`(${yonlendirmeHedefi.toString()})(adim)`, kapsam)
}

const kart = new Eleman('www İnternet Vergi Dairesi', { kontrol: true })
const kartAlani = new Eleman('uygulamalar').ekle(new Eleman('Geçiş Yapılabilecek Uygulamalar'), kart)
const onay = new Eleman('ONAYLA', { kontrol: true })
const onayAlani = new Eleman('ileti').ekle(new Eleman('Yönlendirmeyi Onaylıyor Musunuz?'), new Eleman('İPTAL ET', { kontrol: true }), onay)
const body = new Eleman('govde').ekle(kartAlani, onayAlani, new Eleman('ONAYLA', { kontrol: true }))
assert.equal(calistir(body, 'kart'), kart)
assert.equal(calistir(body, 'onay'), onay)
assert.equal(calistir(body, 'kart', 'https://dijital.gib.gov.tr.example.com'), null)
const ekKart = new Eleman('İnternet Vergi Dairesi', { kontrol: true })
kartAlani.ekle(ekKart)
assert.equal(calistir(body, 'kart'), null)
ekKart.gizli = true
assert.equal(calistir(body, 'kart'), kart)
const ekOnay = new Eleman('ONAYLA', { kontrol: true })
onayAlani.ekle(ekOnay)
assert.equal(calistir(body, 'onay'), null)
console.log('e-Haciz yönlendirme seçici testleri geçti')
