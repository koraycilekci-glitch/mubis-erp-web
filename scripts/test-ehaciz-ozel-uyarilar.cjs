const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { PGlite } = require('@electric-sql/pglite')

const migration = file => fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', file), 'utf8')
const kullanici1 = '00000000-0000-0000-0000-000000000001'
const kullanici2 = '00000000-0000-0000-0000-000000000002'
const kullanici3 = '00000000-0000-0000-0000-000000000003'

async function main() {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key);
      insert into auth.users values ('${kullanici1}'), ('${kullanici2}'), ('${kullanici3}');
      create function auth.uid() returns uuid language sql stable as $$
        select nullif(current_setting('test.user', true), '')::uuid
      $$;
      grant usage on schema auth to authenticated;
      create table public.clients (id bigint primary key);
      insert into public.clients values (1), (2);
      create function public.is_staff() returns boolean language sql stable as $$ select false $$;
      create function public.can_access_client(p_client_id bigint) returns boolean language sql stable as $$
        select p_client_id::text = current_setting('test.client', true)
      $$;
    `)
    await db.exec(migration('20261206170000_ehaciz.sql'))
    await db.exec(migration('20261207020000_ehaciz_guvenli_kaydet.sql'))
    await db.exec(migration('20261207030000_ehaciz_ozel_uyarilar.sql'))
    await db.exec(`
      insert into public.ehaciz_bildiri_durumlari (client_id, tur, bildiri_no, son_kesin_durum, aktivasyon_no)
        values (1, 'banka', 'ornek', 'aktif', 1);
      insert into public.ehaciz_uyari_kuyrugu (client_id, tur, bildiri_no, aktivasyon_no)
        values (1, 'banka', 'ornek', 1);
      set role service_role;
      insert into public.ehaciz_uyarilari (client_id, tur, bildiri_no, aktivasyon_no, alici_id)
        values (1, 'banka', 'ornek', 1, '${kullanici1}'), (1, 'banka', 'ornek', 1, '${kullanici2}');
    `)
    await assert.rejects(db.query(`insert into public.ehaciz_uyarilari (client_id, tur, bildiri_no, aktivasyon_no, alici_id) values (1, 'banka', 'ornek', 1, '${kullanici1}')`), /duplicate key/)
    await db.exec(`reset role; select set_config('test.client', '1', false); select set_config('test.user', '${kullanici1}', false); set role authenticated`)
    assert.deepEqual((await db.query('select alici_id, okundu from public.ehaciz_uyarilari')).rows, [{ alici_id: kullanici1, okundu: false }])
    await db.query('update public.ehaciz_uyarilari set okundu = true')
    await assert.rejects(db.query(`update public.ehaciz_uyarilari set alici_id = '${kullanici2}'`), /permission denied/)
    await assert.rejects(db.query(`insert into public.ehaciz_uyarilari (client_id, tur, bildiri_no, aktivasyon_no, alici_id) values (1, 'banka', 'ornek', 1, '${kullanici3}')`), /permission denied/)
    await db.exec(`select set_config('test.user', '${kullanici2}', false)`)
    assert.deepEqual((await db.query('select alici_id, okundu from public.ehaciz_uyarilari')).rows, [{ alici_id: kullanici2, okundu: false }])
    await db.exec("select set_config('test.client', '2', false)")
    assert.equal((await db.query('select * from public.ehaciz_uyarilari')).rows.length, 0)
    assert.equal((await db.query('update public.ehaciz_uyarilari set okundu = true returning *')).rows.length, 0)
    await db.exec('reset role; set role anon')
    await assert.rejects(db.query('select * from public.ehaciz_uyarilari'), /permission denied/)
    console.log('e-Haciz özel uyarı ve kullanıcı bazlı okundu güvenliği testleri geçti')
  } finally {
    await db.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
