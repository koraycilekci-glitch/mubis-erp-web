const assert = require('node:assert/strict')
const { edefterTercihiniOku, edefterPaketSonucu } = require('../gib-yardimci-sunucu/edefter-dogrulama')

const kimlik = '1234567890'
const hesap = { kimlik, yil: 2026, ay: 7 }
const rows = [
  { packageName: `${kimlik}-202607-KB-000000`, operationNo: 'test-1', documentType: 'Büyük Defter Beratı', uploadedAt: '16/11/2026 10:14:01', status: 'Başarılı' },
  { packageName: `${kimlik}-202607-Y-000000`, operationNo: 'test-2', documentType: 'Yevmiye Defteri', uploadedAt: '16/11/2026 10:14:06', status: 'Başarılı' },
  { packageName: `${kimlik}-202607-YB-000000`, operationNo: 'test-2', documentType: 'Yevmiye Beratı', uploadedAt: '16/11/2026 10:14:06', status: 'Başarılı' }
]
const snapshot = { identity: kimlik, period: '07/2026', kind: 'Defter', queryVerified: true, paginationComplete: true, rows }

assert.equal(edefterTercihiniOku({ identity: kimlik, value: 'AYLIK' }, kimlik), 'aylik')
const sonuc = edefterPaketSonucu(snapshot, hesap)
assert.equal(sonuc.paketSayisi, 3)
assert.equal(sonuc.durum, 'kontrol-edilmedi')
assert.match(sonuc.aciklama, /eksiksizliğini doğrulamaz/)
console.log('Temmuz örneği: aylık tercih ve üç paket doğrulaması başarılı; tamlık teyit edilmedi.')
