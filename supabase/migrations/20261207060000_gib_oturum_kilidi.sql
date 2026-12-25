create table if not exists public.gib_oturum_kilitleri (
  client_id bigint primary key references public.clients(id) on delete cascade,
  kilit_id uuid not null unique,
  baslangic timestamptz not null default clock_timestamp()
);

alter table public.gib_oturum_kilitleri enable row level security;
revoke all on public.gib_oturum_kilitleri from public, anon, authenticated;
grant all on public.gib_oturum_kilitleri to service_role;

create or replace function public.gib_oturum_kilidi_al(p_client_id bigint, p_kilit_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  alindi bigint;
begin
  if p_client_id is null or p_client_id <= 0 or p_kilit_id is null then
    raise exception 'GİB oturum kilidi doğrulanamadı.';
  end if;
  insert into public.gib_oturum_kilitleri (client_id, kilit_id)
    values (p_client_id, p_kilit_id)
    on conflict (client_id) do nothing
    returning client_id into alindi;
  return alindi is not null;
end;
$$;

create or replace function public.gib_oturum_kilidi_birak(p_client_id bigint, p_kilit_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  birakildi bigint;
begin
  if p_client_id is null or p_client_id <= 0 or p_kilit_id is null then
    raise exception 'GİB oturum kilidi doğrulanamadı.';
  end if;
  delete from public.gib_oturum_kilitleri
    where client_id = p_client_id and kilit_id = p_kilit_id
    returning client_id into birakildi;
  return birakildi is not null;
end;
$$;

revoke all on function public.gib_oturum_kilidi_al(bigint, uuid) from public, anon, authenticated;
revoke all on function public.gib_oturum_kilidi_birak(bigint, uuid) from public, anon, authenticated;
grant execute on function public.gib_oturum_kilidi_al(bigint, uuid) to service_role;
grant execute on function public.gib_oturum_kilidi_birak(bigint, uuid) to service_role;
