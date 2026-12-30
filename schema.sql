create schema zov;
revoke all on schema zov from public, anon, authenticated;
create table zov.allowed(email text primary key);
create table zov.licenses(
 id uuid primary key default gen_random_uuid(), owner text not null check(length(owner) between 1 and 60),
 digest bytea unique not null, suffix text not null, slots int not null check(slots in (1,2)),
 days int check(days>0), created timestamptz not null default now(), started timestamptz,
 expires timestamptz, frozen timestamptz, revoked timestamptz);
create table zov.devices(license uuid references zov.licenses on delete cascade, device bytea, primary key(license,device));
create table zov.events(seq bigint generated always as identity primary key, actor uuid, action text, label text, at_time timestamptz default now());
alter table zov.allowed enable row level security;
alter table zov.licenses enable row level security;
alter table zov.devices enable row level security;
alter table zov.events enable row level security;
revoke all on all tables in schema zov from public,anon,authenticated;
create function public.zov_panel(op text default 'list', item uuid default null, label text default null, duration int default null, capacity int default 1)
returns jsonb language plpgsql security definer set search_path='' as $$
declare l zov.licenses; secret text; t timestamptz:=now();
begin
 if not exists(select from auth.users u join zov.allowed w on lower(u.email)=w.email where u.id=auth.uid() and u.email_confirmed_at is not null and u.deleted_at is null) then raise exception 'Administrator access required'; end if;
 if op='issue' then
  if duration is not null and duration not in(1,7,30,90) then raise exception 'Invalid duration'; end if;
  secret:='ZOV-'||upper(replace(gen_random_uuid()::text,'-',''));
  insert into zov.licenses(owner,digest,suffix,slots,days) values(trim(label),sha256(convert_to(secret,'UTF8')),right(secret,6),capacity,duration) returning * into l;
 elsif op<> 'list' then
  select * into strict l from zov.licenses where id=item for update;
  if l.revoked is not null and op<>'delete' then raise exception 'Already revoked'; end if;
  case
   when op='freeze' and l.frozen is null and (l.expires is null or l.expires>t) then update zov.licenses set frozen=t where id=item;
   when op='resume' and l.frozen is not null then update zov.licenses set frozen=null,expires=expires+(t-l.frozen) where id=item;
   when op='extend' and l.days is not null and duration in(1,7,30,90) then
    update zov.licenses set days=days+duration,expires=case when started is not null then greatest(expires,coalesce(frozen,t))+duration*interval '24 hours' end where id=item;
   when op='reset' then delete from zov.devices where license=item;
   when op='revoke' then update zov.licenses set revoked=t where id=item;
   when op='delete' and l.revoked is not null then delete from zov.licenses where id=item;
   else raise exception 'Invalid action';
  end case;
 end if;
 if op<>'list' then insert into zov.events(actor,action,label) values(auth.uid(),op,l.owner||' · '||l.suffix); end if;
 return jsonb_build_object('key',secret,'licenses',coalesce((select jsonb_agg((to_jsonb(a)-'digest')||jsonb_build_object(
 'used',(select count(*) from zov.devices where license=a.id),
 'status',case when revoked is not null then 'Revoked' when frozen is not null then 'Frozen' when expires<=t then 'Expired' when started is null then 'Unused' else 'Active' end) order by created desc) from zov.licenses a),'[]'),
 'events',coalesce((select jsonb_agg(e order by seq desc) from (select seq,action,ev.label as description,at_time from zov.events ev order by seq desc limit 100) e),'[]'));
end $$;
revoke all on function public.zov_panel from public,anon,authenticated;
grant execute on function public.zov_panel to authenticated;
-- Server-only entry point for future client integration.
create function zov.activate(token text, fingerprint text) returns boolean language plpgsql set search_path='' as $$
declare l zov.licenses; d bytea:=sha256(convert_to(fingerprint,'UTF8'));
begin
 if length(fingerprint)<16 or fingerprint is null then return false; end if;
 select * into l from zov.licenses where digest=sha256(convert_to(token,'UTF8')) for update;
 if not found or l.revoked is not null or l.frozen is not null or l.expires<=now() then return false; end if;
 if exists(select from zov.devices where license=l.id and device=d) then return true; end if;
 if (select count(*) from zov.devices where license=l.id)>=l.slots then return false; end if;
 insert into zov.devices values(l.id,d);
 update zov.licenses set started=now(),expires=now()+days*interval '24 hours' where id=l.id and started is null;
 return true;
end $$;
revoke all on function zov.activate from public,anon,authenticated;
