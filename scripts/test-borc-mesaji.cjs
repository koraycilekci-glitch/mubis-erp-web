const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

async function main() {
  const { hesaplaBorcOzeti } = await import('../src/utils/muhasebeUcretleri.js')

  // Örnek senaryo: 2026 görünümü, 2026-11-30 itibarıyla
  const fee = {
    aylik_tarifeler: { '2026-01': 5000, '2027-01': 10000 },
    tasdik_tarifeleri: { 2027: 30000 },
    onceki_borc_yillari: { 2025: 42000 }
  }
  const ozet = hesaplaBorcOzeti(fee, [], new Date(2026, 10, 30), null, 2026)
  assert.equal(ozet.aylikUcret, 5000)
  assert.equal(ozet.aylikKalan, 55000)
  assert.equal(ozet.oncekiKalan, 42000)
  assert.equal(ozet.sonrakiYilAylikUcret, 10000)
  assert.equal(ozet.kalanBorc, 127000)
  assert.deepEqual(ozet.odenmeyenAylar, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])

  // buildBorcMesaji + BANKA_BILGILERI kaynaktan çıkarılır (supabase bağımlılığı olmadan)
  const source = fs.readFileSync('src/services/paymentService.js', 'utf8')
  const start = source.indexOf('const AY_ADLARI =')
  const end = source.indexOf('// Coklu banka destegi', start)
  assert.ok(start >= 0 && end > start)
  const modul = vm.runInNewContext(`${source.slice(start, end)
    .replace('export function buildBorcMesaji', 'function buildBorcMesaji')
    .replace('export const BANKA_BILGILERI', 'const BANKA_BILGILERI')}\n;[buildBorcMesaji, BANKA_BILGILERI]`, {})
  const [buildBorcMesaji, BANKA_BILGILERI] = modul

  const beklenen = [
    'Sayın AHMET ATEŞ,',
    '2026 yılı muhasebe ücretiniz aylık 5.000,00 TL\'dir.',
    '2026 Yılı Muhasebe Ücreti (Ödenmeyen Aylar: Ocak, Şubat, Mart, Nisan, Mayıs, Haziran, Temmuz, Ağustos, Eylül, Ekim, Kasım): 55.000,00 TL',
    'Önceki Yıllardan Kalan: 42.000,00 TL (2025: 42.000,00 TL)',
    'Dijital Dönüşüm Katkı Payı 2027: 30.000,00 TL',
    'Toplam Borcunuz: 127.000,00 TL\'dir.',
    '2027 yılı muhasebe ücretiniz aylık 10.000,00 TL\'dir.',
    '2027 yılı dijital dönüşüm katkı payının ve geçmiş dönem borçlarının 31.12.2026 tarihine kadar ödenmesi gerekmektedir.',
    'Ödeme yapılmaması durumunda doğacak cezalardan mali müşavir sorumlu değildir.',
    'Ödemelerinizi düzenli olarak yapmanızı rica ederiz.',
    `Banka Bilgileri: ${BANKA_BILGILERI.hesapSahibi} ${BANKA_BILGILERI.iban} (${BANKA_BILGILERI.banka})`,
    'Kredi Kartı ile ödeme yapmak için linke tıklayın:',
    'https://www.paytr.com/link/PENzslA',
    '',
    'Saygılarımızla,',
    `Smmm ${BANKA_BILGILERI.hesapSahibi}`,
    'MUBİS ERP'
  ].join('\n')

  const mesaj = buildBorcMesaji({
    clientName: 'AHMET ATEŞ',
    ozet,
    bankInfo: BANKA_BILGILERI,
    linkUrl: 'https://www.paytr.com/link/PENzslA'
  })
  assert.equal(mesaj, beklenen)

  // Çoklu banka: hesaplar satır satır, imza ilk hesap sahibinden
  const coklu = buildBorcMesaji({
    clientName: 'AHMET ATEŞ',
    ozet,
    bankAccounts: [
      { hesapSahibi: 'Aziz Koray Çilekci', iban: 'TR11 0001 0002 0003 0004 0005 06', banka: 'İş Bankası' },
      { hesapSahibi: 'Aziz Koray Çilekci', iban: 'TR99 0006 0007 0008 0009 0010 11', banka: 'Ziraat Bankası' }
    ],
    linkUrl: ''
  })
  assert.ok(coklu.includes('Banka Bilgileri: Aziz Koray Çilekci TR11 0001 0002 0003 0004 0005 06 (İş Bankası)'))
  assert.ok(coklu.includes('Banka Bilgileri: Aziz Koray Çilekci TR99 0006 0007 0008 0009 0010 11 (Ziraat Bankası)'))
  assert.ok(!coklu.includes('Kredi Kartı'))

  // imza: false — ödeme linki modalı imzayı gönderim anında kendisi ekler
  const imzasiz = buildBorcMesaji({ clientName: 'X', ozet, bankInfo: BANKA_BILGILERI, linkUrl: '', imza: false })
  assert.ok(!imzasiz.includes('Saygılarımızla'))

  // Sonraki yıl tarifesi yoksa ücret satırı çıkmaz; 2027 tasdiki de yoksa vade satırı çıkmaz
  const sade = hesaplaBorcOzeti({ aylik_tarifeler: { '2026-01': 5000 }, onceki_borc_yillari: { 2025: 42000 } }, [], new Date(2026, 10, 30), null, 2026)
  const sadeMesaj = buildBorcMesaji({ clientName: 'X', ozet: sade, bankInfo: null, bankAccounts: [], linkUrl: '' })
  assert.ok(!sadeMesaj.includes('2027 yılı muhasebe ücretiniz'))
  assert.ok(!sadeMesaj.includes('31.12.2026'))
  assert.ok(sadeMesaj.includes('Saygılarımızla,'))

  // Gönderim servisleri imzayı artık mesajın içine eklemez (çifte imza önlenir)
  const gonderim = fs.readFileSync('src/services/debtNotificationService.js', 'utf8')
  assert.ok(!gonderim.includes('Saygılarımızla'))

  console.log('Borç bildirim mesajı örnek şablonla birebir doğrulandı.')
}

main().catch(error => { console.error(error); process.exitCode = 1 })
