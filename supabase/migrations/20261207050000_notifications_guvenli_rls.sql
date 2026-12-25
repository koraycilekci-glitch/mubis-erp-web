revoke all privileges on table public.notifications from public, anon, authenticated;
grant select, insert, update, delete on table public.notifications to authenticated;
grant all privileges on table public.notifications to service_role;

alter table public.notifications add column if not exists created_by uuid references auth.users(id) on delete set null;

create or replace function public.notifications_koruma()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.role() = 'authenticated' then
    if tg_op = 'INSERT' then
      new.created_by := auth.uid();
      if public.is_staff() and not public.is_super_admin() and new.client_id is null and not (coalesce(new.metadata, '{}'::jsonb) ? 'office_id') then
        new.metadata := coalesce(new.metadata, '{}'::jsonb) || jsonb_build_object('office_id', public.my_office_id());
      end if;
    else
      if new.created_by is distinct from old.created_by then
        raise exception 'Bildirim sahibi değiştirilemez' using errcode = '42501';
      end if;
      if not public.is_staff() and (to_jsonb(new) - array['is_read', 'okundu']) is distinct from (to_jsonb(old) - array['is_read', 'okundu']) then
        raise exception 'Yalnızca bildirim okunma durumu değiştirilebilir' using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists notifications_koruma on public.notifications;
create trigger notifications_koruma before insert or update on public.notifications
  for each row execute function public.notifications_koruma();

drop policy if exists notif_delete on public.notifications;
drop policy if exists notif_insert on public.notifications;
drop policy if exists notif_select on public.notifications;
drop policy if exists notif_update on public.notifications;
drop policy if exists notifications_admin_select on public.notifications;
drop policy if exists notifications_client_select on public.notifications;
drop policy if exists notifications_service_all on public.notifications;

create policy notifications_guvenli_select on public.notifications for select to authenticated using (
  public.is_super_admin()
  or (public.is_staff() and (
    (client_id is not null and public.can_access_client(client_id))
    or (client_id is null and metadata->>'office_id' = public.my_office_id()::text)
  ))
  or (not public.is_staff() and (
    (audience = 'client' and (
      (client_id is not null and public.can_access_client(client_id) and (user_id is null or user_id = auth.uid()))
      or (client_id is null and user_id = auth.uid())
    ))
    or (audience = 'admin' and created_by = auth.uid() and client_id is not null and public.can_access_client(client_id))
  ))
);

create policy notifications_guvenli_insert on public.notifications for insert to authenticated with check (
  public.is_super_admin()
  or (public.is_staff() and (
    (client_id is not null and public.can_access_client(client_id))
    or (client_id is null and metadata->>'office_id' = public.my_office_id()::text)
  ))
  or (not public.is_staff() and audience = 'admin' and type in ('client_message', 'fatura_talep', 'kira_artisi', 'kira_yenileme')
    and user_id is null and client_id is not null and public.can_access_client(client_id))
);

create policy notifications_guvenli_update on public.notifications for update to authenticated using (
  (public.is_staff() and audience = 'admin' and (
    public.is_super_admin()
    or (client_id is not null and public.can_access_client(client_id))
    or (client_id is null and metadata->>'office_id' = public.my_office_id()::text)
  ))
  or (not public.is_staff() and audience = 'client' and (
    (client_id is not null and public.can_access_client(client_id) and (user_id is null or user_id = auth.uid()))
    or (client_id is null and user_id = auth.uid())
  ))
) with check (
  (public.is_staff() and audience = 'admin' and (
    public.is_super_admin()
    or (client_id is not null and public.can_access_client(client_id))
    or (client_id is null and metadata->>'office_id' = public.my_office_id()::text)
  ))
  or (not public.is_staff() and audience = 'client' and (
    (client_id is not null and public.can_access_client(client_id) and (user_id is null or user_id = auth.uid()))
    or (client_id is null and user_id = auth.uid())
  ))
);

create policy notifications_guvenli_delete on public.notifications for delete to authenticated using (
  public.is_staff() and audience = 'admin' and (
    public.is_super_admin()
    or (client_id is not null and public.can_access_client(client_id))
    or (client_id is null and metadata->>'office_id' = public.my_office_id()::text)
  )
);
