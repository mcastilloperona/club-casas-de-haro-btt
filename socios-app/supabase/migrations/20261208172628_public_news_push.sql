begin;
-- Public news devices deliberately have no member/profile foreign key.
create table club_private.news_push_devices (
 id uuid primary key default gen_random_uuid(),
 endpoint text not null unique check(length(endpoint)<2000 and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-zA-Z0-9-]+\.notify\.windows\.com)/'),
 p256dh text not null check(p256dh ~ '^[A-Za-z0-9_-]{80,100}$'),
 auth text not null check(auth ~ '^[A-Za-z0-9_-]{20,30}$'),
 updated_at timestamptz not null default now(),
 last_test_at timestamptz
);
create table club_private.news_push_rate_limits (
 key text primary key, window_start timestamptz not null default now(), hits integer not null default 1
);
create table public.club_news_push_jobs (
 id uuid primary key default gen_random_uuid(),
 event_key text not null,
 subscription_id uuid not null references club_private.news_push_devices(id) on delete cascade,
 title text not null, body text not null, url text not null default '/news.html' check(url='/news.html'),
 state text not null default 'pending' check(state in ('pending','processing','sent','skipped','failed')),
 attempts integer not null default 0, due_at timestamptz not null default now(),
 created_at timestamptz not null default now(), locked_until timestamptz, lease_token uuid, sent_at timestamptz,
 unique(event_key,subscription_id)
);
create index club_news_push_due_idx on public.club_news_push_jobs(state,due_at);
create index club_news_push_device_idx on public.club_news_push_jobs(subscription_id);
alter table club_private.news_push_devices enable row level security;
alter table club_private.news_push_rate_limits enable row level security;
alter table public.club_news_push_jobs enable row level security;
revoke all on club_private.news_push_devices,club_private.news_push_rate_limits,public.club_news_push_jobs from public,anon,authenticated;
grant all on club_private.news_push_devices,club_private.news_push_rate_limits,public.club_news_push_jobs to service_role;

