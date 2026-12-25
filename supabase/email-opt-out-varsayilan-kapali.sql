-- Otomatik e-posta bildirimleri VARSAYILAN KAPALI
-- Yeni müsterilerde otomatik hatirlatma mailleri kapali acilir; acmak icin
-- musteri kartindaki "E-Posta Otomatik Bildirim" toggle'i acilir.
-- Calistirin: Supabase SQL Editor > New query > Run

-- 1) Kolon varsayilanini kapat (TRUE = opt-out = mail gitmez)
ALTER TABLE clients ALTER COLUMN email_opt_out SET DEFAULT TRUE;

-- 2) Mevcut tum musterileri kapat
UPDATE clients SET email_opt_out = TRUE;

-- 3) PostgREST sema onbelleine bildir
NOTIFY pgrst, 'reload schema';
