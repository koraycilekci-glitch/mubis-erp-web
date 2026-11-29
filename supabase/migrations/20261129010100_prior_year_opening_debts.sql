begin;

alter table public.accounting_fees
  add column if not exists onceki_borc_yillari jsonb not null default '{}'::jsonb;

create or replace function public.onceki_yil_borcu_kaydet(
  p_client_id bigint,
  p_yil integer,
  p_tutar numeric
) returns public.accounting_fees
language plpgsql security invoker set search_path = '' as $$
declare
  kayit public.accounting_fees;
  tahsilat numeric;
begin
  if not coalesce(public.is_super_admin() or (public.is_staff() and public.can_access_client(p_client_id)), false) then
    raise exception 'Önceki dönem borcu düzenleme yetkisi yok' using errcode = '42501';
  end if;
  if p_yil is null or p_yil not between 1900 and 2025 or p_tutar is null or p_tutar < 0
     or p_tutar::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'Geçersiz borç yılı veya tutarı' using errcode = '22023';
  end if;

  insert into public.accounting_fees (client_id, onceki_borc_yillari)
    values (p_client_id, '{}'::jsonb)
    on conflict (client_id) do nothing;
  select * into kayit from public.accounting_fees where client_id = p_client_id for update;
  if not found then
    raise exception 'Muhasebe ücreti kaydına erişilemiyor' using errcode = '42501';
  end if;

  if coalesce(kayit.onceki_donem_borc, 0) <> 0 or exists (
    select 1 from public.payments
    where client_id = p_client_id and donem = 'Onceki Donem'
      and durum is distinct from 'reddedildi'
  ) then
    raise exception 'Yılı belirtilmemiş önceki borç veya ödeme var; önce bu kayıtları inceleyin.' using errcode = '23514';
  end if;

  if exists (
    select 1 from public.payments
    where client_id = p_client_id and durum is distinct from 'reddedildi'
      and (durum in ('onaylandi', 'uygulandi', 'alindi') or durum is null or odeme_kanali = 'manuel')
      and (donem like p_yil::text || '-%' or donem = 'Defter Tasdik ' || p_yil::text)
  ) then
    raise exception 'Bu yıl için aylık veya tasdik ödemeleri var; manuel borç bunları geçersiz kılamaz.' using errcode = '23514';
  end if;
  select coalesce(sum(tutar), 0) into tahsilat from public.payments
    where client_id = p_client_id and donem = 'Onceki Donem ' || p_yil::text
      and durum is distinct from 'reddedildi'
      and (durum in ('onaylandi', 'uygulandi', 'alindi') or durum is null or odeme_kanali = 'manuel');
  if round(p_tutar, 2) < tahsilat then
    raise exception 'Borç tutarı bu yıla kaydedilmiş ödemelerden az olamaz.' using errcode = '23514';
  end if;

  update public.accounting_fees set
    onceki_borc_yillari = coalesce(onceki_borc_yillari, '{}'::jsonb) || jsonb_build_object(p_yil::text, round(p_tutar, 2)),
    updated_at = now()
  where client_id = p_client_id returning * into kayit;
  return kayit;
end;
$$;

revoke all on function public.onceki_yil_borcu_kaydet(bigint, integer, numeric) from public, anon;
grant execute on function public.onceki_yil_borcu_kaydet(bigint, integer, numeric) to authenticated;

create or replace function public.onceki_yil_kalan_borc(
  p_client_id bigint,
  p_yil integer,
  p_exclude_payment_id bigint default null
) returns numeric
language plpgsql security invoker set search_path = '' as $$
declare
  kayit public.accounting_fees;
  musteri public.clients;
  tarifeler jsonb;
  donem text;
  ucret numeric;
  borc numeric := 0;
  tahsilat numeric;
  ay integer;
  aktif_ay integer := 0;
  acilis date;
  kapanis date;
