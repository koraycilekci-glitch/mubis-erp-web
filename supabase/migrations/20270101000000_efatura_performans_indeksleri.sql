-- e-Fatura sorgulama/yükleme performansı:
-- efatura_kdv_detay silme/güncelleme ve RLS kontrolü fatura_id ile yapılır;
-- bu kolonda indeks yoktu. Ayrıca müşteri + tarih sıralı liste sorguları
-- için bileşik indeks eklenir (RLS politikaları değiştirilmez).

create index if not exists efatura_kdv_detay_fatura_id_idx
  on public.efatura_kdv_detay (fatura_id);

create index if not exists efatura_faturalar_client_tarih_idx
  on public.efatura_faturalar (client_id, tarih desc);

notify pgrst, 'reload schema';
