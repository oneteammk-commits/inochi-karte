import type { PetRow } from './pet'

export type { PetRow } from './pet'

export type MedicationRow = {
  id: string
  name: string
  photoPreviews: string[]
}
export type RegistrationFormState = {
  fullName: string
  furigana: string
  birthDate: string
  /** 続柄プルダウンの値（preset key または other） */
  emergencyContactRelationshipKey: string
  /** 続柄が other のときの自由入力 */
  emergencyContactRelationshipOther: string
  emergencyContactName: string
  emergencyContactFurigana: string
  emergencyContactPhone: string
  /** 'japan' = 日本に住んでいる / 'abroad' = 海外に住んでいる / '' = まだ選んでいない */
  residenceType: '' | 'japan' | 'abroad'
  /** 住んでいる国・地域（2文字のコード）。海外に住んでいる人だけ */
  residenceCountry: string
  /** 国籍（2文字のコード）。海外に住んでいる人だけ・任意 */
  nationality: string
  /** 宿泊先の名前。海外に住んでいる人だけ・任意（入れるときは出発予定日も） */
  stayName: string
  /** 出発予定日（2026-12-24 の形） */
  stayUntil: string
  postalCode: string
  prefecture: string
  city: string
  addressDetail: string
  facilityName: string
  facilityType: string
  allergyTags: string[]
  chronicTags: string[]
  allergyOther: string
  chronicOther: string
  /** かかりつけ病院（人）の名称 */
  hospitalName: string
  dailyNotes: string
  medications: MedicationRow[]
  registerPetsEnabled: boolean
  /** 登録の種類。'pet' = 「わたしとペット」（飼い主は名前と電話だけでも登録できる）、'' = これまでどおり */
  cardMode: '' | 'pet'
  pets: PetRow[]
  editPassword: string
}