begin
  select * into kayit from public.accounting_fees where client_id = p_client_id for update;
  if not found or kayit.muhasebe_ucreti_var is false then return 0; end if;

  if p_yil <= 2025 then
    if not coalesce(kayit.onceki_borc_yillari, '{}'::jsonb) ? p_yil::text then return 0; end if;
    borc := greatest(round(coalesce(nullif(kayit.onceki_borc_yillari ->> p_yil::text, '')::numeric, 0), 2), 0);
  elsif p_yil >= 2026 then
    select * into musteri from public.clients where id = p_client_id;
    if not found then return 0; end if;
    acilis := case
      when musteri.open_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(T.*)?$' then left(musteri.open_date, 10)::date
      when musteri.open_date ~ '^[0-9]{2}\.[0-9]{2}\.[0-9]{4}$' then to_date(musteri.open_date, 'DD.MM.YYYY')
    end;
    kapanis := case
      when musteri.close_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}(T.*)?$' then left(musteri.close_date, 10)::date
      when musteri.close_date ~ '^[0-9]{2}\.[0-9]{2}\.[0-9]{4}$' then to_date(musteri.close_date, 'DD.MM.YYYY')
    end;
    tarifeler := coalesce(kayit.aylik_tarifeler, '{}'::jsonb);
    if kayit.baslangic_yil between 1000 and 9999 and kayit.baslangic_ay between 1 and 12 and kayit.aylik_ucret is not null then
      tarifeler := jsonb_build_object(kayit.baslangic_yil::text || '-' || lpad(kayit.baslangic_ay::text, 2, '0'), kayit.aylik_ucret) || tarifeler;
    end if;
    for ay in 1..12 loop
      if (acilis is null or make_date(p_yil, ay, 1) >= date_trunc('month', acilis)::date)
         and (kapanis is null or make_date(p_yil, ay, 1) <= date_trunc('month', kapanis)::date) then
        aktif_ay := aktif_ay + 1;
        donem := p_yil::text || '-' || lpad(ay::text, 2, '0');
        select greatest(round(coalesce(nullif(tarifeler ->> anahtar, '')::numeric, 0), 2), 0) into ucret
          from jsonb_object_keys(tarifeler) as anahtar
          where anahtar ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$' and anahtar <= donem
          order by anahtar desc limit 1;
        borc := borc + coalesce(ucret, 0);
      end if;
    end loop;
    if aktif_ay > 0 then
      borc := borc + greatest(round(coalesce(nullif(coalesce(kayit.tasdik_tarifeleri ->> p_yil::text,
        case when kayit.baslangic_yil = p_yil then kayit.defter_tasdik_ucreti::text end), '')::numeric, 0), 2), 0);
    end if;
  else
    return 0;
  end if;

  select coalesce(sum(odeme_kaydi.tutar), 0) into tahsilat from public.payments as odeme_kaydi
    where odeme_kaydi.client_id = p_client_id and odeme_kaydi.id is distinct from p_exclude_payment_id
      and odeme_kaydi.durum is distinct from 'reddedildi'
      and (odeme_kaydi.durum in ('onaylandi', 'uygulandi', 'alindi') or odeme_kaydi.durum is null or odeme_kaydi.odeme_kanali = 'manuel')
      and (
        odeme_kaydi.donem in ('Onceki Donem ' || p_yil::text, 'Önceki Dönem ' || p_yil::text)
        or (p_yil >= 2026 and (odeme_kaydi.donem ~ ('^' || p_yil::text || '-(0[1-9]|1[0-2])$') or odeme_kaydi.donem = 'Defter Tasdik ' || p_yil::text))
      );
  return greatest(round(borc - coalesce(tahsilat, 0), 2), 0);
end;
$$;

create or replace function public.onceki_yil_odemesi_kaydet(
  p_client_id bigint,
  p_yil integer,
  p_tutar numeric,
  p_odeme_tipi text,
  p_odeme_tarihi date,
  p_aciklama text default ''
) returns public.payments
language plpgsql security invoker set search_path = '' as $$
declare
  odeme public.payments;
begin
  if not coalesce(public.is_super_admin() or (public.is_staff() and public.can_access_client(p_client_id)), false) then
    raise exception 'Ödeme kaydetme yetkisi yok' using errcode = '42501';
  end if;
  if p_yil is null or p_yil < 1900 or p_yil >= extract(year from current_date)::integer
     or p_tutar is null or p_tutar <= 0 or p_tutar::text in ('NaN', 'Infinity', '-Infinity')
     or p_odeme_tipi not in ('nakit', 'eft', 'kredi_karti') or p_odeme_tarihi is null then
    raise exception 'Geçersiz ödeme bilgisi' using errcode = '22023';
  end if;
  insert into public.payments
    (client_id, tutar, odeme_tipi, odeme_kanali, durum, aciklama, donem, gateway_ref, odeme_tarihi)
  values
    (p_client_id, round(p_tutar, 2), p_odeme_tipi, 'manuel', 'onaylandi', coalesce(p_aciklama, ''),
     'Onceki Donem ' || p_yil::text, '', p_odeme_tarihi)
  returning * into odeme;
  return odeme;
end;
$$;

create or replace function public.onceki_yil_odemesi_kontrol() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  kalan numeric;
  yil integer;
