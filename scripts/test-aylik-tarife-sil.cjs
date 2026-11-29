const assert = require('node:assert/strict')
const fs = require('node:fs')
const vm = require('node:vm')

async function main() {
  // ---- Servis: deleteAylikUcretTarifesi ----
  const serviceSource = fs.readFileSync('src/services/paymentService.js', 'utf8')
  const serviceStart = serviceSource.indexOf('export async function deleteAylikUcretTarifesi(')
  const serviceEnd = serviceSource.indexOf('export async function addPreviousYearPayment(', serviceStart)
  assert.ok(serviceStart >= 0 && serviceEnd > serviceStart)

  let fetchResult = { data: null, error: null }
  let updateResult = { data: null, error: null }
  const queries = []
  const supabase = {
    from() {
      return {
        select() {
          return { eq() { return { single: async () => fetchResult } } }
        },
        update(values) {
          queries.push(values)
          return { eq() { return { select() { return { single: async () => updateResult } } } } }
        }
      }
    }
  }
  const sil = vm.runInNewContext(`${serviceSource.slice(serviceStart, serviceEnd).replace('export async function', 'async function')}\ndeleteAylikUcretTarifesi`, { supabase })

  // Geçersiz dönem reddedilir
  await assert.rejects(sil(1, '2026-1'), /Geçerli bir tarife/)
  await assert.rejects(sil(1, 'abc'), /Geçerli bir tarife/)

  // Tarife bulunamazsa hata
  fetchResult = { data: { client_id: 1, aylik_tarifeler: { '2026-06': 600000 }, baslangic_yil: null, baslangic_ay: null, aylik_ucret: null }, error: null }
  await assert.rejects(sil(1, '2026-01'), /bulunamadı/)

  // jsonb tarife silinir, diğerleri korunur
  fetchResult = { data: { client_id: 1, aylik_tarifeler: { '2026-01': 300000, '2026-06': 400000 }, baslangic_yil: 2026, baslangic_ay: 1, aylik_ucret: 0 }, error: null }
  updateResult = { data: { client_id: 1, aylik_tarifeler: { '2026-06': 400000 } }, error: null }
  const sonuc = await sil(1, '2026-01')
  assert.equal(sonuc.aylik_tarifeler['2026-06'], 400000)
  assert.equal('2026-01' in queries[0].aylik_tarifeler, false)
  assert.equal('aylik_ucret' in queries[0], true) // temel dönem sıfırlanır
  assert.equal(queries[0].aylik_ucret, 0)

  // jsonb'de olmayan temel (eski kolon) tarife: aylik_ucret sıfırlanır
  queries.length = 0
  fetchResult = { data: { client_id: 2, aylik_tarifeler: {}, baslangic_yil: 2026, baslangic_ay: 2, aylik_ucret: 250000 }, error: null }
  updateResult = { data: { client_id: 2, aylik_tarifeler: {}, aylik_ucret: 0 }, error: null }
  await sil(2, '2026-02')
  assert.equal(queries[0].aylik_ucret, 0)
  assert.equal(JSON.stringify(queries[0].aylik_tarifeler), '{}')

  // Okuma hatası iletilir
  fetchResult = { data: null, error: new Error('Yetki yok') }
  await assert.rejects(sil(1, '2026-01'), /Yetki yok/)
  // Güncelleme hatası iletilir
  fetchResult = { data: { client_id: 1, aylik_tarifeler: { '2026-01': 300000 }, baslangic_yil: null, baslangic_ay: null }, error: null }
  updateResult = { data: null, error: new Error('RLS engeli') }
  await assert.rejects(sil(1, '2026-01'), /RLS engeli/)

  // ---- Arayüz: handleAylikTarifeSil (ödeme koruması) ----
  const muhasebeSource = fs.readFileSync('src/utils/muhasebeUcretleri.js', 'utf8')
  const muhasebeGovde = muhasebeSource.replace(/^import .*$/m, '')
  const modul = vm.runInNewContext(`${muhasebeGovde.replace(/export /g, '')}\n({ ucretTarifeleri, odemeDonemi })`, {
    kapanisSonrasiAy: () => false,
    acilisOncesiAy: () => false
  })
  const page = fs.readFileSync('src/pages/OdemeTakip.jsx', 'utf8')
  const start = page.indexOf('  const handleAylikTarifeSil =')
  const end = page.indexOf('  // Online odeme linki', start)
  assert.ok(start >= 0 && end > start)

  let modal = { alan: 'aylik_ucret', clientId: 9, name: 'Test Musteri', fee: { aylik_tarifeler: { '2026-01': 300000, '2026-06': 400000 }, baslangic_yil: null, baslangic_ay: null } }
  let odemeler = []
  let onayMetni = ''
  let onay = false
  let hata = ''
  let kaydedildi = 0
  let yuklendi = 0
  const context = {
    feeModal: modal,
    feeSaving: false,
    payments: odemeler,
    ucretTarifeleri: modul.ucretTarifeleri,
    odemeDonemi: modul.odemeDonemi,
    confirm: metin => { onayMetni = metin; return onay },
    setFeeError: metin => { hata = metin },
    setFeeSaving: () => {},
    deleteAylikUcretTarifesi: async () => { kaydedildi++; return { client_id: 9, aylik_tarifeler: { '2026-06': 400000 } } },
    loadData: async () => { yuklendi++ },
    setFeeModal: guncelle => { modal = guncelle(modal) },
    fmt: n => Number(n || 0).toFixed(2)
  }
  const handler = vm.runInNewContext(`${page.slice(start, end)}\nhandleAylikTarifeSil`, context)

  // Kapsanan ayda ödeme varsa silinmez (2026-03, 2026-01 tarifesi kapsamında)
  odemeler.push({ client_id: 9, durum: 'onaylandi', donem: '2026-03', tutar: 3000 })
  await handler({ donem: '2026-01', tutar: 3000 })
  assert.match(hata, /ödeme kaydı varken tarife silinemez/)
  assert.equal(kaydedildi, 0)
  assert.equal(onayMetni, '')

  // Sonraki tarife sonrasındaki ödeme engellemez (2026-07, 2026-06 kapsamında; 2026-01 siliniyor)
  odemeler.length = 0
  odemeler.push({ client_id: 9, durum: 'onaylandi', donem: '2026-07', tutar: 4000 })
  hata = ''
  await handler({ donem: '2026-01', tutar: 3000 })
  assert.equal(hata, '')
  assert.match(onayMetni, /2026-01/)
  assert.equal(kaydedildi, 0) // onay verilmedi

  // Reddedilen ödeme engellemez, onay verilince siler ve modal ücreti güncellenir
  odemeler.length = 0
  odemeler.push({ client_id: 9, durum: 'reddedildi', donem: '2026-02', tutar: 1000 })
  onay = true
  await handler({ donem: '2026-01', tutar: 3000 })
  assert.equal(kaydedildi, 1)
  assert.equal(yuklendi, 1)
  assert.equal(modal.fee.aylik_tarifeler['2026-06'], 400000)
  assert.equal('2026-01' in modal.fee.aylik_tarifeler, false)

  // Başka müşterinin ödemesi engellemez
  context.feeSaving = false
  odemeler.push({ client_id: 8, durum: 'onaylandi', donem: '2026-02', tutar: 900 })
  onay = false
  hata = ''
  modal = { alan: 'aylik_ucret', clientId: 9, name: 'Test Musteri', fee: { aylik_tarifeler: { '2026-01': 300000 } } }
  context.feeModal = modal
  await handler({ donem: '2026-01', tutar: 3000 })
  assert.equal(hata, '')
  assert.match(onayMetni, /2026-01/)

  // Servis hatası ekrana yazılır
  context.deleteAylikUcretTarifesi = async () => { throw new Error('Yetki yok') }
  onay = true
  await handler({ donem: '2026-01', tutar: 3000 })
  assert.match(hata, /Yetki yok/)

  console.log('Aylık ücret tarifesi silme, ödeme koruması ve temel tarifeyi sıfırlama başarılı.')
}
main().catch(error => { console.error(error); process.exitCode = 1 })
