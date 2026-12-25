-- E-Posta Otomatik Bildirim opt-out
-- WhatsApp otomatik bildirim opt-out'u (whatsapp_opt_out) gibi yalnızca
-- OTOMATİK hatırlatmaları kapatır; manuel gönderimler etkilenmez.
-- Çalıştırın: Supabase SQL Editor > New query > Run
ALTER TABLE clients ADD COLUMN IF NOT EXISTS email_opt_out BOOLEAN NOT NULL DEFAULT FALSE;

-- Değişikliği PostgREST şema önbelleğine bildir (REST 404/400 görülürse)
NOTIFY pgrst, 'reload schema';
