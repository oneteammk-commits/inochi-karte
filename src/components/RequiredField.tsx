import { createContext, useContext, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * 登録画面の「必須」の印と、入れ忘れのお知らせ。
 * - どの欄が必須かは RegistrationForm の validateRegistrationStep が決める（印はそれに合わせて付ける）
 * - 編集画面では出さない（編集は、足りない欄があっても保存できるため）
 */
export const RequiredContext = createContext<{ show: boolean; field: string | null; message: string | null }>({
  show: false,
  field: null,
  message: null,
})

/**
 * 「必須」の印。「わたしとペット」の飼い主のページと同じ形。印を出さない画面では fallback を出す
 * always: 編集画面でも空欄では進めない欄（海外に住む人の欄）。どの画面でも印を出す
 */
export function RequiredMark({ fallback = null, always = false }: { fallback?: ReactNode; always?: boolean }) {
  const { t } = useTranslation()
  const { show } = useContext(RequiredContext)
  if (!show && !always) return <>{fallback}</>
  return (
    <span
      data-required
      className="ml-1.5 inline-block whitespace-nowrap rounded border border-red-800 bg-red-50 px-1.5 py-px text-[11px] font-bold text-red-900"
    >
      {t('register.required')}
    </span>
  )
}

/** 必須の欄1つ。足りないときは、赤い枠で囲んで、すぐ上に知らせを出す */
export function RequiredField({ name, children }: { name: string; children: ReactNode }) {
  const { field, message } = useContext(RequiredContext)
  const missing = field === name && !!message
  return (
    <div data-field={name} className={missing ? 'rounded-xl bg-red-50 p-3 ring-2 ring-red-700' : undefined}>
      {missing && (
        <p role="alert" data-field-error className="mb-2 text-sm font-bold text-red-700">
          {message}
        </p>
      )}
      {children}
    </div>
  )
}

/** ページの上の知らせ。欄のそばに出しているときは、同じ文を二度出さない */
export function StepErrorTop({ message }: { message: string | null }) {
  const { field } = useContext(RequiredContext)
  if (!message || field) return null
  return (
    <p role="alert" className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-100">
      {message}
    </p>
  )
}
