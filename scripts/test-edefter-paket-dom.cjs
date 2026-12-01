const assert = require('node:assert/strict')
const { edefterPaketDom } = require('../gib-yardimci-sunucu/edefter-paket-dom')

const hucre = innerText => ({ innerText })
const gorunur = deger => ({ getClientRects: () => [1], className: '', getAttribute: () => null, ...deger })
const bos = () => ({ innerText: 'Listelenecek paket yok.', querySelectorAll: () => [hucre('Listelenecek paket yok.')] })
const satir = () => ({ innerText: 'paket', querySelectorAll: () => ['1234567890-202601-Y-000001', '1', 'Yevmiye', '2026', 'Başarılı'].map(hucre) })
const baslik = ['Paket adı', 'İşlem Numarası', 'Belge Türü', 'Yükleme Zamanı', 'Durumu']
global.location = { origin: 'https://edefter.gib.gov.tr', pathname: '/default/list-package' }
global.getComputedStyle = () => ({ visibility: 'visible' })
global.window = { __mubisEdefterOkuma: { degisiklik: 2 } }

function kur({ satirlar = [bos()], basliklar = baslik, sayfalar = [], sonrakiEtkin = false } = {}) {
  const input = gorunur({ value: '01/2026', placeholder: '' })
  const defter = gorunur({ innerText: 'Defter', getAttribute: ad => ad === 'aria-pressed' ? 'true' : null })
  const sonraki = gorunur({ className: 'p-paginator-next', disabled: !sonrakiEtkin })
  const tablo = gorunur({ innerText: 'Paket adı İşlem Numarası Listelenecek paket yok.', querySelectorAll: secici => secici === 'thead th' ? basliklar.map(hucre) : satirlar })
  const sorgu = gorunur({ innerText: 'Paketleri Getir' })
  global.document = { querySelectorAll: secici => ({ input: [input], table: [tablo], 'button,a': [sorgu, sonraki], 'button,[role="button"]': [defter], '[aria-current="page"],.p-paginator-page.p-highlight,.p-paginator-page.p-paginator-page-selected,.ui-paginator-page.ui-state-active': sayfalar })[secici] || [] }
}
kur()
assert.deepEqual(edefterPaketDom({ islem: 'oku' }), { period: '01/2026', kind: 'Defter', rows: [], page: 1, hasNext: false, emptyVerified: true, mutations: 2 })
kur({ satirlar: [bos(), satir()] })
assert.throws(() => edefterPaketDom({ islem: 'oku' }), /tutarsız/)
kur({ basliklar: [...baslik, 'Durumu'] })
assert.throws(() => edefterPaketDom({ islem: 'oku' }), /sütunları/)
kur({ sonrakiEtkin: true })
assert.throws(() => edefterPaketDom({ islem: 'oku' }), /tamamlanmadı/)
kur({ satirlar: [satir()], sayfalar: [gorunur({ innerText: '1' })] })
assert.equal(edefterPaketDom({ islem: 'oku' }).rows[0].packageName, '1234567890-202601-Y-000001')
global.location.origin = 'https://example.com'
assert.throws(() => edefterPaketDom({ islem: 'oku' }), /sayfası/)
console.log('e-Defter paket tablosu ve boş liste doğrulamaları başarılı.')
