begin;
create table club_private.push_config (
  singleton boolean primary key default true check(singleton),
  public_key text not null,
  private_key text not null
);
revoke all on club_private.push_config from public,anon,authenticated;
grant usage on schema club_private to service_role;
grant all on club_private.push_config to service_role;
create function public.club_push_keys(pub text, priv text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb;
begin
  insert into club_private.push_config(public_key,private_key) values(pub,priv) on conflict do nothing;
  select jsonb_build_object('publicKey',public_key,'privateKey',private_key) into result from club_private.push_config;
  return result;
end $$;
revoke all on function public.club_push_keys(text,text) from public,anon,authenticated;
grant execute on function public.club_push_keys(text,text) to service_role;

create table public.club_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  endpoint text not null unique check(length(endpoint)<2000 and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-zA-Z0-9-]+\.notify\.windows\.com)/'),
  p256dh text not null check(p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
  auth text not null check(auth ~ '^[A-Za-z0-9_-]{20,30}$'),
  rides boolean not null default true,
  chat boolean not null default true,
  admin boolean not null default true,
  updated_at timestamptz not null default now()
);
create index club_push_user_idx on public.club_push_subscriptions(user_id);
alter table public.club_push_subscriptions enable row level security;
revoke all on public.club_push_subscriptions from public,anon,authenticated;
grant select,insert,update,delete on public.club_push_subscriptions to authenticated;
grant all on public.club_push_subscriptions to service_role;
create policy push_read_own on public.club_push_subscriptions for select to authenticated using(user_id=(select auth.uid()));
create policy push_insert_own on public.club_push_subscriptions for insert to authenticated with check(user_id=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.status='approved'));
create policy push_update_own on public.club_push_subscriptions for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()) and exists(select 1 from public.profiles p where p.id=(select auth.uid()) and p.status='approved'));
create policy push_delete_own on public.club_push_subscriptions for delete to authenticated using(user_id=(select auth.uid()));

create table public.club_push_jobs (
  id uuid primary key default gen_random_uuid(),
  event_key text not null,
  subscription_id uuid not null references public.club_push_subscriptions(id) on delete cascade,
  kind text not null check(kind in ('ride','chat','admin')),
  ride_id uuid references public.club_rides(id) on delete cascade,
  title text not null,
  body text not null,
  url text not null default '/socios/',
  state text not null default 'pending' check(state in ('pending','processing','sent','skipped','failed')),
  attempts int not null default 0,
  due_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  locked_until timestamptz,
  lease_token uuid,
  last_error text,
  sent_at timestamptz,
  unique(event_key,subscription_id)
);
create index club_push_due_idx on public.club_push_jobs(state,due_at);
create index club_push_sub_idx on public.club_push_jobs(subscription_id);
create index club_push_ride_idx on public.club_push_jobs(ride_id);
alter table public.club_push_jobs enable row level security;
revoke all on public.club_push_jobs from public,anon,authenticated;
grant all on public.club_push_jobs to service_role;

create function club_private.enqueue_push() returns trigger language plpgsql security definer set search_path='' as $$
declare ride_title text;
begin
  if tg_table_name='club_admin_email_jobs' then
    if new.event_type<>'membership_pending' then return new; end if;
    insert into public.club_push_jobs(event_key,subscription_id,kind,title,body)
      select new.event_key,s.id,'admin','Nueva solicitud de socio','Hay una solicitud pendiente de revisar.'
      from public.club_push_subscriptions s join public.profiles p on p.id=s.user_id
      where s.user_id=new.recipient_id and s.admin and p.status='approved' and p.role='admin'
      on conflict do nothing;
  else
    select title into ride_title from public.club_rides where id=new.ride_id;
    insert into public.club_push_jobs(event_key,subscription_id,kind,ride_id,title,body,url)
      select new.event_key,s.id,new.kind,new.ride_id,
        case when new.kind='ride' then 'Nueva salida del club' else 'Nuevos mensajes' end,
        left(coalesce(ride_title,'Casas de Haro BTT'),120),
        '/socios/?ride='||new.ride_id::text||case when new.kind='chat' then '&chat=1' else '' end
      from public.club_push_subscriptions s join public.profiles p on p.id=s.user_id
      where s.user_id=new.recipient_id and p.status='approved' and
        ((new.kind='ride' and s.rides) or (new.kind='chat' and s.chat))
      on conflict do nothing;
  end if;
  return new;
end $$;
revoke all on function club_private.enqueue_push() from public,anon,authenticated;
create trigger club_enqueue_push_notice after insert on public.club_notification_jobs for each row execute function club_private.enqueue_push();
create trigger club_enqueue_push_admin after insert on public.club_admin_email_jobs for each row execute function club_private.enqueue_push();

create function public.club_claim_push(batch_size int default 20)
returns table(job_id uuid,token uuid,subscription_id uuid,endpoint text,p256dh text,auth text,title text,body text,url text)
language plpgsql security invoker set search_path='' as $$
begin
  update public.club_push_jobs j set state=case when attempts>=5 then 'failed' else 'skipped' end
  where (state='pending' or (state='processing' and locked_until<now())) and
    (attempts>=5 or created_at<now()-interval '24 hours' or not exists(
      select 1 from public.club_push_subscriptions s join public.profiles p on p.id=s.user_id
      where s.id=j.subscription_id and p.status='approved' and
      ((j.kind='admin' and s.admin and p.role='admin') or
       (j.kind in ('ride','chat') and exists(select 1 from public.club_rides r where r.id=j.ride_id and r.status='active' and
        ((j.kind='ride' and s.rides and r.starts_at>now()) or
         (j.kind='chat' and s.chat and (r.organizer_id=p.id or exists(select 1 from public.club_ride_members m where m.ride_id=r.id and m.user_id=p.id)))))))
    ));
  return query with candidates as (
    select j.id from public.club_push_jobs j where j.attempts<5 and j.due_at<=now() and
      (j.state='pending' or (j.state='processing' and j.locked_until<now()))
      order by j.due_at,j.id for update skip locked limit greatest(1,least(batch_size,30))
  ), claimed as (
    update public.club_push_jobs j set state='processing',attempts=j.attempts+1,
      lease_token=gen_random_uuid(),locked_until=now()+interval '2 minutes'
    from candidates c where c.id=j.id returning j.*
  ) select j.id,j.lease_token,s.id,s.endpoint,s.p256dh,s.auth,j.title,j.body,j.url from claimed j
      join public.club_push_subscriptions s on s.id=j.subscription_id;
end $$;
revoke all on function public.club_claim_push(int) from public,anon,authenticated;
grant execute on function public.club_claim_push(int) to service_role;
notify pgrst,'reload schema';
commit;
