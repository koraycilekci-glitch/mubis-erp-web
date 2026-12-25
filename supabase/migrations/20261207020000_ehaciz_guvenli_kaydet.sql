alter table public.ehaciz_sonuclari
  alter column son_basarili_sorgu drop not null,
  add column if not exists son_sorgu_baslangici timestamptz,
  add column if not exists son_hata text;

create table if not exists public.ehaciz_bildiri_durumlari (
  client_id bigint not null references public.clients(id) on delete cascade,
  tur text not null check (tur in ('arac', 'banka')),
  bildiri_no text not null,
  son_kesin_durum text not null check (son_kesin_durum in ('aktif', 'kaldirildi', 'bilinmiyor')),
  aktivasyon_no integer not null default 0 check (aktivasyon_no >= 0),
  son_gorulme timestamptz not null default now(),
  primary key (client_id, tur, bildiri_no)
);

create table if not exists public.ehaciz_uyari_kuyrugu (
  client_id bigint not null,
  tur text not null,
  bildiri_no text not null,
  aktivasyon_no integer not null,
  olusturulma timestamptz not null default now(),
  primary key (client_id, tur, bildiri_no, aktivasyon_no),
  foreign key (client_id, tur, bildiri_no) references public.ehaciz_bildiri_durumlari(client_id, tur, bildiri_no) on delete cascade
);

alter table public.ehaciz_bildiri_durumlari enable row level security;
alter table public.ehaciz_uyari_kuyrugu enable row level security;
revoke all on public.ehaciz_bildiri_durumlari, public.ehaciz_uyari_kuyrugu from public, anon, authenticated;
grant all on public.ehaciz_bildiri_durumlari, public.ehaciz_uyari_kuyrugu to service_role;

