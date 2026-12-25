const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { PGlite } = require('@electric-sql/pglite')
const { ehacizIslet } = require('../gib-yardimci-sunucu/ehaciz-islet')

const layout = tur => ({
  sayfaTamamlandi: true,
  baslik: tur === 'arac' ? 'Araçlara Uygulanan Elektronik Hacizler' : 'Banka Hesaplarına Uygulanan Elektronik Hacizler',
  sutunlar: tur === 'arac' ? ['Vergi Dairesi Adı', 'Haciz Bildirisi No', 'Haciz Bildirisi Tutarı (TL)', 'Detay'] : ['Vergi Dairesi Adı', 'Haciz Bildirisi No', 'Haciz Bildirisi Tutarı (TL)', 'Haciz Durumu', 'Detay'],
  satirlar: [{ hucreler: tur === 'arac' ? ['VERGİ DAİRESİ', 'ARAC-1', '100,00', 'DETAY'] : ['VERGİ DAİRESİ', 'BANKA-1', '200,00', 'AKTİF', 'DETAY'], detayErisilebilir: true }],
  sayacMetni: 'Toplam 1 kayıt'
})
const driver = ({ bankaHata = false, kimlikHata = false } = {}) => ({
  baslat: async () => {}, kimlikOku: async () => kimlikHata ? '1111111111' : '1234567890',
  internetVergiDairesiAc: async () => {}, turAc: async () => {}, listeOku: async tur => layout(tur),
  detayOku: async (tur, bildiriNo) => bankaHata && tur === 'banka' ? [] : [{ bildiriNo, durum: 'aktif' }],
  kapat: async () => {}
})

;(async () => {
  const db = new PGlite()
  try {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create table public.clients (id bigint primary key); insert into public.clients values (1); create function public.is_staff() returns boolean language sql as $$ select false $$; create function public.can_access_client(bigint) returns boolean language sql as $$ select false $$;')
    for (const dosya of ['20261206170000_ehaciz.sql', '20261207020000_ehaciz_guvenli_kaydet.sql']) await db.exec(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', dosya), 'utf8'))
    await db.exec('set role service_role')
    const cagrilar = []
    const supabase = { rpc: async (ad, parametreler) => {
      cagrilar.push(parametreler.p_tur)
      try {
        const values = [parametreler.p_client_id, parametreler.p_tur, parametreler.p_sorgu_baslangici]
        const response = ad === 'ehaciz_hatayi_kaydet'
          ? await db.query('select public.ehaciz_hatayi_kaydet($1,$2,$3) as veri', values)
          : await db.query('select public.ehaciz_sonucunu_kaydet($1,$2,$3,$4::jsonb) as veri', [...values, JSON.stringify(parametreler.p_sonuc)])
        return { data: response.rows[0].veri, error: null }
      } catch (error) { return { error } }
    } }
    const args = { kimlik: '1234567890', clientId: 1, supabase }
    const ilk = await ehacizIslet({ ...args, surucu: driver() })
    assert.deepEqual(ilk, { arac: { ok: true, toplam: 1, yeniAktif: 1 }, banka: { ok: true, toplam: 1, yeniAktif: 1 } })
    await new Promise(resolve => setTimeout(resolve, 10))
    const sonraki = await ehacizIslet({ ...args, surucu: driver({ bankaHata: true }) })
    assert.deepEqual(sonraki.arac, { ok: true, toplam: 1, yeniAktif: 0 })
    assert.equal(sonraki.banka.ok, false)
    assert.deepEqual(cagrilar, ['arac', 'banka', 'arac', 'banka'])
    const banka = (await db.query("select jsonb_array_length(kayitlar) as sayi, son_hata from public.ehaciz_sonuclari where tur='banka'")).rows[0]
    assert.equal(banka.sayi, 1)
    assert.ok(banka.son_hata)
    assert.equal((await db.query('select count(*)::integer as sayi from public.ehaciz_uyari_kuyrugu')).rows[0].sayi, 2)
    await assert.rejects(ehacizIslet({ ...args, surucu: driver({ kimlikHata: true }) }), /kimliği/)
    await assert.rejects(ehacizIslet({ ...args, clientId: 0, surucu: driver() }), /hizmeti/)
    assert.deepEqual(cagrilar, ['arac', 'banka', 'arac', 'banka', 'arac', 'banka'])
    let durdur = false
    let kapandi = false
    const kesilenSurucu = driver()
    kesilenSurucu.detayOku = async (tur, bildiriNo) => {
      durdur = true
      return [{ bildiriNo, durum: 'aktif' }]
    }
    kesilenSurucu.kapat = async () => { kapandi = true }
    await assert.rejects(ehacizIslet({ ...args, surucu: kesilenSurucu, durduruldu: () => durdur }), /durduruldu/)
    assert.equal(kapandi, true)
    const durdurmaCagrilari = []
    durdur = false
    const durdurmaSupabase = { rpc: async (ad, parametreler) => {
      durdurmaCagrilari.push([ad, parametreler.p_tur])
      if (ad === 'ehaciz_sonucunu_kaydet') {
        durdur = true
        return { data: { toplam: 1, yeni_aktif: 0 }, error: null }
      }
      return { data: true, error: null }
    } }
    await assert.rejects(ehacizIslet({ ...args, surucu: driver(), supabase: durdurmaSupabase, durduruldu: () => durdur }), /durduruldu/)
    assert.deepEqual(durdurmaCagrilari, [['ehaciz_sonucunu_kaydet', 'arac'], ['ehaciz_hatayi_kaydet', 'banka']])
    console.log('e-Haciz sorgu ve veritabanı entegrasyon testleri geçti')
  } finally { await db.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
