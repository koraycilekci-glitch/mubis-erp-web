-- E-Haciz sonuç tablosu (tek parça kurulum).
-- Supabase > SQL Editor'de tamamını çalıştırın. Tekrar çalıştırılabilir.

create table if not exists public.ehaciz_sonuclari (
  client_id bigint not null references public.clients(id) on delete cascade,
  tur text not null check (tur in ('arac', 'banka')),
  kayitlar jsonb not null default '[]'::jsonb check (jsonb_typeof(kayitlar) = 'array'),
  son_basarili_sorgu timestamptz,
  son_sorgu_baslangici timestamptz,
  son_hata text,
  primary key (client_id, tur)
);

alter table public.ehaciz_sonuclari enable row level security;

drop policy if exists ehaciz_sonuclari_sec on public.ehaciz_sonuclari;
create policy ehaciz_sonuclari_sec on public.ehaciz_sonuclari
  for select to authenticated using (public.can_access_client(client_id));

revoke all on public.ehaciz_sonuclari from anon, authenticated;
grant select on public.ehaciz_sonuclari to authenticated;
grant all on public.ehaciz_sonuclari to service_role;

notify pgrst, 'reload schema';

select to_regclass('public.ehaciz_sonuclari') as tablo,
       (select count(*) from information_schema.columns
          where table_schema = 'public' and table_name = 'ehaciz_sonuclari') as kolon_sayisi;
