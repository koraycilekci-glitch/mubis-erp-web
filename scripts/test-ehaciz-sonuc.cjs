const assert = require('node:assert/strict')
const { hacizDurumu, hacizSonucunuDogrula } = require('../gib-yardimci-sunucu/ehaciz-sonuc')

const bildiri = {
  bildiriNo: 'TEST-001',
  vergiDairesi: 'Test Vergi Dairesi',
  tutar: '100,00',
  durum: 'HACİZ TATBİK EDİLMİŞTİR',
  detaylar: [{ bildiriNo: 'TEST-001', durum: 'HACİZ TATBİK EDİLMİŞTİR' }]
}
const sonuc = { tur: 'banka', dogrulandi: true, kimlikDogrulandi: true, toplam: 1, kayitlar: [bildiri] }

assert.equal(hacizSonucunuDogrula('banka', sonuc).kayitlar[0].detaylar[0].durumSinifi, 'aktif')
assert.equal(hacizDurumu('Haciz kaldırılmıştır', ''), 'kaldirildi')
assert.equal(hacizDurumu('HACİZ TATBİK EDİLMİŞTİR', '01.01.2026'), 'kaldirildi')
assert.equal(hacizDurumu('aktif', '31.02.2026'), 'bilinmiyor')
assert.equal(hacizDurumu('aktif', '2026-13-01'), 'bilinmiyor')
assert.equal(hacizDurumu('aktif', '01.01.2100'), 'bilinmiyor')
assert.equal(hacizDurumu('', ''), 'bilinmiyor')
assert.equal(hacizDurumu('aktif', 'bilinmiyor'), 'bilinmiyor')
assert.throws(() => hacizSonucunuDogrula('banka', { ...sonuc, kimlikDogrulandi: false }), /kimliği/)
assert.deepEqual(hacizSonucunuDogrula('arac', { tur: 'arac', dogrulandi: true, kimlikDogrulandi: true, toplam: 0, kayitlar: [], bosDogrulandi: true }).kayitlar, [])
assert.throws(() => hacizSonucunuDogrula('arac', { tur: 'arac', dogrulandi: true, kimlikDogrulandi: true, toplam: 0, kayitlar: [] }), /Boş haciz/)
assert.throws(() => hacizSonucunuDogrula('arac', sonuc), /doğrulanamadı/)
assert.throws(() => hacizSonucunuDogrula('banka', { ...sonuc, toplam: 2 }), /tamamı/)
assert.throws(() => hacizSonucunuDogrula('banka', { ...sonuc, kayitlar: [{ ...bildiri, detaylar: [] }] }), /detayı/)
assert.throws(() => hacizSonucunuDogrula('banka', { ...sonuc, kayitlar: [{ ...bildiri, detaylar: [{ bildiriNo: 'TEST-002' }] }] }), /kimliği/)
assert.throws(() => hacizSonucunuDogrula('banka', { ...sonuc, toplam: 2, kayitlar: [bildiri, bildiri] }), /yineleniyor/)
console.log('e-Haciz sonuç doğrulama testleri geçti.')
