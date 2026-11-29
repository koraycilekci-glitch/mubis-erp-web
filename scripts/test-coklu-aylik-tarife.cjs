const assert = require('node:assert/strict')

async function main() {
  const { aylikUcretGetir, hesaplaBorcOzeti, ucretTarifeleri } = await import('../src/utils/muhasebeUcretleri.js')
  const fee = {
    baslangic_yil: 2026,
    baslangic_ay: 1,
    aylik_tarifeler: { '2026-10': 9000, '2027-03': 12000, '2026-01': 5000, '2026-04': 7000 }
  }
  assert.deepEqual(ucretTarifeleri(fee).map(tarife => tarife.donem), ['2026-01', '2026-04', '2026-10', '2027-03'])
  assert.equal(aylikUcretGetir(fee, 2025, 12), 0)
  assert.equal(aylikUcretGetir(fee, 2026, 1), 5000)
  assert.equal(aylikUcretGetir(fee, 2026, 3), 5000)
  assert.equal(aylikUcretGetir(fee, 2026, 4), 7000)
  assert.equal(aylikUcretGetir(fee, 2026, 9), 7000)
  assert.equal(aylikUcretGetir(fee, 2026, 10), 9000)
  assert.equal(aylikUcretGetir(fee, 2027, 2), 9000)
  assert.equal(aylikUcretGetir(fee, 2027, 3), 12000)
  assert.equal(hesaplaBorcOzeti(fee, [], new Date(2026, 11, 1), {}, 2026).aylikToplam, 84000)
  assert.equal(hesaplaBorcOzeti(fee, [], new Date(2026, 11, 1), { close_date: '2026-05-15' }, 2026).aylikToplam, 29000)
  const updated = { ...fee, aylik_tarifeler: { ...fee.aylik_tarifeler, '2026-04': 8000 } }
  assert.equal(aylikUcretGetir(updated, 2026, 3), 5000)
  assert.equal(aylikUcretGetir(updated, 2026, 4), 8000)
  assert.equal(aylikUcretGetir(updated, 2026, 10), 9000)
  assert.equal(hesaplaBorcOzeti(updated, [], new Date(2026, 11, 1), {}, 2026).aylikToplam, 90000)
  const donemliUcret = { ...fee, tasdik_tarifeleri: { 2026: 3000 } }
  const sinirli = hesaplaBorcOzeti(donemliUcret, [], new Date(2026, 11, 1), { open_date: '2026-04-20', close_date: '2026-06-10' }, 2026)
  assert.deepEqual(sinirli.ayKalemleri.map(kayit => kayit.ay), [4, 5, 6])
  assert.equal(sinirli.aylikToplam, 21000)
  assert.equal(sinirli.defterTasdik, 3000)
  assert.equal(sinirli.kalanBorc, 24000)
  const acilmamis = hesaplaBorcOzeti(donemliUcret, [], new Date(2026, 11, 1), { open_date: '2027-01-01' }, 2026)
  assert.equal(acilmamis.toplamBorc, 0)
  assert.equal(acilmamis.defterTasdik, 0)
  const kapanmis = hesaplaBorcOzeti(donemliUcret, [], new Date(2026, 11, 1), { close_date: '2025-12-31' }, 2026)
  assert.equal(kapanmis.toplamBorc, 0)
  assert.equal(kapanmis.defterTasdik, 0)
  console.log('Yıl içi çoklu aylık tarifeler, dönem sınırları ve kapanış hesapları başarılı.')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
