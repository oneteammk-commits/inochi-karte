-- ============================================================
-- 使われなくなった写真と、控えの表を自動で片づける（第11段階）
--   1. 編集で外した写真・登録を途中でやめた写真：
--      使われていないと分かってから7日たっても使われていなければ消す
--   2. 登録を削除したときのペットの控え：30日たったら消す
--   写真を消す手前では、第10段階と同じ確認（ほかで使われていないか）をもう一度する
-- ============================================================
begin;

-- 写真の片づけを呼ぶときに使う、アプリの公開用の通行証
create table if not exists sitte_private.photo_settings (
  id boolean primary key default true check (id),
  app_auth text
);
alter table sitte_private.photo_settings enable row level security;
revoke all on sitte_private.photo_settings from public, anon, authenticated;

create table if not exists sitte_private.photo_unused (
  path text primary key,
  first_seen timestamptz not null default now()
);
alter table sitte_private.photo_unused enable row level security;
revoke all on sitte_private.photo_unused from public, anon, authenticated;

-- 1日1回：使われていない写真を探し、7日たったものを削除待ちに入れる。古い控えも消す
create or replace function sitte_private.daily_cleanup()
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_unused text[];
begin
  delete from public.pet_registrations_trash where deleted_at < now() - interval '30 days';

  -- 登録が1件も読めないときは、写真には手を付けない
  if not exists (select 1 from public.registrations) then
    return;
  end if;

  with src as materialized (
    select m as t from public.registrations r, unnest(r.medications) m
     where m like '%/pet-meds/%'
    union all
    select to_jsonb(p)::text from public.pet_registrations p
    union all
    select to_jsonb(s)::text from public.supporters s
  )
  select coalesce(array_agg(o.name), '{}') into v_unused
    from storage.objects o
   where o.bucket_id = 'pet-meds'
     and o.created_at < now() - interval '24 hours'
     and not exists (select 1 from src where position('/pet-meds/' || o.name in src.t) > 0);

  delete from sitte_private.photo_unused where path <> all(v_unused);
  insert into sitte_private.photo_unused (path)
  select x from unnest(v_unused) x on conflict (path) do nothing;

  insert into sitte_private.photo_delete_queue (path)
  select path from sitte_private.photo_unused where first_seen < now() - interval '7 days'
  on conflict (path) do nothing;
end;
$fn$;
revoke all on function sitte_private.daily_cleanup() from public, anon, authenticated;

create or replace function sitte_private.run_photo_cleanup()
returns void
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_ready text[];
  v_used  text[];
  v_token text;
  v_auth  text;
begin
  select array_agg(q.path) into v_ready
    from sitte_private.photo_delete_queue q
    join storage.objects o on o.bucket_id = 'pet-meds' and o.name = q.path
   where o.created_at < now() - interval '24 hours'
     and (q.last_tried is null or q.last_tried < now() - interval '50 minutes');
  if v_ready is null then
    return;
  end if;

  with src as materialized (
    select m as t from public.registrations r, unnest(r.medications) m
     where m like '%/pet-meds/%'
    union all
    select to_jsonb(p)::text from public.pet_registrations p
    union all
    select to_jsonb(s)::text from public.supporters s
  )
  select coalesce(array_agg(x), '{}') into v_used
    from unnest(v_ready) x
   where exists (select 1 from src where position('/pet-meds/' || x in src.t) > 0);

  delete from sitte_private.photo_delete_queue where path = any(v_used);
  update sitte_private.photo_delete_queue
     set checked_at = now(), last_tried = now(), tries = tries + 1
   where path = any(v_ready);

  select decrypted_secret into v_token
    from vault.decrypted_secrets where name = 'photo_cleanup_token';
  select app_auth into v_auth from sitte_private.photo_settings where id;
  if v_auth is null or not exists (select 1 from sitte_private.photo_delete_queue
                                    where checked_at > now() - interval '1 minute') then
    return;
  end if;
  perform net.http_post(
    url     := 'https://esuvecruxlbovlnjgvyb.supabase.co/functions/v1/photo-cleanup',
    body    := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json',
                                  'Authorization', v_auth, 'x-cleanup-token', v_token),
    timeout_milliseconds := 30000);
end;
$fn$;
revoke all on function sitte_private.run_photo_cleanup() from public, anon, authenticated;

-- 登録の削除（通行証の置き場所だけを変更。ほかは第10段階と同じ）
create or replace function public.delete_card(p_id uuid, p_password text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_auth jsonb;
  v_paths text[] := '{}';
  v_remaining integer;
begin
  v_auth := public.verify_card_password(p_id, p_password, false);
  if not (v_auth->>'ok')::boolean then
    return v_auth;
  end if;

  -- この登録とペットで使っている写真（実際にあるファイルだけ）
  select coalesce(array_agg(o.name), '{}') into v_paths
  from storage.objects o
  where o.bucket_id = 'pet-meds'
    and (
      o.name like p_id::text || '/%'
      or o.name in (
        select (regexp_matches(src, '/storage/v1/object/public/pet-meds/([^"\\ ]+)', 'g'))[1]
        from (
          select coalesce(to_jsonb(r)::text, '') || ' ' ||
                 coalesce((select string_agg(to_jsonb(p)::text, ' ')
                             from public.pet_registrations p
                            where p.owner_id = p_id::text), '') as src
          from public.registrations r where r.id = p_id
        ) s
      )
    );

  -- ペットはゴミ箱へ退避してから削除
  insert into public.pet_registrations_trash (deleted_by, id, created_at, pet_name, species,
    breed, age, sex, owner_name, owner_contact, medical_history, medications, allergies,
    vet_clinic, vaccine_info, microchip, food, medication_photo_url, photo_url, features, owner_id)
  select 'delete_card', p.id, p.created_at, p.pet_name, p.species, p.breed, p.age, p.sex,
    p.owner_name, p.owner_contact, p.medical_history, p.medications, p.allergies,
    p.vet_clinic, p.vaccine_info, p.microchip, p.food, p.medication_photo_url,
    p.photo_url, p.features, p.owner_id
  from public.pet_registrations p where p.owner_id = p_id::text;

  delete from public.pet_registrations where owner_id = p_id::text;
  delete from public.registrations where id = p_id;
  delete from public.card_auth_attempts where card_id = p_id;

  select count(*) into v_remaining from public.registrations where id = p_id;
  if v_remaining > 0 then
    return jsonb_build_object('ok', false, 'reason', 'notdeleted');
  end if;

  -- 削除待ちに入れる（ほかで使われていないかは、片づけの直前に確かめる）
  insert into sitte_private.photo_delete_queue (path)
  select x from unnest(v_paths) x
  on conflict (path) do nothing;
  insert into sitte_private.photo_settings (id, app_auth)
  select true, h from (select nullif(current_setting('request.headers', true), '')::jsonb->>'authorization' as h) t
   where h is not null
  on conflict (id) do update set app_auth = excluded.app_auth;

  return jsonb_build_object('ok', true);
end;
$fn$;
revoke all on function public.delete_card(uuid, text) from public;
grant execute on function public.delete_card(uuid, text) to anon, authenticated;

commit;

-- 毎日 午前3時35分（控えを取ったあと）
select cron.schedule('sitte-daily-cleanup', '35 18 * * *', 'select sitte_private.daily_cleanup()');
select string_agg(proname || ' ' || left(md5(prosrc), 8), ' / ' order by proname) as r from pg_proc where proname in ('delete_card','run_photo_cleanup','daily_cleanup');
