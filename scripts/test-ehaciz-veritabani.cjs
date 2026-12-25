const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { PGlite } = require('@electric-sql/pglite')

const migration = file => fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', file), 'utf8')
const sonuc = (tur, kayitlar, bosDogrulandi = true) => ({ tur, kayitlar, toplam: kayitlar.length, bosDogrulandi })
const bildiri = (durumSinifi, bildiriNo = 'BILDIRI-1') => ({ bildiriNo, vergiDairesi: 'Örnek Vergi Dairesi', tutar: '100,00', detaylar: [{ bildiriNo, durumSinifi }] })

async function main() {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create table public.clients (id bigint primary key, office_id bigint, auth_user_id text);
      insert into public.clients values (1, 10, 'client-1'), (2, 20, 'client-2');
      create function public.is_staff() returns boolean language sql stable as $$
        select current_setting('test.role', true) = 'staff'
      $$;
      create function public.can_access_client(p_client_id bigint) returns boolean language sql stable security definer as $$
        select exists (select 1 from public.clients c where c.id = p_client_id and
          ((public.is_staff() and c.office_id::text = current_setting('test.office', true)) or c.auth_user_id = current_setting('test.user', true)))
      $$;
    `)
    await db.exec(migration('20261206170000_ehaciz.sql'))
    await db.exec(migration('20261207020000_ehaciz_guvenli_kaydet.sql'))
    const starts = Date.now() - 30000
    let index = 0
    const kaydet = async (tur, veri, an = new Date(starts + index++ * 1000).toISOString()) => {
      const result = await db.query('select public.ehaciz_sonucunu_kaydet($1,$2,$3,$4::jsonb) as sonuc', [1, tur, an, JSON.stringify(veri)])
      return result.rows[0].sonuc
    }
    await db.exec('set role service_role')
    assert.deepEqual(await kaydet('banka', sonuc('banka', [bildiri('aktif')])), { toplam: 1, yeni_aktif: 1 })
    assert.deepEqual(await kaydet('arac', sonuc('arac', [])), { toplam: 0, yeni_aktif: 0 })
    assert.deepEqual(await kaydet('banka', sonuc('banka', [bildiri('aktif')])), { toplam: 1, yeni_aktif: 0 })
    assert.deepEqual(await kaydet('banka', sonuc('banka', [bildiri('bilinmiyor')])), { toplam: 1, yeni_aktif: 0 })
    await assert.rejects(kaydet('banka', sonuc('banka', [])), /Önceki aktif haciz/)
    const korunmus = (await db.query("select kayitlar from public.ehaciz_sonuclari where client_id=1 and tur='banka'")).rows[0]
    assert.equal(korunmus.kayitlar[0].detaylar[0].durumSinifi, 'bilinmiyor')
    assert.deepEqual(await kaydet('banka', sonuc('banka', [bildiri('aktif')])), { toplam: 1, yeni_aktif: 0 })
    assert.deepEqual(await kaydet('banka', sonuc('banka', [bildiri('kaldirildi')])), { toplam: 1, yeni_aktif: 0 })
    assert.deepEqual(await kaydet('banka', sonuc('banka', [])), { toplam: 0, yeni_aktif: 0 })
    assert.deepEqual(await kaydet('banka', sonuc('banka', [bildiri('aktif')])), { toplam: 1, yeni_aktif: 1 })
    let rows = (await db.query('select aktivasyon_no from public.ehaciz_uyari_kuyrugu order by aktivasyon_no')).rows
    assert.deepEqual(rows.map(row => row.aktivasyon_no), [1, 2])
    await assert.rejects(kaydet('banka', sonuc('banka', []), new Date(starts).toISOString()), /Daha yeni/)
    await assert.rejects(kaydet('banka', sonuc('banka', [], false)), /tamamı/)
    await assert.rejects(kaydet('banka', sonuc('banka', [bildiri('aktif'), bildiri('aktif')])), /doğrulanamadı/)
    const yanlis = bildiri('aktif')
    yanlis.detaylar[0].bildiriNo = 'FARKLI'
    await assert.rejects(kaydet('banka', sonuc('banka', [yanlis])), /detayı/)
    rows = (await db.query('select tur, jsonb_array_length(kayitlar) as sayi from public.ehaciz_sonuclari order by tur')).rows
    assert.deepEqual(rows, [{ tur: 'arac', sayi: 0 }, { tur: 'banka', sayi: 1 }])
    await db.exec("reset role; select set_config('test.role', 'staff', false); select set_config('test.office', '20', false); set role authenticated")
    assert.equal((await db.query('select * from public.ehaciz_sonuclari')).rows.length, 0)
    await assert.rejects(db.query('select * from public.ehaciz_uyari_kuyrugu'), /permission denied/)
    await assert.rejects(kaydet('arac', sonuc('arac', [])), /permission denied/)
    await db.exec("select set_config('test.office', '10', false)")
    assert.equal((await db.query('select * from public.ehaciz_sonuclari')).rows.length, 2)
    await db.exec("select set_config('test.role', 'client', false); select set_config('test.user', 'client-2', false)")
    assert.equal((await db.query('select * from public.ehaciz_sonuclari')).rows.length, 0)
    await db.exec("select set_config('test.user', 'client-1', false)")
    assert.equal((await db.query('select * from public.ehaciz_sonuclari')).rows.length, 2)
    assert.equal((await db.query('select * from public.ehaciz_planlari')).rows.length, 0)
    await db.exec('reset role; set role anon')
    await assert.rejects(db.query('select * from public.ehaciz_sonuclari'), /permission denied/)
    await assert.rejects(kaydet('arac', sonuc('arac', [])), /permission denied/)
    console.log('e-Haciz veritabanı yalıtım, bütünlük ve uyarı tekilliği testleri geçti')
  } finally {
    await db.close()
  }
}
main().catch(error => { console.error(error); process.exitCode = 1 })
