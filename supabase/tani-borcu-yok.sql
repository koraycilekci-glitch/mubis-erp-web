-- TANI: Yalnızca okuma yapar, hiçbir şeyi değiştirmez.
-- Supabase > SQL Editor'de çalıştırıp çıkan tabloyu bana iletin.
select
  current_database()                                        as veritabani,
  current_user                                              as kullanici,
  to_regclass('public.borcu_yok_talepleri')                  as tablo_var_mi,
  to_regclass('public.ehaciz_sonuclari')                     as ehaciz_tablo,
  (select count(*) from information_schema.columns
     where table_schema = 'public' and table_name = 'borcu_yok_talepleri') as kolon_sayisi;

-- PostgREST şema önbelleğini yenile (zararsız, tek başına çalıştırılabilir)
notify pgrst, 'reload schema';
