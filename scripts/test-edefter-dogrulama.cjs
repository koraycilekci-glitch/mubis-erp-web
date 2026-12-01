const assert = require('node:assert/strict')
const { edefterKimliginiDogrula, edefterTercihiniOku, edefterPaketSonucu } = require('../gib-yardimci-sunucu/edefter-dogrulama')

const kimlik = '1234567890'
const tc = '12345678901'
const musteri = { id: 1, vkn: kimlik, tc }
const hesap = { kimlik, yil: 2026, ay: 10 }
const donem = { identity: kimlik, period: '10/2026', kind: 'Defter', queryVerified: true, paginationComplete: true, rows: [] }
const satir = (overrides = {}) => ({ packageName: `${kimlik}-202610-Y-1`, operationNo: '1', documentType: 'Yevmiye Defteri', uploadedAt: '01/11/2026 12:00:00', status: 'Başarılı', ...overrides })

assert.equal(edefterKimliginiDogrula({ portalKimlik: tc, profilKimlik: kimlik, musteri, musteriler: [musteri] }), kimlik)
assert.throws(() => edefterKimliginiDogrula({ portalKimlik: tc, profilKimlik: kimlik, musteri, musteriler: [musteri, { id: 2, vkn: kimlik }] }), /birden fazla/)
assert.throws(() => edefterKimliginiDogrula({ portalKimlik: tc, profilKimlik: '9999999999', musteri, musteriler: [musteri] }), /eşleşmiyor/)
assert.throws(() => edefterKimliginiDogrula({ portalKimlik: tc, profilKimlik: kimlik, musteri }), /tekilliği/)
assert.equal(edefterTercihiniOku({ identity: kimlik, value: 'Üç aylık' }, kimlik), '3aylik')
assert.equal(edefterTercihiniOku({ identity: kimlik, value: 'Aylık' }, kimlik), 'aylik')
assert.throws(() => edefterTercihiniOku({ identity: tc, value: 'Aylık' }, kimlik), /kimliği/)
assert.throws(() => edefterTercihiniOku({ identity: kimlik, value: 'Seçiniz' }, kimlik), /tercihi/)
assert.throws(() => edefterPaketSonucu(donem, hesap), /Boş/)
assert.equal(edefterPaketSonucu({ ...donem, emptyVerified: true }, hesap).durum, 'gonderilmedi')
assert.equal(edefterPaketSonucu({ ...donem, rows: [satir()] }, hesap).durum, 'kontrol-edilmedi')
assert.equal(edefterPaketSonucu({ ...donem, rows: [satir({ status: 'Başarısız' })] }, hesap).durum, 'paket-hatasi')
assert.equal(edefterPaketSonucu({ ...donem, rows: [satir({ status: 'İşleniyor' })] }, hesap).durum, 'kontrol-edilmedi')
assert.equal(edefterPaketSonucu({ ...donem, rows: [satir({ status: 'Hatalı' }), satir({ operationNo: '2', uploadedAt: '02/11/2026 12:00:00' })] }, hesap).durum, 'kontrol-edilmedi')
assert.equal(edefterPaketSonucu({ ...donem, rows: [satir(), satir({ operationNo: '2', status: 'Hatalı' })] }, hesap).durum, 'kontrol-edilmedi')
assert.throws(() => edefterPaketSonucu({ ...donem, paginationComplete: false, rows: [satir()] }, hesap), /kapsamı/)
assert.throws(() => edefterPaketSonucu({ ...donem, identity: tc, rows: [satir()] }, hesap), /kimliği/)
assert.throws(() => edefterPaketSonucu({ ...donem, rows: [satir(), satir()] }, hesap), /sayfalama/)
assert.throws(() => edefterPaketSonucu({ ...donem, rows: [satir({ uploadedAt: '31/02/2026 12:00:00' })] }, hesap), /zamanı/)
assert.throws(() => edefterPaketSonucu({ ...donem, rows: [satir({ packageName: `${tc}-202610-Y-1` })] }, hesap), /doğrulanamadı/)
assert.throws(() => edefterPaketSonucu({ ...donem, rows: [satir({ documentType: 'Büyük Defter' })] }, hesap), /doğrulanamadı/)
console.log('e-Defter kimlik, tercih ve paket doğrulaması başarılı.')
