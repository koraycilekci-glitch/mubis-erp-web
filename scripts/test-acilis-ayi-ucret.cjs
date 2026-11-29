const assert = require('node:assert/strict')

async function main() {
  const { hesaplaBorcOzeti, hesaplaAylikTahsilatOzeti, aylikOdemeDurumu, ucretBaslangicOncesiAy } = await import('../src/utils/muhasebeUcretleri.js')
  const fee = { baslangic_yil: 2026, baslangic_ay: 1, aylik_ucret: 5000, tasdik_tarifeleri: { 2026: 3000 } }

  // Ekim açılışı: ücret tahakkuku Kasım'dan başlar
  const ekimAcilis = { id: 1, open_date: '2026-10-15' }
  const ozet = hesaplaBorcOzeti(fee, [], new Date(2026, 11, 1), ekimAcilis, 2026)
  assert.deepEqual(ozet.ayKalemleri.map(kayit => kayit.ay), [11, 12])
  assert.equal(ozet.aylikToplam, 10000)
  assert.equal(ozet.donemBorc, 13000)

  // Aylık tahsilat özeti de Kasım'dan başlar; Ekim tahakkuk dışıdır
  const aylikOzet = hesaplaAylikTahsilatOzeti([ekimAcilis], [{ ...fee, client_id: 1 }], [], 2026, 10)
  assert.equal(aylikOzet.musteriSayisi, 0)
  assert.equal(aylikOzet.toplam, 0)
  const kasimOzet = hesaplaAylikTahsilatOzeti([ekimAcilis], [{ ...fee, client_id: 1 }], [], 2026, 11)
  assert.equal(kasimOzet.musteriSayisi, 1)
  assert.equal(kasimOzet.toplam, 5000)

  // Durum etiketleri: Eylül 'acilmadi', Ekim (açılış ayı) ücretsiz 'yok', Kasım ödenmemiş
  const referans = new Date(2026, 11, 1)
  assert.equal(aylikOdemeDurumu(ekimAcilis, ozet, [], 2026, 9, referans), 'acilmadi')
  assert.equal(aylikOdemeDurumu(ekimAcilis, ozet, [], 2026, 10, referans), 'yok')
  assert.equal(aylikOdemeDurumu(ekimAcilis, ozet, [], 2026, 11, referans), 'geciken')

  // Yardımcı: açılış ayı ve öncesi true, sonrası false
  assert.equal(ucretBaslangicOncesiAy(ekimAcilis, 2026, 9), true)
  assert.equal(ucretBaslangicOncesiAy(ekimAcilis, 2026, 10), true)
  assert.equal(ucretBaslangicOncesiAy(ekimAcilis, 2026, 11), false)
  assert.equal(ucretBaslangicOncesiAy({}, 2026, 10), false)

  // Ocak açılışı: Şubat'tan itibaren 11 ay
  const ocakAcilis = { id: 2, open_date: '2026-01-05' }
  const ocakOzet = hesaplaBorcOzeti(fee, [], new Date(2026, 11, 1), ocakAcilis, 2026)
  assert.deepEqual(ocakOzet.ayKalemleri.map(kayit => kayit.ay), [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
  assert.equal(ocakOzet.aylikToplam, 55000)

  // Açılış tarihi yoksa tüm yıl tahakkuk eder (mevcut davranış korunur)
  const acilissiz = hesaplaBorcOzeti(fee, [], new Date(2026, 11, 1), { id: 3 }, 2026)
  assert.equal(acilissiz.aylikToplam, 60000)

  // Kapanışla birleşik: Mayıs açılış, Eylül kapanış → Haziran-Eylül tahakkuk
  const karma = hesaplaBorcOzeti(fee, [], new Date(2026, 11, 1), { id: 4, open_date: '2026-05-02', close_date: '2026-09-30' }, 2026)
  assert.deepEqual(karma.ayKalemleri.map(kayit => kayit.ay), [6, 7, 8, 9])
  assert.equal(karma.aylikToplam, 20000)

  console.log('Açılış ayı ücret dışı bırakma (tahakkuk açılışı izleyen aydan başlar) başarılı.')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
