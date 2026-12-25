-- TANI + ONARIM: borcu_yok_talepleri
-- Supabase > SQL Editor'de tamamını çalıştırın.
-- Sonuçtaki değerleri bana iletin.

-- 1) Tablo ve kolonlar
select
  to_regclass('public.borcu_yok_talepleri') as tablo,
  (select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'borcu_yok_talepleri') as kolon_sayisi,
  (select relrowsecurity from pg_class
     where oid = 'public.borcu_yok_talepleri'::regclass) as rls_acik;

-- 2) authenticated rolünün yetkileri (boşsa API tabloyu göremez!)
select grantee, string_agg(privilege_type, ', ' order by privilege_type) as yetkiler
from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'borcu_yok_talepleri'
group by grantee
order by grantee;

-- 3) policies
select policyname, cmd, roles::text
from pg_policies
where schemaname = 'public' and tablename = 'borcu_yok_talepleri';

-- 4) ONARIM: yetkileri yeniden ver + şema önbelleğini tazele
grant select, insert, update on public.borcu_yok_talepleri to authenticated;
grant all on public.borcu_yok_talepleri to service_role;
grant usage, select on sequence public.borcu_yok_talepleri_id_seq to authenticated, service_role;
notify pgrst, 'reload schema';

-- 5) Son durum
select grantee, string_agg(privilege_type, ', ' order by privilege_type) as yetkiler
from information_schema.role_table_grants
where table_schema = 'public' and table_name = 'borcu_yok_talepleri'
  and grantee in ('authenticated', 'service_role')
group by grantee
order by grantee;
