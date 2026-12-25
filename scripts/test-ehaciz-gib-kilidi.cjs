'use strict'
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { PGlite } = require('@electric-sql/pglite')
const { ehacizKilitliIslet } = require('../gib-yardimci-sunucu/ehaciz-kilitli-islet')

const layout = tur => ({
  sayfaTamamlandi: true,
  baslik: tur === 'arac' ? 'Araçlara Uygulanan Elektronik Hacizler' : 'Banka Hesaplarına Uygulanan Elektronik Hacizler',
  sutunlar: tur === 'arac' ? ['Vergi Dairesi Adı', 'Haciz Bildirisi No', 'Haciz Bildirisi Tutarı (TL)', 'Detay'] : ['Vergi Dairesi Adı', 'Haciz Bildirisi No', 'Haciz Bildirisi Tutarı (TL)', 'Haciz Durumu', 'Detay'],
  satirlar: [], sayacMetni: 'Toplam 0 kayıt', bosDogrulandi: true
})
const driver = () => ({
  baslat: async () => {}, kimlikOku: async () => '1234567890', internetVergiDairesiAc: async () => {},
  turAc: async () => {}, listeOku: async tur => layout(tur), detayOku: async () => [], kapat: async () => {}
})
const token1 = '00000000-0000-4000-8000-000000000001'
const token2 = '00000000-0000-4000-8000-000000000002'

;(async () => {
  const db = new PGlite()
  try {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create table public.clients (id bigint primary key); insert into public.clients values (1), (2); create function public.is_staff() returns boolean language sql as $$ select false $$; create function public.can_access_client(bigint) returns boolean language sql as $$ select false $$;')
    for (const dosya of ['20261206170000_ehaciz.sql', '20261207020000_ehaciz_guvenli_kaydet.sql', '20261207060000_gib_oturum_kilidi.sql']) await db.exec(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', dosya), 'utf8'))
    await db.exec('set role service_role')
    const rpc = async (ad, parametreler) => {
      try {
        const values = ad.startsWith('gib_oturum_kilidi_') ? [parametreler.p_client_id, parametreler.p_kilit_id] : [parametreler.p_client_id, parametreler.p_tur, parametreler.p_sorgu_baslangici]
        const sql = ad === 'ehaciz_sonucunu_kaydet' ? 'select public.ehaciz_sonucunu_kaydet($1,$2,$3,$4::jsonb) as veri' : `select public.${ad}($1,$2${values.length === 3 ? ',$3' : ''}) as veri`
        if (ad === 'ehaciz_sonucunu_kaydet') values.push(JSON.stringify(parametreler.p_sonuc))
        return { data: (await db.query(sql, values)).rows[0].veri, error: null }
      } catch (error) { return { error } }
    }
    const supabase = { rpc }
    assert.equal((await rpc('gib_oturum_kilidi_al', { p_client_id: 1, p_kilit_id: token1 })).data, true)
    assert.equal((await rpc('gib_oturum_kilidi_al', { p_client_id: 1, p_kilit_id: token2 })).data, false)
    assert.equal((await rpc('gib_oturum_kilidi_al', { p_client_id: 2, p_kilit_id: token2 })).data, true)
    assert.equal((await rpc('gib_oturum_kilidi_birak', { p_client_id: 1, p_kilit_id: token2 })).data, false)
    let basladi = false
    const engelli = driver()
    engelli.baslat = async () => { basladi = true }
    await assert.rejects(ehacizKilitliIslet({ surucu: engelli, clientId: 1, kimlik: '1234567890', supabase }), /başka bir GİB oturumu/)
    assert.equal(basladi, false)
    assert.equal((await rpc('gib_oturum_kilidi_birak', { p_client_id: 1, p_kilit_id: token1 })).data, true)
    assert.equal((await rpc('gib_oturum_kilidi_birak', { p_client_id: 2, p_kilit_id: token2 })).data, true)
    const sonuc = await ehacizKilitliIslet({ surucu: driver(), clientId: 1, kimlik: '1234567890', supabase })
    assert.equal(sonuc.arac.ok, true)
    assert.equal(sonuc.banka.ok, true)
    assert.equal((await db.query('select count(*)::integer as sayi from public.gib_oturum_kilitleri')).rows[0].sayi, 0)
    const kapanmayan = driver()
    kapanmayan.kapat = async () => { throw new Error('kapanmadı') }
    await assert.rejects(ehacizKilitliIslet({ surucu: kapanmayan, clientId: 1, kimlik: '1234567890', supabase }), /müşteri kilidi korundu/)
    assert.equal((await db.query('select count(*)::integer as sayi from public.gib_oturum_kilitleri where client_id=1')).rows[0].sayi, 1)
    await assert.rejects(ehacizKilitliIslet({ surucu: driver(), clientId: 1, kimlik: '1234567890', supabase }), /başka bir GİB oturumu/)
    await db.exec('reset role; set role authenticated')
    await assert.rejects(db.query('select * from public.gib_oturum_kilitleri'), /permission denied/)
    await assert.rejects(db.query('select public.gib_oturum_kilidi_al($1,$2)', [2, token1]), /permission denied/)
    await db.exec('reset role; set role anon')
    await assert.rejects(db.query('select public.gib_oturum_kilidi_birak($1,$2)', [1, token1]), /permission denied/)
    console.log('GİB müşteri oturum kilidi, güvenli kapanış ve yetki testleri geçti')
  } finally { await db.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
