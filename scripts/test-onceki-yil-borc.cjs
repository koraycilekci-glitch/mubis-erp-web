const assert = require('node:assert/strict')

async function main() {
  const { hesaplaBorcOzeti, normalizeDonem } = await import('../src/utils/muhasebeUcretleri.js')
  const fee = {
    baslangic_yil: 2026,
    baslangic_ay: 1,
    aylik_tarifeler: { '2026-01': 5000, '2027-01': 10000 },
    tasdik_tarifeleri: { 2026: 6000, 2027: 10000 },
    onceki_borc_yillari: { 2025: 20000 }
  }
  const payments = [
    { donem: 'Onceki Donem 2025', tutar: 7500, durum: 'onaylandi' },
    { donem: '2026-01', tutar: 5000, durum: 'onaylandi' },
    { donem: 'Onceki Donem 2026', tutar: 6000, durum: 'onaylandi' }
  ]
  assert.equal(normalizeDonem('Önceki Dönem 2025'), 'Onceki Donem 2025')
  assert.equal(normalizeDonem('Önceki Dönem'), 'Onceki Donem')
  const result = hesaplaBorcOzeti(fee, payments, new Date(2027, 0, 15), null, 2027)
  assert.deepEqual(result.gecmisYillar.map(({ yil, kalan }) => [yil, kalan]), [[2025, 12500], [2026, 55000]])
  assert.equal(result.oncekiKalan, 67500)
  assert.equal(result.aylikToplam, 10000)
  assert.equal(result.defterTasdik, 10000)
  assert.equal(result.kalanBorc, 87500)
  assert.equal(result.toplamBorc, 87500)
  // Dönem Borcu yalnız seçili yılın ödenmeyen aylık + defter tasdik borcudur
  assert.equal(result.donemBorc, 20000)
  const oncekiEkOdeme = hesaplaBorcOzeti(fee, [...payments, { donem: 'Onceki Donem 2025', tutar: 1000, durum: 'onaylandi' }], new Date(2027, 0, 15), null, 2027)
  assert.equal(oncekiEkOdeme.toplamBorc, 86500)
  assert.equal(oncekiEkOdeme.kalanBorc, 86500)
  assert.equal(oncekiEkOdeme.oncekiKalan, 66500)
  assert.equal(oncekiEkOdeme.donemBorc, 20000)
  const ekOdeme = hesaplaBorcOzeti(fee, [...payments, { donem: '2027-01', tutar: 1000, durum: 'onaylandi' }], new Date(2027, 0, 15), null, 2027)
  assert.equal(ekOdeme.toplamBorc, 87500)
  assert.equal(ekOdeme.kalanBorc, 86500)
  assert.equal(ekOdeme.oncekiKalan, 67500)
  assert.equal(ekOdeme.donemBorc, 19000)

  const annualView = hesaplaBorcOzeti(fee, payments, new Date(2027, 0, 15), null, 2026)
  assert.equal(annualView.ayKalemleri[0].kalan, 0)
  assert.equal(annualView.ayKalemleri[1].kalan, 0)
  assert.equal(annualView.ayKalemleri[2].kalan, 4000)
  assert.equal(annualView.defterKalan, 6000)

  const legacy = hesaplaBorcOzeti({ ...fee, onceki_donem_borc: 1000, onceki_borc_yillari: {} }, [
    { donem: 'Onceki Donem', tutar: 250, durum: 'onaylandi' }
  ], new Date(2026, 0, 15))
  assert.equal(legacy.oncekiKalan, 750)

  const override = hesaplaBorcOzeti({ ...fee, aylik_tarifeler: { '2025-01': 5000 }, onceki_borc_yillari: { 2025: 20000 } }, [], new Date(2026, 0, 15))
  assert.equal(override.gecmisYillar[0].kalan, 20000)
  assert.equal(override.oncekiKalan, 20000)

  const closed = hesaplaBorcOzeti(fee, [], new Date(2027, 0, 15), { close_date: '2026-03-15' })
  assert.equal(closed.gecmisYillar.find(item => item.yil === 2026).kalan, 21000)
  console.log('Önceki yıl borcu, dönem ödemeleri, tarifeler ve kapanış hesapları doğrulandı.')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
