const assert = require('node:assert/strict')
const { onayliKayitlariSec } = require('../gib-yardimci-sunucu/luca-onayli-secim')
const records = [
  { no: 'A', key: '1', ettn: '11111111-2222-3333-4444-555555555555#1234567890' },
  { no: 'B', key: '2', ettn: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' },
  { no: 'C', key: '3', ettn: 'ffffffff-1111-2222-3333-444444444444' }
]
const base = { records, onayliFaturaNo: 'C', tamamlandi: true, etkinIstek: 0, metin: '[1/3] A : Fatura var / Geçerli\n[2/3] B : Ticari Fatura İptal Red\n[3/3] C : Fatura yok' }
const result = onayliKayitlariSec(base)
assert.deepEqual(result.gecerli.map(item => item.no), ['A'])
assert.deepEqual(result.iptal.map(item => item.no), ['B'])
assert.deepEqual(result.istisna.map(item => item.no), ['C'])
for (const change of [
  { tamamlandi: false }, { etkinIstek: null }, { etkinIstek: 1 }, { onayliFaturaNo: 'OTHER' },
  { metin: base.metin.replace('Fatura var / Geçerli', 'Fatura yok') },
  { metin: base.metin.replace('[2/3]', '[1/3]') },
  { metin: base.metin.replace('B : Ticari Fatura İptal Red', 'D : İptal') },
  { metin: base.metin.replace('[3/3] C : Fatura yok', '') },
  { metin: base.metin.replace('Fatura yok', 'Parametre hatası') },
  { metin: base.metin.replace('B : Ticari Fatura İptal Red', 'B : Ticari Fatura İptal Red sorgusu hata') },
  { records: [records[0], records[0], records[2]] },
  { records: [records[0], { ...records[1], ettn: records[0].ettn }, records[2]] },
  { records: [records[0], records[1], { ...records[2], ettn: 'invalid' }] }
]) assert.throws(() => onayliKayitlariSec({ ...base, ...change }))
console.log('PASS: Yalnız tek onaylı belirsiz fatura dışarıda bırakılır.')