begin
  if new.donem is null or new.donem !~ '^Onceki Donem [1-9][0-9]{3}$'
     or new.durum = 'reddedildi'
     or not (new.durum in ('onaylandi', 'uygulandi', 'alindi') or new.durum is null or new.odeme_kanali = 'manuel') then
    return new;
  end if;
  if new.tutar is null or new.tutar <= 0 or new.tutar::text in ('NaN', 'Infinity', '-Infinity') then
    raise exception 'Geçersiz ödeme tutarı' using errcode = '22023';
  end if;
  yil := substring(new.donem from '[1-9][0-9]{3}$')::integer;
  if yil >= extract(year from current_date)::integer then
    raise exception 'Yalnızca önceki yıllar için bu ödeme türü kullanılabilir.' using errcode = '22023';
  end if;
  new.tutar := round(new.tutar, 2);
  kalan := public.onceki_yil_kalan_borc(new.client_id, yil, new.id);
  if new.tutar > kalan then
    raise exception 'Ödeme, % yılının kalan borcunu (% TL) aşamaz.', yil, kalan using errcode = '23514';
  end if;
  return new;
end;
$$;

drop trigger if exists payments_onceki_yil_kontrol on public.payments;
create trigger payments_onceki_yil_kontrol
  before insert or update of client_id, tutar, donem, durum, odeme_kanali on public.payments
  for each row execute function public.onceki_yil_odemesi_kontrol();

revoke all on function public.onceki_yil_kalan_borc(bigint, integer, bigint) from public, anon, authenticated;
revoke all on function public.onceki_yil_odemesi_kontrol() from public, anon, authenticated;
revoke all on function public.onceki_yil_odemesi_kaydet(bigint, integer, numeric, text, date, text) from public, anon;
grant execute on function public.onceki_yil_odemesi_kaydet(bigint, integer, numeric, text, date, text) to authenticated;

create or replace function public.onceki_yil_borcu_sil(p_client_id bigint, p_yil integer)
returns public.accounting_fees
language plpgsql security invoker set search_path = '' as $$
declare
  kayit public.accounting_fees;
begin
  if not coalesce(public.is_super_admin() or (public.is_staff() and public.can_access_client(p_client_id)), false) then
    raise exception 'Önceki dönem borcu silme yetkisi yok' using errcode = '42501';
  end if;
  if p_yil is null or p_yil < 1900 or p_yil > 2025 then
    raise exception 'Yalnızca 2025 ve öncesi elle girilen borçlar silinebilir' using errcode = '22023';
  end if;
  select * into kayit from public.accounting_fees where client_id = p_client_id for update;
  if not found then raise exception 'Muhasebe ücret kaydı bulunamadı' using errcode = 'P0002'; end if;
  if exists (
    select 1 from public.payments
    where client_id = p_client_id and coalesce(durum, '') <> 'reddedildi'
      and donem in ('Onceki Donem ' || p_yil::text, 'Önceki Dönem ' || p_yil::text)
  ) then
    raise exception 'Bu yıla ait ödeme kaydı varken borç silinemez' using errcode = '23514';
  end if;
  update public.accounting_fees
    set onceki_borc_yillari = coalesce(onceki_borc_yillari, '{}'::jsonb) - p_yil::text,
        updated_at = now()
    where client_id = p_client_id
    returning * into kayit;
  return kayit;
end;
$$;

create or replace function public.defter_tasdik_ucreti_sil(p_client_id bigint, p_yil integer)
returns public.accounting_fees
language plpgsql security invoker set search_path = '' as $$
declare
  kayit public.accounting_fees;
begin
  if not coalesce(public.is_super_admin() or (public.is_staff() and public.can_access_client(p_client_id)), false) then
    raise exception 'Defter tasdik ücreti silme yetkisi yok' using errcode = '42501';
  end if;
  if p_yil is null or p_yil < 1900 or p_yil > 9999 then
    raise exception 'Geçerli bir tasdik yılı seçin' using errcode = '22023';
  end if;
  select * into kayit from public.accounting_fees where client_id = p_client_id for update;
  if not found then raise exception 'Muhasebe ücret kaydı bulunamadı' using errcode = 'P0002'; end if;
  if exists (
    select 1 from public.payments
    where client_id = p_client_id and coalesce(durum, '') <> 'reddedildi'
      and (donem = 'Defter Tasdik ' || p_yil::text
        or (donem = 'Defter Tasdik' and odeme_tarihi is not null and extract(year from odeme_tarihi) = p_yil))
  ) then
    raise exception 'Bu yıla ait defter tasdik ödemesi varken ücret silinemez' using errcode = '23514';
  end if;
  update public.accounting_fees
    set tasdik_tarifeleri = coalesce(tasdik_tarifeleri, '{}'::jsonb) - p_yil::text,
        defter_tasdik_ucreti = case when baslangic_yil = p_yil then 0 else defter_tasdik_ucreti end,
        updated_at = now()
    where client_id = p_client_id
    returning * into kayit;
  return kayit;
end;
$$;

revoke all on function public.onceki_yil_borcu_sil(bigint, integer) from public, anon;
revoke all on function public.defter_tasdik_ucreti_sil(bigint, integer) from public, anon;
grant execute on function public.onceki_yil_borcu_sil(bigint, integer) to authenticated;
grant execute on function public.defter_tasdik_ucreti_sil(bigint, integer) to authenticated;

commit;
