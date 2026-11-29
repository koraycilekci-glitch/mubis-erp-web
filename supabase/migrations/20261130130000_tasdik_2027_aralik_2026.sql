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
  v_donem text;
  ucret numeric;
  borc numeric := 0;
  tahsilat numeric;
  tasdik_2027 numeric := 0;
  tahsilat_2027 numeric := 0;
  ay integer;
  aktif_ay integer := 0;
  acilis date;
  kapanis date;
  devir date;
  ay_basi date;
begin
  select * into kayit from public.accounting_fees where client_id = p_client_id for update;
  if not found or kayit.muhasebe_ucreti_var is false then return 0; end if;

  if p_yil <= 2025 and coalesce(kayit.onceki_borc_yillari, '{}'::jsonb) ? p_yil::text then
    borc := greatest(round(coalesce(nullif(kayit.onceki_borc_yillari ->> p_yil::text, '')::numeric, 0), 2), 0);
  elsif p_yil >= 1900 then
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
    devir := musteri.transfer_date;
    tarifeler := coalesce(kayit.aylik_tarifeler, '{}'::jsonb);
    if kayit.baslangic_yil between 1000 and 9999 and kayit.baslangic_ay between 1 and 12 and kayit.aylik_ucret is not null then
      tarifeler := jsonb_build_object(kayit.baslangic_yil::text || '-' || lpad(kayit.baslangic_ay::text, 2, '0'), kayit.aylik_ucret) || tarifeler;
    end if;
    for ay in 1..12 loop
      ay_basi := make_date(p_yil, ay, 1);
      -- Devir tarihi varsa: devir ayı ve sonrası tahakkuk edilir (devir öncesi aylar hariç).
      -- Devir yoksa: açılış ayını izleyen aydan itibaren tahakkuk edilir (açılış ayı ve öncesi hariç).
      if ((devir is not null and ay_basi >= date_trunc('month', devir)::date)
           or (devir is null and (acilis is null or ay_basi > date_trunc('month', acilis)::date)))
         and (kapanis is null or ay_basi <= date_trunc('month', kapanis)::date) then
        aktif_ay := aktif_ay + 1;
        v_donem := p_yil::text || '-' || lpad(ay::text, 2, '0');
        select greatest(round(coalesce(nullif(tarifeler ->> anahtar, '')::numeric, 0), 2), 0) into ucret
          from jsonb_object_keys(tarifeler) as anahtar
          where anahtar ~ '^[1-9][0-9]{3}-(0[1-9]|1[0-2])$' and anahtar <= v_donem
          order by anahtar desc limit 1;
        select least(coalesce(ucret, 0), coalesce(sum(odeme_kaydi.tutar), 0)) into tahsilat
          from public.payments as odeme_kaydi
          where odeme_kaydi.client_id = p_client_id and odeme_kaydi.id is distinct from p_exclude_payment_id
            and odeme_kaydi.durum is distinct from 'reddedildi'
            and (odeme_kaydi.durum in ('onaylandi', 'uygulandi', 'alindi') or odeme_kaydi.durum is null or odeme_kaydi.odeme_kanali = 'manuel')
            and odeme_kaydi.donem = v_donem;
        borc := borc + coalesce(ucret, 0) - tahsilat;
      end if;
    end loop;
    if aktif_ay > 0 and p_yil <> 2027 then
      ucret := greatest(round(coalesce(nullif(coalesce(kayit.tasdik_tarifeleri ->> p_yil::text,
        case when kayit.baslangic_yil = p_yil then kayit.defter_tasdik_ucreti::text end), '')::numeric, 0), 2), 0);
      select least(ucret, coalesce(sum(odeme_kaydi.tutar), 0)) into tahsilat
        from public.payments as odeme_kaydi
        where odeme_kaydi.client_id = p_client_id and odeme_kaydi.id is distinct from p_exclude_payment_id
          and odeme_kaydi.durum is distinct from 'reddedildi'
          and (odeme_kaydi.durum in ('onaylandi', 'uygulandi', 'alindi') or odeme_kaydi.durum is null or odeme_kaydi.odeme_kanali = 'manuel')
          and (odeme_kaydi.donem = 'Defter Tasdik ' || p_yil::text
            or (odeme_kaydi.donem = 'Defter Tasdik' and extract(year from odeme_kaydi.odeme_tarihi) = p_yil));
      borc := borc + ucret - tahsilat;
    end if;
    if p_yil = 2026
       and (acilis is null or date_trunc('month', acilis)::date <= date '2026-12-01')
       and (kapanis is null or date_trunc('month', kapanis)::date >= date '2026-12-01')
       and (devir is null or date_trunc('month', devir)::date <= date '2026-12-01') then
      tasdik_2027 := greatest(round(coalesce(nullif(coalesce(kayit.tasdik_tarifeleri ->> '2027',
        case when kayit.baslangic_yil = 2027 then kayit.defter_tasdik_ucreti::text end), '')::numeric, 0), 2), 0);
      borc := borc + tasdik_2027;
      select least(tasdik_2027, coalesce(sum(odeme_kaydi.tutar), 0)) into tahsilat_2027
        from public.payments as odeme_kaydi
        where odeme_kaydi.client_id = p_client_id and odeme_kaydi.id is distinct from p_exclude_payment_id
          and odeme_kaydi.durum is distinct from 'reddedildi'
          and (odeme_kaydi.durum in ('onaylandi', 'uygulandi', 'alindi') or odeme_kaydi.durum is null or odeme_kaydi.odeme_kanali = 'manuel')
          and odeme_kaydi.donem = 'Defter Tasdik 2027';
    end if;
  else
    return 0;
  end if;

  select coalesce(sum(odeme_kaydi.tutar), 0) into tahsilat from public.payments as odeme_kaydi
    where odeme_kaydi.client_id = p_client_id and odeme_kaydi.id is distinct from p_exclude_payment_id
      and odeme_kaydi.durum is distinct from 'reddedildi'
      and (odeme_kaydi.durum in ('onaylandi', 'uygulandi', 'alindi') or odeme_kaydi.durum is null or odeme_kaydi.odeme_kanali = 'manuel')
      and odeme_kaydi.donem in ('Onceki Donem ' || p_yil::text, 'Önceki Dönem ' || p_yil::text);
  return greatest(round(borc - coalesce(tahsilat, 0) - tahsilat_2027, 2), 0);
end;
$$;

revoke all on function public.onceki_yil_kalan_borc(bigint, integer, bigint) from public, anon, authenticated;