create function public.club_news_device(operation text, device_endpoint text, device_p256dh text, device_auth text, rate_key text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare device_id uuid; hit_count integer; last_test timestamptz;
begin
 if operation not in ('subscribe','status','unsubscribe','test') or rate_key !~ '^[a-f0-9]{64}$' then raise exception 'Invalid request'; end if;
 -- A salted hash, not the visitor IP, is retained briefly for rate limiting.
 delete from club_private.news_push_rate_limits where window_start<now()-interval '1 hour';
 insert into club_private.news_push_rate_limits(key) values(rate_key)
 on conflict(key) do update set hits=case when news_push_rate_limits.window_start<now()-interval '10 minutes' then 1 else news_push_rate_limits.hits+1 end,
 window_start=case when news_push_rate_limits.window_start<now()-interval '10 minutes' then now() else news_push_rate_limits.window_start end
 returning hits into hit_count;
 if hit_count>100 then raise exception 'Rate limit'; end if;
 if operation='subscribe' then
  insert into club_private.news_push_devices(endpoint,p256dh,auth) values(device_endpoint,device_p256dh,device_auth)
  on conflict(endpoint) do update set updated_at=now()
   where news_push_devices.p256dh=excluded.p256dh and news_push_devices.auth=excluded.auth
  returning id into device_id;
  if device_id is null then raise exception 'Device mismatch'; end if;
  insert into public.club_news_push_jobs(event_key,subscription_id,title,body)
   values('welcome:'||device_id::text,device_id,'Avisos de BTT News activados','Recibirás las nuevas noticias del club. Pulsa para abrir BTT News.') on conflict do nothing;
  return true;
 end if;
 -- Both encryption keys are required: endpoint knowledge alone cannot alter a device.
 select id,last_test_at into device_id,last_test from club_private.news_push_devices
  where endpoint=device_endpoint and p256dh=device_p256dh and auth=device_auth for update;
 if device_id is null then return false; end if;
 if operation='unsubscribe' then delete from club_private.news_push_devices where id=device_id; return false; end if;
 if operation='test' then
  if last_test is not null and last_test>now()-interval '1 minute' then return true; end if;
  update club_private.news_push_devices set last_test_at=now() where id=device_id;
  insert into public.club_news_push_jobs(event_key,subscription_id,title,body)
   values('test:'||gen_random_uuid()::text,device_id,'Prueba de BTT News','Este aviso abre las noticias del club. Toca para comprobarlo.');
 end if;
 return true;
end $$;
revoke all on function public.club_news_device(text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.club_news_device(text,text,text,text,text) to service_role;

create function public.club_claim_news_push(batch_size integer default 10)
returns table(job_id uuid,token uuid,subscription_id uuid,endpoint text,p256dh text,auth text,title text,body text,url text)
language plpgsql security invoker set search_path='' as $$
begin
 update public.club_news_push_jobs set state=case when attempts>=5 then 'failed' else 'skipped' end
 where (state='pending' or (state='processing' and locked_until<now())) and (attempts>=5 or created_at<now()-interval '24 hours');
 return query with candidates as (
  select j.id from public.club_news_push_jobs j where j.attempts<5 and j.due_at<=now() and
   (j.state='pending' or (j.state='processing' and j.locked_until<now()))
  order by j.due_at,j.id for update skip locked limit greatest(1,least(batch_size,20))
 ), claimed as (
  update public.club_news_push_jobs j set state='processing',attempts=j.attempts+1,
   lease_token=gen_random_uuid(),locked_until=now()+interval '2 minutes'
  from candidates c where c.id=j.id returning j.*
 ) select j.id,j.lease_token,d.id,d.endpoint,d.p256dh,d.auth,j.title,j.body,j.url from claimed j
 join club_private.news_push_devices d on d.id=j.subscription_id;
end $$;
revoke all on function public.club_claim_news_push(integer) from public,anon,authenticated;
grant execute on function public.club_claim_news_push(integer) to service_role;

create function public.club_finish_news_push(job_id uuid, token uuid, outcome text)
returns void language plpgsql security invoker set search_path='' as $$
begin
 if outcome='expired' then
  delete from club_private.news_push_devices d using public.club_news_push_jobs j
   where j.id=job_id and j.lease_token=token and j.state='processing' and d.id=j.subscription_id;
 elsif outcome in ('sent','pending','failed') then
  update public.club_news_push_jobs j set state=outcome,
   sent_at=case when outcome='sent' then now() else null end,
   due_at=case when outcome='pending' then now()+interval '5 minutes' else j.due_at end
  where j.id=job_id and j.lease_token=token and j.state='processing';
 else raise exception 'Invalid outcome'; end if;
end $$;
revoke all on function public.club_finish_news_push(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.club_finish_news_push(uuid,uuid,text) to service_role;

-- Stop the earlier member-linked News queue; routes and chat are unaffected.
update public.club_push_jobs set state='skipped' where kind='news' and state in ('pending','processing');

create or replace function public.club_sync_news(items jsonb, baseline boolean default false)
returns integer language plpgsql security invoker set search_path='' as $$
declare item jsonb; publication date; identity text; fresh text; queued integer:=0; added integer;
  today date:=(now() at time zone 'Europe/Madrid')::date;
begin
  if jsonb_typeof(items)<>'array' or jsonb_array_length(items)>1000 then
    raise exception 'Invalid news feed';
  end if;
  for item in select value from jsonb_array_elements(items) loop
    if item->>'published'='false' or nullif(btrim(item->>'title'),'') is null then continue; end if;
    if coalesce(item->>'published_date',item->>'date','') !~ '^\d{4}-\d{2}-\d{2}$' then continue; end if;
    begin publication:=coalesce(item->>'published_date',item->>'date')::date;
    exception when datetime_field_overflow or invalid_datetime_format then continue; end;
    if publication>today then continue; end if;
    identity:=coalesce(nullif(item->>'id',''),publication::text||':'||coalesce(nullif(item->>'image',''),item->>'title'));
    identity:=md5(identity);
    fresh:=null;
    insert into club_private.news_push_publications(news_key,publication_date) values(identity,publication)
      on conflict do nothing returning news_key into fresh;
    -- Archived articles are remembered without notifying; future items wait until their date.
    if fresh is null or baseline or publication<today-6 then continue; end if;
    insert into public.club_news_push_jobs(event_key,subscription_id,title,body,url)
      select 'news:'||identity,d.id,'Nueva BTT News',left(item->>'title',180),'/news.html'
      from club_private.news_push_devices d
      on conflict do nothing;
    get diagnostics added=row_count;
    queued:=queued+added;
  end loop;
  return queued;
end $$;
revoke all on function public.club_sync_news(jsonb,boolean) from public,anon,authenticated;
grant execute on function public.club_sync_news(jsonb,boolean) to service_role;

notify pgrst,'reload schema';
commit;
