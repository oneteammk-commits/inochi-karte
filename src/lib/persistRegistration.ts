import type { RegistrationFormState } from '../types/registration'
import { resolveEmergencyRelationshipForSave } from './emergencyRelationship'
import { isSupabaseConfigured } from './supabase'
import { createCard, isValidPasswordFormat } from './cardApi'

/** 画面の入力内容を、データベースに渡す形に変換する */
export function buildRegistrationPayload(
  form: RegistrationFormState,
): Record<string, unknown> {
  const medications: string[] = []
  for (const m of form.medications) {
    if (!m.name.trim() && m.photoPreviews.length === 0) continue
    medications.push(JSON.stringify({ name: m.name.trim(), photo_urls: m.photoPreviews }))
  }

  // 選んだほうの欄だけを保存する（途中で選び直したときに、前に入れた住所などを残さない）
  const abroad = form.residenceType === 'abroad'

  return {
    name: form.fullName.trim(),
    furigana: form.furigana.trim() || null,
    birth_date: form.birthDate,
    emergency_contact_relationship: resolveEmergencyRelationshipForSave(
      form.emergencyContactRelationshipKey,
      form.emergencyContactRelationshipOther,
    ),
    emergency_contact_name: form.emergencyContactName.trim(),
    emergency_contact_furigana: form.emergencyContactFurigana.trim() || null,
    emergency_contact_phone: form.emergencyContactPhone.trim(),
    postal_code: abroad ? '' : form.postalCode.replace(/\D/g, ''),
    prefecture: abroad ? '' : form.prefecture,
    city: abroad ? '' : form.city.trim(),
    address_detail: abroad ? null : form.addressDetail.trim() || null,
    facility_name: abroad ? null : form.facilityName.trim() || null,
    facility_type: abroad ? '' : form.facilityType,
    residence_type: form.residenceType || null,
    residence_country: abroad ? form.residenceCountry || null : null,
    nationality: abroad ? form.nationality || null : null,
    stay_name: abroad ? form.stayName.trim() || null : null,
    stay_until: abroad ? form.stayUntil || null : null,
    allergies: form.allergyTags,
    allergy_other: form.allergyOther.trim() || null,
    diseases: form.chronicTags,
    disease_other: form.chronicOther.trim() || null,
    hospital_name: form.hospitalName.trim() || null,
    daily_notes: form.dailyNotes.trim() || null,
    medications,
    card_mode: form.cardMode || null,
  }
}

export async function persistRegistration(form: RegistrationFormState): Promise<string> {
  if (!isSupabaseConfigured) {
    throw new Error(
      'Supabase が未設定です。.env に VITE_SUPABASE_URL と VITE_SUPABASE_ANON_KEY を設定してください。',
    )
  }

  // 編集用パスワードのチェック（数字4桁）
  if (!isValidPasswordFormat(form.editPassword)) {
    throw new Error('編集用パスワードは数字4桁で入力してください。')
  }

  // パスワードのハッシュ化はデータベース側で行う（ブラウザには渡さない）
  return createCard(buildRegistrationPayload(form), form.editPassword)
}
