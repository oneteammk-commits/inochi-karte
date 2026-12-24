-- ============================================================
-- 海外に住む人の登録（2026年12月・紫翠の実証で出た改善点11番、12/24 近藤さん決定）
--
-- 【このSQLですること】
--  1. registrations に列を5つ足す
--       residence_type    … 'japan' = 日本に住んでいる / 'abroad' = 海外に住んでいる / 空 = これまでの登録
--       residence_country … 住んでいる国・地域（2文字のコード。例：KR）
--       nationality       … 国籍（2文字のコード・任意）
--       stay_name         … 宿泊先の名前（任意）
--       stay_until        … 出発予定日（2026-12-24 の形・任意）
--  2. 登録・保存の関数（create_card / save_card）を新しい列に対応させる
--
-- 【安全性】
--  ・列を足して関数を置き換えるだけなので、既存のデータは変わりません
--  ・いまのアプリは新しい項目を送らないだけで、そのまま動きます
--  → アプリの更新より先に実行してください
--
-- 【元に戻すとき】
--  step7 の create_card / save_card をもう一度実行する（足した列は残っていても影響なし）
-- ============================================================

begin;

-- 1. 列の追加（既存データには影響なし）
alter table public.registrations add column if not exists residence_type text;
alter table public.registrations add column if not exists residence_country text;
alter table public.registrations add column if not exists nationality text;
alter table public.registrations add column if not exists stay_name text;
alter table public.registrations add column if not exists stay_until text;

-- 2-1. 新規登録
create or replace function public.create_card(
  p_payload jsonb,
  p_password text
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_id uuid;
begin
  if p_password is null or p_password !~ '^\d{4}$' then
    raise exception '編集用パスワードは数字4桁で入力してください。';
  end if;
  if coalesce(p_payload->>'name', '') = '' then
    raise exception 'お名前が入力されていません。';
  end if;

  insert into public.registrations (
    name, furigana, birth_date,
    emergency_contact_relationship, emergency_contact_name,
    emergency_contact_furigana, emergency_contact_phone,
    postal_code, prefecture, city, address_detail,
    facility_name, facility_type,
    allergies, allergy_other, diseases, disease_other,
    hospital_name, daily_notes, medications, edit_password_hash, card_mode,
    residence_type, residence_country, nationality, stay_name, stay_until
  ) values (
    p_payload->>'name',
    p_payload->>'furigana',
    p_payload->>'birth_date',
    p_payload->>'emergency_contact_relationship',
    p_payload->>'emergency_contact_name',
    p_payload->>'emergency_contact_furigana',
    p_payload->>'emergency_contact_phone',
    p_payload->>'postal_code',
    p_payload->>'prefecture',
    p_payload->>'city',
    p_payload->>'address_detail',
    p_payload->>'facility_name',
    p_payload->>'facility_type',
    public._sitte_text_array(p_payload->'allergies'),
    p_payload->>'allergy_other',
    public._sitte_text_array(p_payload->'diseases'),
    p_payload->>'disease_other',
    p_payload->>'hospital_name',
    p_payload->>'daily_notes',
    public._sitte_text_array(p_payload->'medications'),
    encode(sha256(convert_to(p_password, 'UTF8')), 'hex'),
    nullif(p_payload->>'card_mode', ''),
    nullif(p_payload->>'residence_type', ''),
    nullif(p_payload->>'residence_country', ''),
    nullif(p_payload->>'nationality', ''),
    nullif(p_payload->>'stay_name', ''),
    nullif(p_payload->>'stay_until', '')
  )
  returning id into v_id;

  return v_id;
end;
$fn$;

-- 2-2. 編集の保存
create or replace function public.save_card(
  p_id uuid,
  p_password text,
  p_payload jsonb,
  p_pets_enabled boolean default null,
  p_pets jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $fn$
declare
  v_auth jsonb;
begin
  v_auth := public.verify_card_password(p_id, p_password, false);
  if not (v_auth->>'ok')::boolean then
    return v_auth;
  end if;

  update public.registrations set
    name                           = p_payload->>'name',
    furigana                       = p_payload->>'furigana',
    birth_date                     = p_payload->>'birth_date',
    emergency_contact_relationship = p_payload->>'emergency_contact_relationship',
    emergency_contact_name         = p_payload->>'emergency_contact_name',
    emergency_contact_furigana     = p_payload->>'emergency_contact_furigana',
    emergency_contact_phone        = p_payload->>'emergency_contact_phone',
    postal_code                    = p_payload->>'postal_code',
    prefecture                     = p_payload->>'prefecture',
    city                           = p_payload->>'city',
    address_detail                 = p_payload->>'address_detail',
    facility_name                  = p_payload->>'facility_name',
    facility_type                  = p_payload->>'facility_type',
    allergies                      = public._sitte_text_array(p_payload->'allergies'),
    allergy_other                  = p_payload->>'allergy_other',
    diseases                       = public._sitte_text_array(p_payload->'diseases'),
    disease_other                  = p_payload->>'disease_other',
    -- 旧アプリから保存された場合に消えないよう、項目が無ければ今の値を残す
    hospital_name                  = case when p_payload ? 'hospital_name'
                                          then p_payload->>'hospital_name'
                                          else hospital_name end,
    daily_notes                    = p_payload->>'daily_notes',
    medications                    = public._sitte_text_array(p_payload->'medications'),
    -- 登録の種類（ペット中心かどうか）。項目が無ければ今の値を残す
    card_mode                      = case when p_payload ? 'card_mode'
                                          then nullif(p_payload->>'card_mode', '')
                                          else card_mode end,
    -- お住まい・滞在先（海外に住む人の登録）。項目が無ければ今の値を残す
    residence_type                 = case when p_payload ? 'residence_type'
                                          then nullif(p_payload->>'residence_type', '')
                                          else residence_type end,
    residence_country              = case when p_payload ? 'residence_country'
                                          then nullif(p_payload->>'residence_country', '')
                                          else residence_country end,
    nationality                    = case when p_payload ? 'nationality'
                                          then nullif(p_payload->>'nationality', '')
                                          else nationality end,
    stay_name                      = case when p_payload ? 'stay_name'
                                          then nullif(p_payload->>'stay_name', '')
                                          else stay_name end,
    stay_until                     = case when p_payload ? 'stay_until'
                                          then nullif(p_payload->>'stay_until', '')
                                          else stay_until end
  where id = p_id;

  if p_pets is not null then
    perform public._sitte_sync_pets(p_id, coalesce(p_pets_enabled, false), p_pets);
  end if;

  return jsonb_build_object('ok', true);
end;
$fn$;

revoke all on function public.create_card(jsonb, text) from public;
revoke all on function public.save_card(uuid, text, jsonb, boolean, jsonb) from public;
grant execute on function public.create_card(jsonb, text)                     to anon, authenticated;
grant execute on function public.save_card(uuid, text, jsonb, boolean, jsonb) to anon, authenticated;

commit;
