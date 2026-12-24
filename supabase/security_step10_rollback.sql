-- 第10段階を止めて元に戻す（写真の片づけも止まる）
select cron.unschedule('sitte-photo-cleanup');
revoke execute on function public.photo_cleanup_claim(text) from service_role;
begin;
-- 削除待ちに残っている分は、必要なら次で空にできる: truncate sitte_private.photo_delete_queue;
create or replace function public.delete_card(p_id uuid, p_password text)
returns jsonb language plpgsql security definer set search_path = public, pg_temp
as $fn$
declare
  v_auth jsonb;
  v_remaining integer;
begin
  v_auth := public.verify_card_password(p_id, p_password, false);
  if not (v_auth->>'ok')::boolean then
    return v_auth;
  end if;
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
  return jsonb_build_object('ok', true);
end;
$fn$;
commit;
