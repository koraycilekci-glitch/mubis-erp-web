-- Ödeme Takip ve Aylık Beyan Takip verilerini silinmeye/değişmeye karşı yedekler.
-- Her silme veya değişiklik öncesi kaydın eski hali public.veri_yedekleri tablosuna
-- otomatik kopyalanır. Sayfada bir hata olsa bile veri buradan geri yüklenebilir.
--
-- Kapsam:
--   payments          -> modul 'odeme-takip'       (silme / değişiklik)
--   accounting_fees   -> modul 'odeme-takip'       (silme / değişiklik)
--   clients.beyan_durumlari -> modul 'aylik-beyan-takip' (silme / değişiklik)
--
-- Geri yükleme: public.veri_yedegi_geri_yukle(p_yedek_id) RPC'si.

begin;

create table if not exists public.veri_yedekleri (
  id bigserial primary key,
  modul text not null,
  tablo text not null,
  kayit_id text,
  islem text not null,
  veri jsonb not null,
  olusturma timestamptz not null default now()
);

create index if not exists veri_yedekleri_modul_idx
  on public.veri_yedekleri (modul, olusturma desc);
create index if not exists veri_yedekleri_kayit_idx
  on public.veri_yedekleri (modul, tablo, kayit_id, olusturma desc);

alter table public.veri_yedekleri enable row level security;

drop policy if exists veri_yedekleri_staff_select on public.veri_yedekleri;
create policy veri_yedekleri_staff_select on public.veri_yedekleri
for select to authenticated
using (public.is_super_admin() or public.is_staff());

-- İstemci doğrudan yedek yazamaz/silemez; yalnızca trigger (security definer) yazar,
-- geri yükleme RPC (security definer) üzerinden yapılır.
revoke insert, update, delete on public.veri_yedekleri from anon, authenticated;
grant select on public.veri_yedekleri to authenticated;
grant usage, select on sequence public.veri_yedekleri_id_seq to authenticated;

-- ------------------------------------------------------------
-- Yedekleme trigger fonksiyonu
-- ------------------------------------------------------------
create or replace function public.veri_yedekle()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_modul text;
  v_kayit_id text;
  v_veri jsonb;
  v_islem text;
begin
  if TG_TABLE_NAME = 'payments' then
    v_modul := 'odeme-takip';
    v_veri := to_jsonb(OLD);
    v_kayit_id := OLD.id::text;
    v_islem := case when TG_OP = 'DELETE' then 'silme' else 'degisiklik' end;
  elsif TG_TABLE_NAME = 'accounting_fees' then
    v_modul := 'odeme-takip';
    v_veri := to_jsonb(OLD);
    v_kayit_id := OLD.client_id::text;
    v_islem := case when TG_OP = 'DELETE' then 'silme' else 'degisiklik' end;
  elsif TG_TABLE_NAME = 'clients' then
    v_modul := 'aylik-beyan-takip';
    v_veri := jsonb_build_object(
      'id', OLD.id,
      'name', OLD.name,
      'company', OLD.company,
      'beyan_durumlari', OLD.beyan_durumlari
    );
    v_kayit_id := OLD.id::text;
    v_islem := case when TG_OP = 'DELETE' then 'silme' else 'degisiklik' end;
  else
    return case when TG_OP = 'DELETE' then OLD else NEW end;
  end if;

  insert into public.veri_yedekleri (modul, tablo, kayit_id, islem, veri)
  values (v_modul, TG_TABLE_NAME, v_kayit_id, v_islem, v_veri);

  -- Tablo sismesin: aynı kayıt için son 30 yedeği tut.
  delete from public.veri_yedekleri y
  where y.modul = v_modul and y.tablo = TG_TABLE_NAME and y.kayit_id = v_kayit_id
    and y.id not in (
      select id from public.veri_yedekleri z
      where z.modul = v_modul and z.tablo = TG_TABLE_NAME and z.kayit_id = v_kayit_id
      order by z.olusturma desc, z.id desc
      limit 30
    );

  return case when TG_OP = 'DELETE' then OLD else NEW end;
