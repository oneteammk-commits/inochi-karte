import { todayInJapan } from './wareki'

/** 今日の日付（日本の日付）を「2026-12-24」の形で返す */
export function todayIsoInJapan(now: Date = new Date()): string {
  const t = todayInJapan(now)
  return `${t.y}-${String(t.m).padStart(2, '0')}-${String(t.d).padStart(2, '0')}`
}

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

/**
 * 宿泊先をカルテに出すか。名前と出発予定日の両方があり、出発予定日の当日（日本の日付）まで出す。
 * 翌日からは出さない（もうそこにいないため）。保存している情報は消さない
 */
export function isStayVisible(
  name: string | null | undefined,
  until: string | null | undefined,
  now: Date = new Date(),
): boolean {
  return !!name?.trim() && isDate(until) && until >= todayIsoInJapan(now)
}

export type StayForm = {
  residenceType: string
  residenceCountry: string
  stayName: string
  stayUntil: string
}

/**
 * 「海外に住んでいる」人の欄を確かめる。必須は住んでいる国・地域だけ。
 * 宿泊先は入れたい人だけで、入れるときは名前と出発予定日の両方
 * savedUntil: 編集画面で、前から保存されている日付（過ぎていても、変えていなければそのまま保存できる）
 */
export function validateAbroad(
  data: StayForm,
  t: (key: string) => string,
  savedUntil = '',
): { field: string; message: string } | null {
  if (data.residenceType !== 'abroad') return null
  if (!data.residenceCountry) return { field: 'residenceCountry', message: t('register.errorResidenceCountry') }
  if (!data.stayName.trim() && data.stayUntil) return { field: 'stayName', message: t('register.errorStayName') }
  if (data.stayName.trim() && !data.stayUntil) return { field: 'stayUntil', message: t('register.errorStayUntil') }
  if (data.stayUntil && data.stayUntil !== savedUntil && data.stayUntil < todayIsoInJapan()) {
    return { field: 'stayUntil', message: t('register.errorStayUntilPast') }
  }
  return null
}