create or replace function public.ehaciz_sonucunu_kaydet(
  p_client_id bigint,
  p_tur text,
  p_sorgu_baslangici timestamptz,
  p_sonuc jsonb
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  onceki_baslangic timestamptz;
  kayit jsonb;
  detay jsonb;
  v_bildiri_no text;
  bildiri_nolari text[] := array[]::text[];
  kayitlar jsonb;
  toplam integer;
  yeni_aktif integer := 0;
  aktif boolean;
  bilinmiyor boolean;
  mevcut_durum text;
  onceki_durum text;
  aktivasyon integer;
begin
  if p_client_id is null or p_tur not in ('arac', 'banka') or p_tur is null
    or p_sorgu_baslangici is null or p_sorgu_baslangici > clock_timestamp()
    or p_sorgu_baslangici < clock_timestamp() - interval '1 day' then
    raise exception 'Sorgu bilgileri doğrulanamadı.';
  end if;
  if not exists (select 1 from public.clients where id = p_client_id) then
    raise exception 'Müşteri doğrulanamadı.';
  end if;
  if jsonb_typeof(p_sonuc) is distinct from 'object'
    or p_sonuc->>'tur' is distinct from p_tur
    or jsonb_typeof(p_sonuc->'kayitlar') is distinct from 'array'
    or jsonb_typeof(p_sonuc->'toplam') is distinct from 'number'
    or (p_sonuc->>'toplam') !~ '^(0|[1-9][0-9]{0,4})$' then
    raise exception 'Haciz sonucu doğrulanamadı.';
  end if;
  kayitlar := p_sonuc->'kayitlar';
  toplam := (p_sonuc->>'toplam')::integer;
  if toplam <> jsonb_array_length(kayitlar) or toplam > 10000
    or (toplam = 0 and p_sonuc->'bosDogrulandi' is distinct from 'true'::jsonb) then
    raise exception 'Haciz listesinin tamamı doğrulanamadı.';
  end if;
  for kayit in select value from jsonb_array_elements(kayitlar) loop
    v_bildiri_no := btrim(coalesce(kayit->>'bildiriNo', ''));
    if jsonb_typeof(kayit) is distinct from 'object'
      or v_bildiri_no = '' or length(v_bildiri_no) > 200
      or v_bildiri_no = any(bildiri_nolari)
      or btrim(coalesce(kayit->>'vergiDairesi', '')) = ''
      or btrim(coalesce(kayit->>'tutar', '')) = ''
      or jsonb_typeof(kayit->'detaylar') is distinct from 'array' then
      raise exception 'Haciz bildirisi doğrulanamadı.';
    end if;
    if jsonb_array_length(kayit->'detaylar') = 0 or jsonb_array_length(kayit->'detaylar') > 10000 then
      raise exception 'Haciz bildirisi detayları doğrulanamadı.';
    end if;
    for detay in select value from jsonb_array_elements(kayit->'detaylar') loop
      if jsonb_typeof(detay) is distinct from 'object'
        or btrim(coalesce(detay->>'bildiriNo', '')) <> v_bildiri_no
        or coalesce(detay->>'durumSinifi', '') not in ('aktif', 'kaldirildi', 'bilinmiyor') then
        raise exception 'Haciz bildirisi detayı doğrulanamadı.';
      end if;
    end loop;
    bildiri_nolari := array_append(bildiri_nolari, v_bildiri_no);
  end loop;
  perform pg_advisory_xact_lock(hashtextextended('ehaciz:' || p_client_id::text || ':' || p_tur, 0));
  select son_sorgu_baslangici
    into onceki_baslangic
    from public.ehaciz_sonuclari
    where client_id = p_client_id and tur = p_tur
    for update;
  if onceki_baslangic is not null and p_sorgu_baslangici <= onceki_baslangic then
    raise exception 'Daha yeni bir haciz sorgusu zaten kaydedildi.';
  end if;
  if exists (
    select 1 from public.ehaciz_bildiri_durumlari d
    where d.client_id = p_client_id and d.tur = p_tur
      and d.son_kesin_durum = 'aktif'
      and not (d.bildiri_no = any(bildiri_nolari))
  ) then
    raise exception 'Önceki aktif haciz bildirisi yeni listede doğrulanamadı.';
  end if;
  for kayit in select value from jsonb_array_elements(kayitlar) loop
    v_bildiri_no := btrim(kayit->>'bildiriNo');
    select exists (select 1 from jsonb_array_elements(kayit->'detaylar') d where d->>'durumSinifi' = 'aktif'),
           exists (select 1 from jsonb_array_elements(kayit->'detaylar') d where d->>'durumSinifi' = 'bilinmiyor')
      into aktif, bilinmiyor;
    mevcut_durum := case when aktif then 'aktif' when bilinmiyor then 'bilinmiyor' else 'kaldirildi' end;
    select d.son_kesin_durum, d.aktivasyon_no into onceki_durum, aktivasyon
      from public.ehaciz_bildiri_durumlari d
      where d.client_id = p_client_id and d.tur = p_tur and d.bildiri_no = v_bildiri_no
      for update;
    onceki_durum := coalesce(onceki_durum, 'bilinmiyor');
    aktivasyon := coalesce(aktivasyon, 0);
    if mevcut_durum = 'aktif' and onceki_durum <> 'aktif' then
      aktivasyon := aktivasyon + 1;
      yeni_aktif := yeni_aktif + 1;
    end if;
    insert into public.ehaciz_bildiri_durumlari (client_id, tur, bildiri_no, son_kesin_durum, aktivasyon_no, son_gorulme)
      values (p_client_id, p_tur, v_bildiri_no, case when mevcut_durum = 'bilinmiyor' then onceki_durum else mevcut_durum end, aktivasyon, clock_timestamp())
      on conflict (client_id, tur, bildiri_no) do update
        set son_kesin_durum = excluded.son_kesin_durum,
            aktivasyon_no = excluded.aktivasyon_no,
            son_gorulme = excluded.son_gorulme;
    if mevcut_durum = 'aktif' and onceki_durum <> 'aktif' then
      insert into public.ehaciz_uyari_kuyrugu (client_id, tur, bildiri_no, aktivasyon_no)
        values (p_client_id, p_tur, v_bildiri_no, aktivasyon);
    end if;
  end loop;
  insert into public.ehaciz_sonuclari (client_id, tur, kayitlar, son_basarili_sorgu, son_sorgu_baslangici)
    values (p_client_id, p_tur, kayitlar, clock_timestamp(), p_sorgu_baslangici)
    on conflict (client_id, tur) do update
      set kayitlar = excluded.kayitlar,
          son_basarili_sorgu = excluded.son_basarili_sorgu,
          son_sorgu_baslangici = excluded.son_sorgu_baslangici,
          son_hata = null;
  return jsonb_build_object('toplam', toplam, 'yeni_aktif', yeni_aktif);
end;
$$;

revoke all on function public.ehaciz_sonucunu_kaydet(bigint, text, timestamptz, jsonb) from public, anon, authenticated;
grant execute on function public.ehaciz_sonucunu_kaydet(bigint, text, timestamptz, jsonb) to service_role;

create or replace function public.ehaciz_hatayi_kaydet(
  p_client_id bigint,
  p_tur text,
  p_sorgu_baslangici timestamptz
) returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  guncellendi boolean;
begin
  if p_client_id is null or p_tur not in ('arac', 'banka') or p_tur is null
    or p_sorgu_baslangici is null or p_sorgu_baslangici > clock_timestamp()
    or p_sorgu_baslangici < clock_timestamp() - interval '1 day'
    or not exists (select 1 from public.clients where id = p_client_id) then
    raise exception 'Sorgu bilgileri doğrulanamadı.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('ehaciz:' || p_client_id::text || ':' || p_tur, 0));
  insert into public.ehaciz_sonuclari (client_id, tur, kayitlar, son_basarili_sorgu, son_sorgu_baslangici, son_hata)
    values (p_client_id, p_tur, '[]'::jsonb, null, p_sorgu_baslangici, 'Sorgu doğrulanamadı.')
    on conflict (client_id, tur) do update
      set son_sorgu_baslangici = excluded.son_sorgu_baslangici,
          son_hata = excluded.son_hata
      where public.ehaciz_sonuclari.son_sorgu_baslangici is null
        or public.ehaciz_sonuclari.son_sorgu_baslangici < excluded.son_sorgu_baslangici
    returning true into guncellendi;
  return coalesce(guncellendi, false);
end;
$$;

revoke all on function public.ehaciz_hatayi_kaydet(bigint, text, timestamptz) from public, anon, authenticated;
grant execute on function public.ehaciz_hatayi_kaydet(bigint, text, timestamptz) to service_role;
