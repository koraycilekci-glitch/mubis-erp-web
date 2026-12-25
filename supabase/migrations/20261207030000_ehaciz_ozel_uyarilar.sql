create table if not exists public.ehaciz_uyarilari (
  client_id bigint not null,
  tur text not null,
  bildiri_no text not null,
  aktivasyon_no integer not null,
  alici_id uuid not null references auth.users(id) on delete cascade,
  olusturulma timestamptz not null default now(),
  okundu boolean not null default false,
  primary key (client_id, tur, bildiri_no, aktivasyon_no, alici_id),
  foreign key (client_id, tur, bildiri_no, aktivasyon_no)
    references public.ehaciz_uyari_kuyrugu(client_id, tur, bildiri_no, aktivasyon_no) on delete cascade
);

create index if not exists ehaciz_uyarilari_alici_tarih_idx
  on public.ehaciz_uyarilari (alici_id, olusturulma desc);

alter table public.ehaciz_uyarilari enable row level security;
revoke all on public.ehaciz_uyarilari from public, anon, authenticated;
grant select, update (okundu) on public.ehaciz_uyarilari to authenticated;
grant all on public.ehaciz_uyarilari to service_role;

create policy ehaciz_uyarilari_sec on public.ehaciz_uyarilari
  for select to authenticated
  using (alici_id = auth.uid() and public.can_access_client(client_id));

create policy ehaciz_uyarilari_oku on public.ehaciz_uyarilari
  for update to authenticated
  using (alici_id = auth.uid() and public.can_access_client(client_id))
  with check (alici_id = auth.uid() and public.can_access_client(client_id));