end;
$$;

drop trigger if exists trg_payments_veri_yedekle on public.payments;
create trigger trg_payments_veri_yedekle
  before delete or update on public.payments
  for each row execute function public.veri_yedekle();

drop trigger if exists trg_accounting_fees_veri_yedekle on public.accounting_fees;
create trigger trg_accounting_fees_veri_yedekle
  before delete or update on public.accounting_fees
  for each row execute function public.veri_yedekle();

drop trigger if exists trg_clients_beyan_yedekle on public.clients;
create trigger trg_clients_beyan_yedekle
  before update of beyan_durumlari on public.clients
  for each row
  when (OLD.beyan_durumlari is distinct from NEW.beyan_durumlari)
  execute function public.veri_yedekle();

drop trigger if exists trg_clients_beyan_silme_yedekle on public.clients;
create trigger trg_clients_beyan_silme_yedekle
  before delete on public.clients
  for each row
  when (OLD.beyan_durumlari is not null)
  execute function public.veri_yedekle();

-- ------------------------------------------------------------
-- Geri yükleme RPC
-- ------------------------------------------------------------
create or replace function public.veri_yedegi_geri_yukle(p_yedek_id bigint)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  y public.veri_yedekleri;
  v_row jsonb;
  v_id bigint;
  v_client bigint;
  v_mevcut jsonb;
  v_yeni jsonb;
