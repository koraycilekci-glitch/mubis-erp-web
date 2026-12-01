const assert = require('node:assert/strict')
const { dvsEdefterGecis, edefterProfilOku } = require('../gib-yardimci-sunucu/edefter-dvs-portal')

const gorunur = element => ({ getClientRects: () => [1], children: [], contains: diger => diger === element, getBoundingClientRect: () => ({ left: 0, top: 0, width: 10, height: 10 }), ...element })
const dugme = text => { const element = gorunur({ innerText: text, tiklandi: 0 }); element.click = () => { element.tiklandi++ }; return element }
global.getComputedStyle = () => ({ visibility: 'visible' })

function dvs(govde, { yaprak = [], buton = [] } = {}) {
  global.location = { origin: 'https://dijital.gib.gov.tr' }
  global.document = { body: { innerText: govde }, querySelectorAll: secici => secici === '*' ? yaprak : buton, elementFromPoint: () => yaprak[0] }
}

const link = dugme('e-Defter')
dvs('Geçiş Yapılabilecek Uygulamalar', { yaprak: [link] })
assert.equal(dvsEdefterGecis(), 'gecis-baslatildi')
assert.equal(link.tiklandi, 1)

const onay = dugme('ONAYLA')
dvs('Yönlendirmeyi Onaylıyor Musunuz? e-Defter uygulamasına geçiş yapmak üzeresiniz.', { buton: [onay] })
assert.equal(dvsEdefterGecis(), 'onaylandi')
assert.equal(onay.tiklandi, 1)
const diger = dugme('ONAYLA')
dvs('Yönlendirmeyi Onaylıyor Musunuz? e-Defter uygulamasına geçiş yapmak üzeresiniz.', { buton: [onay, diger] })
assert.throws(dvsEdefterGecis, /tekil/)
assert.equal(diger.tiklandi, 0)

dvs('Başka bir uygulamaya geçiş', { buton: [diger] })
assert.equal(dvsEdefterGecis(), 'bekleniyor')
assert.equal(diger.tiklandi, 0)
global.location.origin = 'https://example.com'
assert.throws(dvsEdefterGecis, /doğrulanamadı/)

const kimlik = { value: '1234567890' }
const secim = { tagName: 'SELECT', selectedOptions: [{ text: 'Üç aylık' }] }
const tercih = gorunur({ innerText: 'Paket Yükleme Dönem Tercihi', control: secim, parentElement: { querySelectorAll: () => [], parentElement: null } })
global.location = { origin: 'https://edefter.gib.gov.tr', pathname: '/default/user-profile' }
global.document = { querySelectorAll: () => [tercih], getElementById: id => id === 'tcknVkn' ? kimlik : null }
assert.deepEqual(edefterProfilOku(), { identity: '1234567890', value: 'Üç aylık' })
global.document.querySelectorAll = () => [tercih, tercih]
assert.throws(edefterProfilOku, /tekil/)
global.location.pathname = '/default/list-package'
assert.throws(edefterProfilOku, /sayfası/)
console.log('e-Defter DVS geçişi ve profil alanı kontrolleri başarılı.')
