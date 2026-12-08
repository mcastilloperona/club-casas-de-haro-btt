begin;
alter table public.club_push_subscriptions add column news boolean not null default true;
alter table public.club_push_jobs drop constraint club_push_jobs_kind_check;
alter table public.club_push_jobs add constraint club_push_jobs_kind_check check(kind in ('ride','chat','admin','news'));

-- Only the server can record publications or enqueue notifications.
create table club_private.news_push_publications (
  news_key text primary key,
  publication_date date not null,
  recorded_at timestamptz not null default now()
);
alter table club_private.news_push_publications enable row level security;
revoke all on club_private.news_push_publications from public,anon,authenticated;
grant all on club_private.news_push_publications to service_role;

create function public.club_sync_news(items jsonb, baseline boolean default false)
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
    insert into public.club_push_jobs(event_key,subscription_id,kind,title,body,url)
      select 'news:'||identity,s.id,'news','Nueva BTT News',left(item->>'title',180),'/news.html'
      from public.club_push_subscriptions s join public.profiles p on p.id=s.user_id
      where s.news and p.status='approved'
      on conflict do nothing;
    get diagnostics added=row_count;
    queued:=queued+added;
  end loop;
  return queued;
end $$;
revoke all on function public.club_sync_news(jsonb,boolean) from public,anon,authenticated;
grant execute on function public.club_sync_news(jsonb,boolean) to service_role;

create or replace function public.club_claim_push(batch_size int default 20)
returns table(job_id uuid,token uuid,subscription_id uuid,endpoint text,p256dh text,auth text,title text,body text,url text)
language plpgsql security invoker set search_path='' as $$
begin
  update public.club_push_jobs j set state=case when attempts>=5 then 'failed' else 'skipped' end
  where (state='pending' or (state='processing' and locked_until<now())) and
    (attempts>=5 or created_at<now()-interval '24 hours' or not exists(
      select 1 from public.club_push_subscriptions s join public.profiles p on p.id=s.user_id
      where s.id=j.subscription_id and p.status='approved' and
      ((j.kind='news' and s.news) or
       (j.kind='admin' and s.admin and p.role='admin') or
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
