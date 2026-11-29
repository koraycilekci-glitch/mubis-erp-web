const assert = require('node:assert/strict')

async function main() {
  const { aylikOdemeDurumu, hesaplaBorcOzeti } = await import('../src/utils/muhasebeUcretleri.js')
  const fee = { baslangic_yil: 2026, baslangic_ay: 1, aylik_tarifeler: { '2026-01': 5000, '2027-01': 10000 } }
  const today = new Date(2026, 10, 15)
  const client = {}
  const payments = [
    { donem: '2026-12', tutar: 3000, durum: 'onaylandi' },
    { donem: '2026-12', tutar: 2000, durum: 'onaylandi' },
    { donem: '2027-01', tutar: 4000, durum: 'onaylandi' },
    { donem: '2027-02', tutar: 10000, durum: 'reddedildi' },
    { donem: '2027-03', tutar: 10000, durum: 'bekliyor', odeme_kanali: 'paytr' }
  ]
  const current = hesaplaBorcOzeti(fee, payments, today, client, 2026)
  assert.equal(aylikOdemeDurumu(client, current, payments, 2026, 12, today), 'odendi')
  assert.equal(current.aylikToplam, 55000)
  assert.equal(current.toplamOdeme, 0)
  assert.equal(current.kalanBorc, 55000)
  const december = hesaplaBorcOzeti(fee, payments, new Date(2026, 11, 1), client, 2026)
  assert.equal(december.aylikToplam, 60000)
  assert.equal(december.toplamOdeme, 5000)
  assert.equal(december.kalanBorc, 55000)
  const next = hesaplaBorcOzeti(fee, payments, today, client, 2027)
  assert.equal(aylikOdemeDurumu(client, next, payments, 2027, 1, today), 'kismi')
  assert.equal(aylikOdemeDurumu(client, next, payments, 2027, 2, today), 'yok')
  assert.equal(aylikOdemeDurumu(client, next, payments, 2027, 3, today), 'bekliyor')
  const january = new Date(2027, 0, 15)
  const annualPayments = Array.from({ length: 12 }, (_, index) => ({ donem: `2027-${String(index + 1).padStart(2, '0')}`, tutar: 10000, durum: 'onaylandi' }))
  const annual = hesaplaBorcOzeti(fee, annualPayments, january, client, 2027)
  for (let month = 1; month <= 12; month++) assert.equal(aylikOdemeDurumu(client, annual, annualPayments, 2027, month, january), 'odendi')
  assert.equal(annual.aylikToplam, 10000)
  assert.equal(annual.aylikKalan, 0)
  assert.equal(annual.toplamOdeme, 10000)
  const noFee = hesaplaBorcOzeti(null, payments, today, client, 2027)
  assert.equal(aylikOdemeDurumu(client, noFee, payments, 2027, 1, today), 'tahsilat')
  assert.equal(aylikOdemeDurumu({ close_date: '2026-10-01' }, current, payments, 2026, 12, today), 'kapali')
  console.log('Peşin, kısmi, reddedilen ve gelecek yıla ait ödemeler doğrulandı.')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
