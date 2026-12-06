import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create schema club_private;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth to authenticated;
create table public.profiles(id uuid primary key,status text,role text);
create table public.club_rides(id uuid primary key,title text,status text,starts_at timestamptz,organizer_id uuid);
create table public.club_ride_members(ride_id uuid,user_id uuid);
create table public.club_notification_jobs(id uuid default gen_random_uuid(),event_key text,kind text,ride_id uuid,recipient_id uuid);
create table public.club_admin_email_jobs(id uuid default gen_random_uuid(),event_key text,event_type text,recipient_id uuid);
grant select on public.profiles to authenticated;
grant all on all tables in schema public to service_role;
insert into public.profiles values
('11111111-1111-1111-1111-111111111111','approved','member'),
('22222222-2222-2222-2222-222222222222','approved','admin'),
('33333333-3333-3333-3333-333333333333','pending','member');
insert into public.club_rides values('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','Ruta','active',now()+interval '1 day','22222222-2222-2222-2222-222222222222');`);
await db.exec(await readFile(new URL('../supabase/007_web_push.sql',import.meta.url),'utf8'));
await db.exec(`create table auth.users(id uuid primary key);
create function public.is_admin() returns boolean language sql security definer as $$select false$$;
create function public.handle_new_user() returns trigger language plpgsql security definer as $$begin insert into public.profiles values(new.id,'pending','member');return new;end$$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();
grant execute on function public.is_admin(),public.handle_new_user() to anon,authenticated;`);
await db.exec(await readFile(new URL('../supabase/20261206215346_privacy_security.sql',import.meta.url),'utf8'));
for (const role of ['anon','authenticated']) for (const fn of ['is_admin','handle_new_user']) {
  assert.equal((await db.query(`select has_function_privilege('${role}','public.${fn}()','execute') ok`)).rows[0].ok,false);
}
await db.exec("insert into auth.users values('44444444-4444-4444-4444-444444444444')");
assert.equal((await db.query("select status from profiles where id='44444444-4444-4444-4444-444444444444'")).rows[0].status,'pending','signup trigger remains functional');
const user='11111111-1111-1111-1111-111111111111',admin='22222222-2222-2222-2222-222222222222';
const insert=(id,ep)=>`insert into public.club_push_subscriptions(user_id,endpoint,p256dh,auth) values('${id}','https://fcm.googleapis.com/wp/${ep}','${'A'.repeat(87)}','${'B'.repeat(22)}')`;
async function as(id,sql){await db.exec(`set role authenticated;set request.jwt.claim.sub='${id}';`);try{return await db.exec(sql);}finally{await db.exec('reset role');}}
await as(user,insert(user,'one'));
await as(admin,insert(admin,'two'));
await assert.rejects(as(user,insert(admin,'forged')));
await assert.rejects(as('33333333-3333-3333-3333-333333333333',insert('33333333-3333-3333-3333-333333333333','pending')));
assert.equal((await as(user,'select * from public.club_push_subscriptions'))[0].rows.length,1);
await assert.rejects(as(user,`update public.club_push_subscriptions set user_id='${admin}'`));
await assert.rejects(as(user,"select public.club_push_keys('x','y')"));
await assert.rejects(as(user,'select * from public.club_push_jobs'));
await assert.rejects(as(user,"select * from public.club_claim_push(20)"));
await db.exec(`insert into public.club_notification_jobs(event_key,kind,ride_id,recipient_id) values('ride:new','ride','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','${user}');`);
assert.equal((await db.query('select * from public.club_push_jobs')).rows.length,1);
assert.equal((await db.query('select body from public.club_push_jobs')).rows[0].body,'Tienes novedades. Abre el área de socios para consultarlas.');
await db.exec(`insert into public.club_admin_email_jobs(event_key,event_type,recipient_id) values('admin:new','membership_pending','${admin}')`);
assert.equal((await db.query('select * from public.club_push_jobs')).rows.length,2);
await db.exec('set role service_role');
const claimed=(await db.query('select * from public.club_claim_push(20)')).rows;
assert.equal(claimed.length,2);
assert.equal((await db.query('select * from public.club_claim_push(20)')).rows.length,0,'leases prevent duplicate concurrent processing');
await db.exec('reset role');
await db.exec("update public.club_push_jobs set state='pending'; update public.profiles set status='pending'");
await db.exec('set role service_role');
assert.equal((await db.query('select * from public.club_claim_push(20)')).rows.length,0,'revoked profiles are not delivered');
await db.exec('reset role');
assert.ok((await db.query('select state from public.club_push_jobs')).rows.every(x=>x.state==='skipped'));
await db.close();
console.log('Push RLS, routing and leasing: OK');
