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

  // YENİ MÜŞTERİ: açılış tarihi yok, ücret Haziran'dan başlıyor (başka muhasebeciden devir)
  const haziranBaslangic = { baslangic_yil: 2026, baslangic_ay: 6, aylik_ucret: 6500, aylik_tarifeler: { '2026-06': 6500 } }
  const yeniOzet = hesaplaBorcOzeti(haziranBaslangic, [], new Date(2026, 11, 1), { id: 5 }, 2026)
  assert.equal(yeniOzet.ucretBaslangic, '2026-06')
  assert.deepEqual(yeniOzet.ayKalemleri.map(kayit => kayit.ay), [6, 7, 8, 9, 10, 11, 12])
  assert.equal(yeniOzet.aylikToplam, 45500)
  assert.equal(aylikOdemeDurumu({ id: 5 }, yeniOzet, [], 2026, 3, referans), 'yeni')
  assert.equal(aylikOdemeDurumu({ id: 5 }, yeniOzet, [], 2026, 5, referans), 'yeni')
  assert.equal(aylikOdemeDurumu({ id: 5 }, yeniOzet, [], 2026, 6, referans), 'geciken')
  assert.equal(aylikOdemeDurumu({ id: 5 }, yeniOzet, [], 2026, 11, referans), 'geciken')

  // Ücret ocak ayından başlıyorsa YENİ MÜŞTERİ etiketi çıkmaz
  const ocakBaslangic = hesaplaBorcOzeti(fee, [], new Date(2026, 11, 1), { id: 6 }, 2026)
  assert.equal(ocakBaslangic.ucretBaslangic, '2026-01')
  assert.equal(aylikOdemeDurumu({ id: 6 }, ocakBaslangic, [], 2026, 1, referans), 'geciken')

  // Açılış tarihi varsa ve ücret başlangıcı açılışı izleyen aydan sonraysa:
  // açılıştan önce AÇILMADI, aradaki aylar YENİ MÜŞTERİ (boşluklu devir)
  const acilisliYeni = hesaplaBorcOzeti(haziranBaslangic, [], new Date(2026, 11, 1), { id: 7, open_date: '2026-02-10' }, 2026)
  assert.equal(aylikOdemeDurumu({ id: 7, open_date: '2026-02-10' }, acilisliYeni, [], 2026, 1, referans), 'acilmadi')
  assert.equal(aylikOdemeDurumu({ id: 7, open_date: '2026-02-10' }, acilisliYeni, [], 2026, 2, referans), 'yeni')
  assert.equal(aylikOdemeDurumu({ id: 7, open_date: '2026-02-10' }, acilisliYeni, [], 2026, 5, referans), 'yeni')
  assert.equal(aylikOdemeDurumu({ id: 7, open_date: '2026-02-10' }, acilisliYeni, [], 2026, 6, referans), 'geciken')

  // Aylık tahsilat özeti ücret başlangıcı öncesi aylarda müşteriyi saymaz
  const haziranTahsilatOncesi = hesaplaAylikTahsilatOzeti([{ id: 5 }], [{ ...haziranBaslangic, client_id: 5 }], [], 2026, 4)
  assert.equal(haziranTahsilatOncesi.musteriSayisi, 0)
  const haziranTahsilat = hesaplaAylikTahsilatOzeti([{ id: 5 }], [{ ...haziranBaslangic, client_id: 5 }], [], 2026, 6)
  assert.equal(haziranTahsilat.musteriSayisi, 1)
  assert.equal(haziranTahsilat.toplam, 6500)

  // Erhan Ertürk vakası: açılış 2025-06-20 (eski işyeri), ücret başlangıcı Haziran 2026
  // → 2026 Ocak-Mayıs YENİ MÜŞTERİ (başka muhasebeciden devir)
  const erhanClient = { id: 8, open_date: '2025-06-20' }
  const erhanOzet = hesaplaBorcOzeti(haziranBaslangic, [], new Date(2026, 10, 29), erhanClient, 2026)
  assert.equal(erhanOzet.ucretBaslangic, '2026-06')
  assert.deepEqual(erhanOzet.ayKalemleri.map(kayit => kayit.ay), [6, 7, 8, 9, 10, 11])
  assert.equal(aylikOdemeDurumu(erhanClient, erhanOzet, [], 2026, 1, new Date(2026, 10, 29)), 'yeni')
  assert.equal(aylikOdemeDurumu(erhanClient, erhanOzet, [], 2026, 5, new Date(2026, 10, 29)), 'yeni')
  assert.equal(aylikOdemeDurumu(erhanClient, erhanOzet, [], 2026, 6, new Date(2026, 10, 29)), 'geciken')
  // 2025 görünümünde açılıştan öncesi AÇILMADI, açılış sonrası YENİ MÜŞTERİ
  const erhanOzet2025 = hesaplaBorcOzeti(haziranBaslangic, [], new Date(2026, 10, 29), erhanClient, 2025)
  assert.equal(aylikOdemeDurumu(erhanClient, erhanOzet2025, [], 2025, 5, new Date(2026, 10, 29)), 'acilmadi')
  assert.equal(aylikOdemeDurumu(erhanClient, erhanOzet2025, [], 2025, 7, new Date(2026, 10, 29)), 'yeni')

  // Normal yeni açılış (açılışı izleyen aydan ücret): Ekim açılış, Kasım ücret başlangıcı
  // → açılış ayı YENİ MÜŞTERİ değil, AÇILMADI/yok akışı korunur
  const yeniAcilisClient = { id: 9, open_date: '2026-10-15' }
  const yeniAcilisFee = { baslangic_yil: 2026, baslangic_ay: 11, aylik_ucret: 5000, aylik_tarifeler: { '2026-11': 5000 } }
  const yeniAcilisOzet = hesaplaBorcOzeti(yeniAcilisFee, [], new Date(2026, 10, 29), yeniAcilisClient, 2026)
  assert.equal(yeniAcilisOzet.ucretBaslangic, '2026-11')
  assert.equal(aylikOdemeDurumu(yeniAcilisClient, yeniAcilisOzet, [], 2026, 9, new Date(2026, 10, 29)), 'acilmadi')
  assert.equal(aylikOdemeDurumu(yeniAcilisClient, yeniAcilisOzet, [], 2026, 10, new Date(2026, 10, 29)), 'yok')
  assert.equal(aylikOdemeDurumu(yeniAcilisClient, yeniAcilisOzet, [], 2026, 11, new Date(2026, 10, 29)), 'bekliyor')

  // Boşluklu açılış: Mart açılış, Haziran ücret başlangıcı → Mart-Mayıs YENİ MÜŞTERİ
  const boslukluClient = { id: 10, open_date: '2026-03-05' }
  const boslukluOzet = hesaplaBorcOzeti(haziranBaslangic, [], new Date(2026, 10, 29), boslukluClient, 2026)
  assert.equal(aylikOdemeDurumu(boslukluClient, boslukluOzet, [], 2026, 3, new Date(2026, 10, 29)), 'yeni')
  assert.equal(aylikOdemeDurumu(boslukluClient, boslukluOzet, [], 2026, 5, new Date(2026, 10, 29)), 'yeni')
  assert.equal(aylikOdemeDurumu(boslukluClient, boslukluOzet, [], 2026, 6, new Date(2026, 10, 29)), 'geciken')

  console.log('Açılış ayı ücret dışı bırakma ve YENİ MÜŞTERİ etiketi başarılı.')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
