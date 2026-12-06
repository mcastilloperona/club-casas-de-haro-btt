-- Restrict legacy helpers that are not called by current RLS policies or clients.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
revoke execute on function public.is_admin() from public, anon, authenticated;

-- Notifications must not disclose names, meeting points or route/chat text.
create or replace function club_private.enqueue_push() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_table_name='club_admin_email_jobs' then
    if new.event_type<>'membership_pending' then return new; end if;
    insert into public.club_push_jobs(event_key,subscription_id,kind,title,body)
      select new.event_key,s.id,'admin','Casas de Haro BTT','Tienes novedades. Abre el área de socios para consultarlas.'
      from public.club_push_subscriptions s join public.profiles p on p.id=s.user_id
      where s.user_id=new.recipient_id and s.admin and p.status='approved' and p.role='admin'
      on conflict do nothing;
  else
    insert into public.club_push_jobs(event_key,subscription_id,kind,ride_id,title,body,url)
      select new.event_key,s.id,new.kind,new.ride_id,
        'Casas de Haro BTT','Tienes novedades. Abre el área de socios para consultarlas.',
        '/socios/?ride='||new.ride_id::text||case when new.kind='chat' then '&chat=1' else '' end
      from public.club_push_subscriptions s join public.profiles p on p.id=s.user_id
      where s.user_id=new.recipient_id and p.status='approved' and
        ((new.kind='ride' and s.rides) or (new.kind='chat' and s.chat))
      on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function club_private.enqueue_push() from public, anon, authenticated;
update public.club_push_jobs
set title='Casas de Haro BTT', body='Tienes novedades. Abre el área de socios para consultarlas.'
where state in ('pending','processing');
