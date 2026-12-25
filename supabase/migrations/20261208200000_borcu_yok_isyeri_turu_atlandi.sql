-- Borcu yok taleplerinde:
--  * mükellefiyet yazısı için işyeri türü (Merkez/Şube) kolonu
--  * telefon güncelleme nedeniyle atlanan talepler için 'atlandi' durumu
-- Bu migration ilk kurulumdan sonra da güvenle çalıştırılabilir (idempotent).

alter table public.borcu_yok_talepleri
  add column if not exists isyeri_turu text;

alter table public.borcu_yok_talepleri
  drop constraint if exists borcu_yok_talepleri_durum_check;

alter table public.borcu_yok_talepleri
  add constraint borcu_yok_talepleri_durum_check
  check (durum in ('bekliyor', 'cevaplandi', 'hata', 'atlandi'));
