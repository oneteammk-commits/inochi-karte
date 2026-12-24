-- ============================================================
-- 登録を削除したとき、写真のファイルも確実に消す（第10段階）
--
-- 【原因】Storage は SQL での直接削除を受け付けない。旧 delete_card は
--        その失敗を無視して進んでいたため、写真だけが残っていた。
-- 【直し方】
--   1. delete_card は、登録の削除と同じ処理の中で写真を「削除待ち」に入れる
--   2. 10分おきの定期処理が、ほかで使われていないことを確かめて
--      Edge Function（photo-cleanup）を呼び、Storage API で写真を消す
--   3. 消えたことを確かめた分だけ「削除待ち」から外す。残りは約1時間後にやり直す
--   ほかの登録・ペットで使われている写真は消さない
-- ============================================================
begin;

create extension if not exists pg_net;

create schema if not exists sitte_private;
revoke all on schema sitte_private from public, anon, authenticated;

create table if not exists sitte_private.photo_delete_queue (
  path       text primary key,
  queued_at  timestamptz not null default now(),
  tries      integer not null default 0,
  last_tried timestamptz,
  checked_at timestamptz,  -- ほかで使われていないことを確かめた時刻
  app_auth   text  -- 削除のときにアプリが付けてきた公開用の通行証。写真の片づけを呼ぶときに使う
);
alter table sitte_private.photo_delete_queue add column if not exists checked_at timestamptz;
alter table sitte_private.photo_delete_queue enable row level security;
revoke all on sitte_private.photo_delete_queue from public, anon, authenticated;

-- 合い言葉（データベースの中で作り、画面には出さない）
do $do$
begin
  if not exists (select 1 from vault.secrets where name = 'photo_cleanup_token') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'photo_cleanup_token', '写真の片づけを呼び出すときの合い言葉');
  end if;
end $do$;

-- 片づけ（定期処理からだけ動く）
--   送られて24時間以内の写真は待つ（別の登録を作っている途中で使われていることがあるため）
--   ほかの登録・ペットで使われている写真は、待ちから外して残す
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
  select app_auth into v_auth from sitte_private.photo_delete_queue
   where app_auth is not null order by queued_at desc limit 1;
  if not found then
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

-- 確かめたばかりの写真だけを渡す（合い言葉が合ったときだけ）
create or replace function public.photo_cleanup_claim(p_token text)
returns text[]
language plpgsql security definer
set search_path = public, pg_temp
as $fn$
declare
  v_token text;
  v_paths text[];
begin
  select decrypted_secret into v_token
    from vault.decrypted_secrets where name = 'photo_cleanup_token';
  if v_token is null or p_token is distinct from v_token then
    raise exception 'not allowed' using errcode = '42501';
  end if;

  -- もう無い写真は待ちから外す
  delete from sitte_private.photo_delete_queue q
   where not exists (select 1 from storage.objects o
                      where o.bucket_id = 'pet-meds' and o.name = q.path);

  select coalesce(array_agg(path), '{}') into v_paths
    from (select path from sitte_private.photo_delete_queue
           where checked_at > now() - interval '5 minutes'
           order by queued_at limit 100) q;
  return v_paths;
end;
$fn$;
revoke all on function public.photo_cleanup_claim(text) from public, anon, authenticated;
grant execute on function public.photo_cleanup_claim(text) to service_role;

-- 登録の削除（写真の扱いだけを変更。ほかは今までと同じ）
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
  insert into sitte_private.photo_delete_queue (path, app_auth)
  select x, nullif(current_setting('request.headers', true), '')::jsonb->>'authorization'
    from unnest(v_paths) x
  on conflict (path) do nothing;

  return jsonb_build_object('ok', true);
end;
$fn$;
revoke all on function public.delete_card(uuid, text) from public;
grant execute on function public.delete_card(uuid, text) to anon, authenticated;

drop function if exists sitte_private.kick_photo_cleanup();
drop function if exists sitte_private.photo_in_use(text);

commit;

-- 10分おきに片づける（待ちが無ければ何もしない。失敗した分は約1時間後にやり直す）
select cron.schedule('sitte-photo-cleanup', '*/10 * * * *', 'select sitte_private.run_photo_cleanup()');
