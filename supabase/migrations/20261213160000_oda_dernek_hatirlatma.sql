-- Bağlı olduğu Oda / Dernek + yıllık aidat hatırlatması
--
-- oda_dernek        : 'ticaret_odasi' | 'dernek' | 'sanayi_odasi' | 'esnaf_odasi' | 'yok'
--                     Varsayılan: şirketler 'ticaret_odasi', şahıslar 'dernek'
--                     (uygulama tarafında müşteri türüne göre otomatik önerilir;
--                      boş/NULL ise tip'e göre davranılır)
-- oda_hatirlatma    : true ise yıllık aidat hatırlatma mesajları gönderilir
--
-- Hatırlatma takvimi (20 ve 30. günler, sabah 10:00):
--   * Ticaret Odası  : Haziran ve Ekim
--   * Dernek         : Ocak
-- Mesaj WhatsApp ile gönderilir (WA işaretli tüm numaralara).

alter table public.clients
  add column if not exists oda_dernek text,
  add column if not exists oda_hatirlatma boolean not null default false;

comment on column public.clients.oda_dernek is
  'Bağlı olduğu oda/dernek: ticaret_odasi | dernek | sanayi_odasi | esnaf_odasi | yok';

comment on column public.clients.oda_hatirlatma is
  'Yıllık oda/dernek aidat hatırlatma mesajları gönderilsin mi (WhatsApp)';

-- Gönderim kaydı: aynı müşteriye aynı yıl+ay+oda türü için tekrar mesaj gitmesin
create table if not exists public.oda_hatirlatma_log (
  id bigserial primary key,
  client_id bigint not null references public.clients(id) on delete cascade,
  yil integer not null,
  ay integer not null check (ay between 1 and 12),
  oda_turu text not null,
  gonderim_ts timestamptz not null default now(),
  kanal text not null default 'whatsapp',
  hedef text,
  durum text not null default 'gonderildi',
  hata text,
  unique (client_id, yil, ay, oda_turu, kanal)
);

comment on table public.oda_hatirlatma_log is
  'Oda/dernek aidat hatırlatma gönderim kayıtları (mükerrer gönderimi engeller)';

create index if not exists oda_hatirlatma_log_client_idx
  on public.oda_hatirlatma_log (client_id, yil);

alter table public.oda_hatirlatma_log enable row level security;

-- Yalnızca servis rolü yazar/okur (VPS cron + admin raporları service key ile çalışır)
drop policy if exists oda_hatirlatma_log_servis on public.oda_hatirlatma_log;
create policy oda_hatirlatma_log_servis on public.oda_hatirlatma_log
  for all using (false) with check (false);

revoke all on public.oda_hatirlatma_log from anon, authenticated;
