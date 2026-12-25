alter table public.etebligat_cron enable row level security;

drop policy if exists "etebligat_cron select" on public.etebligat_cron;
drop policy if exists "etebligat_cron insert" on public.etebligat_cron;
drop policy if exists "etebligat_cron update" on public.etebligat_cron;
drop policy if exists "etebligat_cron delete" on public.etebligat_cron;

revoke all on table public.etebligat_cron from public, anon, authenticated;
grant all on table public.etebligat_cron to service_role;
