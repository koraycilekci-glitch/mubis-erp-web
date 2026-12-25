const assert = require('node:assert/strict')
const { hacizListesiniCoz } = require('../gib-yardimci-sunucu/ehaciz-liste')

const banka = {
  sayfaTamamlandi: true,
  baslik: 'BANKA HESAPLARINA UYGULANAN ELEKTRONİK HACİZLER',
  sutunlar: ['VERGİ DAİRESİ ADI', 'HACİZ BİLDİRİSİ NO', 'HACİZ BİLDİRİSİ TUTARI (TL)', 'HACİZ DURUMU', 'DETAY'],
  satirlar: [{ hucreler: ['TEST VERGİ DAİRESİ', 'TEST-001', '100,00', 'HACİZ TATBİK EDİLMİŞTİR', 'DETAY'], detayErisilebilir: true }],
  sayacMetni: 'Toplam 1 kayıt'
}
const arac = {
  sayfaTamamlandi: true,
  baslik: 'ARAÇLARA UYGULANAN ELEKTRONİK HACİZLER',
  sutunlar: ['VERGİ DAİRESİ ADI', 'HACİZ BİLDİRİSİ NO', 'HACİZ BİLDİRİSİ TUTARI (TL)', 'DETAY'],
  satirlar: [{ hucreler: ['TEST VERGİ DAİRESİ', 'TEST-002', '20,00', 'DETAY'], detayErisilebilir: true }],
  sayacMetni: 'Toplam 1 kayıt'
}
assert.equal(hacizListesiniCoz('banka', banka).kayitlar[0].durum, 'HACİZ TATBİK EDİLMİŞTİR')
assert.equal(hacizListesiniCoz('arac', arac).kayitlar[0].durum, '')
assert.deepEqual(hacizListesiniCoz('banka', { ...banka, satirlar: [], sayacMetni: 'Toplam 0 kayıt', bosDogrulandi: true }).kayitlar, [])
assert.throws(() => hacizListesiniCoz('banka', { ...banka, satirlar: [], sayacMetni: 'Toplam 0 kayıt' }), /Boş/)
assert.throws(() => hacizListesiniCoz('banka', { ...banka, sayfaTamamlandi: false }), /doğrulanamadı/)
assert.throws(() => hacizListesiniCoz('arac', banka), /doğrulanamadı/)
assert.throws(() => hacizListesiniCoz('banka', { ...banka, sayacMetni: 'Toplam' }), /toplamı/)
assert.throws(() => hacizListesiniCoz('banka', { ...banka, sayacMetni: 'Toplam 2 kayıt' }), /tamamı/)
assert.throws(() => hacizListesiniCoz('banka', { ...banka, satirlar: [{ ...banka.satirlar[0], detayErisilebilir: false }] }), /satırı/)
assert.throws(() => hacizListesiniCoz('banka', { ...banka, sutunlar: ['VERGİ DAİRESİ ADI', 'HACİZ BİLDİRİSİ NO', 'HACİZ BİLDİRİSİ TUTARI (TL)', 'DURUM', 'DETAY'] }), /sütunları/)
assert.throws(() => hacizListesiniCoz('banka', { ...banka, sayacMetni: 'Toplam 2 kayıt', satirlar: [banka.satirlar[0], banka.satirlar[0]] }), /yinelenmiş/)
console.log('e-Haciz liste doğrulama testleri geçti')
