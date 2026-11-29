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
  assert.equal(annualView.defterKalan, 16000)
  assert.deepEqual(annualView.gecmisYillar.map(({ yil, kalan }) => [yil, kalan]), [[2025, 12500]])
  assert.equal(annualView.defterTasdik, 6000)
  // 2026 görünümünde 2027 tasdik ücreti yıl kalemı olarak listelenir ve toplam borca dahildir
  assert.deepEqual(annualView.tasdikYillari.map(({ yil, kalan }) => [yil, kalan]), [[2026, 6000], [2027, 10000]])
  assert.equal(annualView.donemBorc, 65000)
  assert.equal(annualView.kalanBorc, 77500)
  // 2027 tasdik ödemesi 2026 görünümünde de aynı yıldan düşer
  const tasdikOdeme = hesaplaBorcOzeti(fee, [...payments, { donem: 'Defter Tasdik 2027', tutar: 4000, durum: 'onaylandi' }], new Date(2027, 0, 15), null, 2026)
  assert.equal(tasdikOdeme.defterKalan, 12000)
  assert.equal(tasdikOdeme.defterTasdik, 6000)
  assert.equal(tasdikOdeme.tasdikYillari.find(kayit => kayit.yil === 2027).kalan, 6000)
  assert.equal(tasdikOdeme.kalanBorc, annualView.kalanBorc - 4000)
  const rollover = hesaplaBorcOzeti(fee, [...payments, { donem: 'Defter Tasdik 2027', tutar: 4000, durum: 'onaylandi' }], new Date(2027, 0, 15), null, 2027)
  assert.equal(rollover.gecmisYillar.find(item => item.yil === 2026).kalan, 55000)
  assert.equal(rollover.defterTasdik, 10000)
  assert.equal(rollover.defterKalan, 6000)
  assert.deepEqual(rollover.gecmisYillar.find(item => item.yil === 2026).tasdikKalemleri.map(({ donem, kalan }) => [donem, kalan]), [['Defter Tasdik 2026', 6000]])
  const oldFees = hesaplaBorcOzeti({ tasdik_tarifeleri: { 2025: 3000, 2026: 6000, 2027: 10000 } }, [{ donem: 'Defter Tasdik 2025', tutar: 1000, durum: 'onaylandi' }], new Date(2026, 11, 15), null, 2026)
  assert.equal(oldFees.gecmisYillar.find(item => item.yil === 2025).tasdikKalemleri[0].kalan, 2000)
  assert.equal(oldFees.defterTasdik, 6000)
  assert.deepEqual(oldFees.tasdikYillari.map(({ yil, kalan }) => [yil, kalan]), [[2025, 2000], [2026, 6000], [2027, 10000]])
  assert.equal(oldFees.kalanBorc, 18000)
  // Gelecek yıl görünümü: 2027 tasdik ücreti 2027'de gösterilir ve ödenerek işaretlenebilir
  const gelecekYil = hesaplaBorcOzeti(fee, [], new Date(2026, 10, 15), null, 2027)
  assert.equal(gelecekYil.defterTasdik, 10000)
  assert.equal(gelecekYil.defterKalan, 10000)
  assert.equal(gelecekYil.donemBorc, 10000)
  const gelecekOdeme = hesaplaBorcOzeti(fee, [{ donem: 'Defter Tasdik 2027', tutar: 10000, durum: 'onaylandi' }], new Date(2026, 10, 15), null, 2027)
  assert.equal(gelecekOdeme.defterKalan, 0)
  assert.equal(gelecekOdeme.donemBorc, 0)
  // Kapanmış müşteride gelecek yıl tasdiki tahakkuk etmez
  const kapaliGelecek = hesaplaBorcOzeti(fee, [], new Date(2026, 10, 15), { close_date: '2026-03-15' }, 2027)
  assert.equal(kapaliGelecek.defterTasdik, 0)
  // Bir sonraki yılın tasdik ücreti girilince (ör. 2028) 2027 görünümünde de yıl kalemi olur
  const sonrakiYilGorunumu = hesaplaBorcOzeti({ ...fee, tasdik_tarifeleri: { ...fee.tasdik_tarifeleri, 2028: 8000 } }, [], new Date(2027, 5, 15), null, 2027)
  assert.deepEqual(sonrakiYilGorunumu.tasdikYillari.map(({ yil }) => yil), [2026, 2027, 2028])
  assert.equal(sonrakiYilGorunumu.tasdikYillari.find(kayit => kayit.yil === 2028).kalan, 8000)
  assert.equal(sonrakiYilGorunumu.defterKalan, 18000)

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
