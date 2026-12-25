const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { PGlite } = require('@electric-sql/pglite')

const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', '20261207050000_notifications_guvenli_rls.sql'), 'utf8')
const kullanici = {
  musteri1: '00000000-0000-0000-0000-000000000001',
  musteri2: '00000000-0000-0000-0000-000000000002',
  personel1: '00000000-0000-0000-0000-000000000003',
  personel2: '00000000-0000-0000-0000-000000000004',
  yonetici: '00000000-0000-0000-0000-000000000005'
}

async function main() {
  const db = new PGlite()
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role bypassrls;
      create schema auth;
      create table auth.users (id uuid primary key);
      insert into auth.users values ${Object.values(kullanici).map(id => `('${id}')`).join(',')};
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.user', true), '')::uuid $$;
      create function auth.role() returns text language sql stable as $$ select current_setting('test.role', true) $$;
      grant usage on schema auth to authenticated, service_role;
      create table public.profiles (id uuid primary key, role text, office_id bigint);
      insert into public.profiles values
        ('${kullanici.musteri1}', 'musteri', 1), ('${kullanici.musteri2}', 'musteri', 2),
        ('${kullanici.personel1}', 'personel', 1), ('${kullanici.personel2}', 'personel', 2),
        ('${kullanici.yonetici}', 'super_admin', 1);
      create table public.clients (id bigint primary key, office_id bigint, auth_user_id uuid);
      insert into public.clients values (1, 1, '${kullanici.musteri1}'), (2, 2, '${kullanici.musteri2}');
      create function public.is_staff() returns boolean language sql stable security definer set search_path=public as $$
        select exists(select 1 from profiles where id=auth.uid() and role in ('super_admin','admin','personel')) $$;
      create function public.is_super_admin() returns boolean language sql stable security definer set search_path=public as $$
        select exists(select 1 from profiles where id=auth.uid() and role='super_admin') $$;
      create function public.my_office_id() returns bigint language sql stable security definer set search_path=public as $$
        select office_id from profiles where id=auth.uid() $$;
      create function public.can_access_client(p_client_id bigint) returns boolean language sql stable security definer set search_path=public as $$
        select is_super_admin() or exists(select 1 from clients where id=p_client_id and ((is_staff() and office_id=my_office_id()) or auth_user_id=auth.uid())) $$;
      create table public.notifications (
        id uuid primary key default gen_random_uuid(), client_id bigint, user_id uuid,
        type text not null default 'general', title text, message text, route text,
        metadata jsonb default '{}'::jsonb, is_read boolean not null default false,
        okundu boolean not null default false, created_at timestamptz default now(), audience text not null default 'admin'
      );
      alter table public.notifications enable row level security;
      grant select, insert, update, delete on public.notifications to authenticated;
      grant all on public.notifications to service_role;
      create policy notifications_service_all on public.notifications for all to public using (true) with check (true);
    `)
    await db.exec(sql)
    await db.exec(`
      insert into public.notifications(client_id,audience,type,title) values
        (1,'client','info','client1'), (2,'client','info','client2'),
        (1,'admin','etebligat','admin1'), (2,'admin','etebligat','admin2'),
        (null,'admin','borc_cron','unscoped');
    `)
    const oturum = async id => db.exec(`reset role; select set_config('test.role','authenticated',false); select set_config('test.user','${id}',false); set role authenticated`)
    const basliklar = async () => (await db.query('select title from public.notifications order by title')).rows.map(row => row.title)
    await oturum(kullanici.musteri1)
    assert.deepEqual(await basliklar(), ['client1'])
    await db.query("update public.notifications set is_read=true where title='client1'")
    assert.equal((await db.query("select is_read from public.notifications where title='client1'")).rows[0].is_read, true)
    assert.equal((await db.query("update public.notifications set is_read=true where title='client2' returning id")).rows.length, 0)
    await assert.rejects(db.query("update public.notifications set title='degisti' where title='client1'"), /Yalnızca bildirim/)
    await assert.rejects(db.query("insert into public.notifications(client_id,audience,type,title) values (2,'admin','client_message','sahte')"), /row-level security/)
    await assert.rejects(db.query("insert into public.notifications(client_id,audience,type,title) values (1,'admin','etebligat','sahte')"), /row-level security/)
    const gonderilen = await db.query("insert into public.notifications(client_id,audience,type,title) values (1,'admin','client_message','mesaj') returning title, created_by")
    assert.deepEqual(gonderilen.rows, [{ title: 'mesaj', created_by: kullanici.musteri1 }])
    await oturum(kullanici.musteri2)
    assert.deepEqual(await basliklar(), ['client2'])
    await oturum(kullanici.personel1)
    assert.deepEqual(await basliklar(), ['admin1', 'client1', 'mesaj'])
    assert.equal((await db.query("update public.notifications set is_read=true where title='client1' returning id")).rows.length, 0)
    await assert.rejects(db.query("insert into public.notifications(client_id,title) values (2,'farkli ofis')"), /row-level security/)
    await db.query("insert into public.notifications(title) values ('ofis1')")
    assert.equal((await db.query("select metadata->>'office_id' as office from public.notifications where title='ofis1'")).rows[0].office, '1')
    await oturum(kullanici.personel2)
    assert.deepEqual(await basliklar(), ['admin2', 'client2'])
    await oturum(kullanici.yonetici)
    assert.deepEqual(await basliklar(), ['admin1', 'admin2', 'client1', 'client2', 'mesaj', 'ofis1', 'unscoped'])
    assert.equal((await db.query("update public.notifications set is_read=true where title='client2' returning id")).rows.length, 0)
    await db.exec('reset role; set role anon')
    await assert.rejects(db.query('select * from public.notifications'), /permission denied/)
    console.log('Bildirim RLS: iki ofis, müşteriler, personel ve yönetici testleri geçti')
  } finally {
    await db.close()
  }
}

main().catch(error => { console.error(error); process.exitCode = 1 })
