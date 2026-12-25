-- Müşteri Devir Gelen / Devir Giden tarihleri
--
-- transfer_date         = MÜŞTERİ DEVİR GELEN  (başka muhasebeciden devir alınma)
-- transfer_out_date     = MÜŞTERİ DEVİR GİDEN  (müşterinin bizden ayrılma/devir)
--
-- Davranış:
--   * Devir Gelen tarihi, beyan listelerinde "yeni açılış tarihi" gibi çalışır:
--     bu aydan ÖNCEKİ dönemler beyan matrisinde "açılmadı" olarak görünür.
--   * Devir Giden tarihi, "işyeri kapanışı" gibi çalışır: bu aydan SONRAKİ
--     dönemler beyan matrisinde kapalı sayılır.

alter table public.clients
  add column if not exists transfer_out_date date;

comment on column public.clients.transfer_date is
  'Müşteri devir gelen tarihi: başka muhasebeciden devir alınma. Beyan listeleri bu aydan itibaren hazırlanır (yeni açılış gibi).';

comment on column public.clients.transfer_out_date is
  'Müşteri devir giden tarihi: müşterinin devredilmesi/ayrılması. Bu aydan sonraki dönemler beyan listelerinde kapalı sayılır (işyeri kapanışı gibi).';