begin
  if not (public.is_super_admin() or public.is_staff()) then
    raise exception 'Bu işlem için yetkiniz yok';
  end if;

  select * into y from public.veri_yedekleri where id = p_yedek_id;
  if not found then
    raise exception 'Yedek kaydı bulunamadı';
  end if;

  if y.tablo = 'payments' then
    v_row := y.veri;
    v_id := (v_row->>'id')::bigint;
    if exists (select 1 from public.payments where id = v_id) then
      update public.payments set
        client_id = (v_row->>'client_id')::bigint,
        office_id = nullif(v_row->>'office_id', '')::bigint,
        tutar = coalesce((v_row->>'tutar')::numeric, 0),
        odeme_tipi = coalesce(v_row->>'odeme_tipi', 'kredi_karti'),
        odeme_kanali = coalesce(v_row->>'odeme_kanali', 'manuel'),
        durum = coalesce(v_row->>'durum', 'onaylandi'),
        makbuz_url = v_row->>'makbuz_url',
        red_sebebi = v_row->>'red_sebebi',
        aciklama = coalesce(v_row->>'aciklama', ''),
        donem = v_row->>'donem',
        gateway_ref = v_row->>'gateway_ref',
        odeme_tarihi = nullif(v_row->>'odeme_tarihi', '')::date,
        updated_at = now()
      where id = v_id;
    else
      insert into public.payments
        (id, client_id, office_id, tutar, odeme_tipi, odeme_kanali, durum,
         makbuz_url, red_sebebi, aciklama, donem, gateway_ref, odeme_tarihi,
         created_at, updated_at)
      values
        (v_id,
         (v_row->>'client_id')::bigint,
         nullif(v_row->>'office_id', '')::bigint,
         coalesce((v_row->>'tutar')::numeric, 0),
         coalesce(v_row->>'odeme_tipi', 'kredi_karti'),
         coalesce(v_row->>'odeme_kanali', 'manuel'),
         coalesce(v_row->>'durum', 'onaylandi'),
         v_row->>'makbuz_url',
         v_row->>'red_sebebi',
         coalesce(v_row->>'aciklama', ''),
         v_row->>'donem',
         v_row->>'gateway_ref',
         nullif(v_row->>'odeme_tarihi', '')::date,
         coalesce((v_row->>'created_at')::timestamptz, now()),
         now());
      perform setval(
        pg_get_serial_sequence('public.payments', 'id'),
        greatest((select coalesce(max(id), 0) from public.payments), 1)
      );
    end if;
    return jsonb_build_object('ok', true, 'tablo', 'payments', 'kayit_id', v_id::text);

  elsif y.tablo = 'accounting_fees' then
    v_row := y.veri;
    v_client := (v_row->>'client_id')::bigint;
    if exists (select 1 from public.accounting_fees where client_id = v_client) then
      update public.accounting_fees set
        onceki_donem_borc = coalesce((v_row->>'onceki_donem_borc')::numeric, 0),
        defter_tasdik_ucreti = coalesce((v_row->>'defter_tasdik_ucreti')::numeric, 0),
        aylik_ucret = coalesce((v_row->>'aylik_ucret')::numeric, 0),
        muhasebe_ucreti_var = coalesce((v_row->>'muhasebe_ucreti_var')::boolean, true),
        baslangic_ay = coalesce((v_row->>'baslangic_ay')::int, 1),
        baslangic_yil = coalesce((v_row->>'baslangic_yil')::int, 2025),
        notlar = coalesce(v_row->>'notlar', ''),
        aylik_tarifeler = coalesce(v_row->'aylik_tarifeler', '{}'::jsonb),
        tasdik_tarifeleri = coalesce(v_row->'tasdik_tarifeleri', '{}'::jsonb),
        onceki_borc_yillari = coalesce(v_row->'onceki_borc_yillari', '{}'::jsonb),
        updated_at = now()
      where client_id = v_client;
    else
      insert into public.accounting_fees
        (id, client_id, onceki_donem_borc, defter_tasdik_ucreti, aylik_ucret,
         muhasebe_ucreti_var, baslangic_ay, baslangic_yil, notlar,
         aylik_tarifeler, tasdik_tarifeleri, onceki_borc_yillari, updated_at)
      values
        (coalesce((v_row->>'id')::bigint, nextval(pg_get_serial_sequence('public.accounting_fees', 'id'))),
         v_client,
         coalesce((v_row->>'onceki_donem_borc')::numeric, 0),
         coalesce((v_row->>'defter_tasdik_ucreti')::numeric, 0),
         coalesce((v_row->>'aylik_ucret')::numeric, 0),
         coalesce((v_row->>'muhasebe_ucreti_var')::boolean, true),
         coalesce((v_row->>'baslangic_ay')::int, 1),
         coalesce((v_row->>'baslangic_yil')::int, 2025),
         coalesce(v_row->>'notlar', ''),
         coalesce(v_row->'aylik_tarifeler', '{}'::jsonb),
         coalesce(v_row->'tasdik_tarifeleri', '{}'::jsonb),
         coalesce(v_row->'onceki_borc_yillari', '{}'::jsonb),
         now());
      perform setval(
        pg_get_serial_sequence('public.accounting_fees', 'id'),
        greatest((select coalesce(max(id), 0) from public.accounting_fees), 1)
      );
    end if;
    return jsonb_build_object('ok', true, 'tablo', 'accounting_fees', 'kayit_id', v_client::text);

  elsif y.tablo = 'clients' then
    v_row := y.veri;
    v_client := (v_row->>'id')::bigint;
    select beyan_durumlari into v_mevcut from public.clients where id = v_client;
    if not found then
      raise exception 'Yedeği geri yüklenecek müşteri bulunamadı (silinmiş olabilir)';
    end if;
    -- Yedekteki anahtarlar güncel kaydın üzerine yazılır; yedekte olmayan anahtarlar korunur.
    v_yeni := coalesce(v_mevcut, '{}'::jsonb) || coalesce(v_row->'beyan_durumlari', '{}'::jsonb);
    update public.clients set beyan_durumlari = v_yeni where id = v_client;
    return jsonb_build_object('ok', true, 'tablo', 'clients', 'kayit_id', v_client::text);
  end if;

  raise exception 'Bu yedek türü geri yüklenemiyor: %', y.tablo;
end;
$$;

grant execute on function public.veri_yedegi_geri_yukle(bigint) to authenticated;

commit;

-- Not: Supabase SQL Editor bu dosyayı tek seferde çalıştırabilir.
