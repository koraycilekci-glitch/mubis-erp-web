const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { PGlite } = require('@electric-sql/pglite')

;(async () => {
  const db = new PGlite()
  try {
    await db.exec('create role anon; create role authenticated; create role service_role bypassrls; create table public.clients (id bigint primary key); insert into public.clients values (1); create function public.is_staff() returns boolean language sql as $$ select false $$; create function public.can_access_client(bigint) returns boolean language sql as $$ select false $$;')
    for (const name of ['20261206170000_ehaciz.sql', '20261207020000_ehaciz_guvenli_kaydet.sql']) await db.exec(fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', name), 'utf8'))
    await db.exec('set role service_role')
    const start = Date.now() - 10000
    const time = offset => new Date(start + offset).toISOString()
    const hata = async (tur, offset) => (await db.query('select public.ehaciz_hatayi_kaydet(1, $1, $2) as sonuc', [tur, time(offset)])).rows[0].sonuc
    const kaydet = async (tur, offset) => db.query('select public.ehaciz_sonucunu_kaydet(1,$1,$2,$3::jsonb)', [tur, time(offset), JSON.stringify({ tur, toplam: 0, kayitlar: [], bosDogrulandi: true })])
    assert.equal(await hata('arac', 1000), true)
    let arac = (await db.query("select * from public.ehaciz_sonuclari where tur='arac'")).rows[0]
    assert.equal(arac.son_basarili_sorgu, null)
    assert.ok(arac.son_hata)
    await kaydet('arac', 2000)
    arac = (await db.query("select * from public.ehaciz_sonuclari where tur='arac'")).rows[0]
    assert.ok(arac.son_basarili_sorgu)
    assert.equal(arac.son_hata, null)
    assert.equal(await hata('arac', 1500), false)
    assert.equal(await hata('arac', 2000), false)
    assert.equal(await hata('arac', 3000), true)
    arac = (await db.query("select * from public.ehaciz_sonuclari where tur='arac'")).rows[0]
    assert.ok(arac.son_basarili_sorgu)
    assert.ok(arac.son_hata)
    assert.deepEqual(arac.kayitlar, [])
    await assert.rejects(kaydet('arac', 2500), /Daha yeni/)
    await kaydet('banka', 2000)
    assert.equal((await db.query("select son_hata from public.ehaciz_sonuclari where tur='banka'")).rows[0].son_hata, null)
    await db.exec('reset role; set role authenticated')
    await assert.rejects(hata('arac', 4000), /permission denied/)
    console.log('e-Haciz hata sıralama ve eski sonuçları koruma testleri geçti')
  } finally { await db.close() }
})().catch(error => { console.error(error); process.exitCode = 1 })
