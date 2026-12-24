import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { RegistrationFormState } from '../types/registration'
import { NATIONALITY_CODES, RESIDENCE_CODES, countryOptions } from '../data/countries'
import { ImeAwareInput } from './ImeAwareField'
import { RequiredField, RequiredMark } from './RequiredField'

type Props = {
  form: RegistrationFormState
  onChange: (p: Partial<RegistrationFormState>) => void
  t: (key: string) => string
}

const LABEL = 'mb-1.5 block text-sm font-medium text-stone-700'
const FIELD =
  'w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2'

/** 最初に選ぶ「日本に住んでいる／海外に住んでいる」 */
export function ResidenceField({ form, onChange, t }: Props) {
  return (
    <RequiredField name="residenceType">
      <label className="block">
        <span className={LABEL}>
          {t('register.labelResidence')}
          <RequiredMark />
        </span>
        <select
          data-voice-rerender
          aria-label={t('register.labelResidence')}
          aria-required="true"
          value={form.residenceType}
          onChange={(e) => onChange({ residenceType: e.target.value as RegistrationFormState['residenceType'] })}
          className={FIELD}
        >
          <option value="">{t('register.selectPlaceholder')}</option>
          <option value="japan">{t('register.residenceJapan')}</option>
          <option value="abroad">{t('register.residenceAbroad')}</option>
        </select>
      </label>
    </RequiredField>
  )
}

/**
 * 「海外に住んでいる」を選んだ人の欄。必須は住んでいる国・地域だけ。
 * 宿泊先の名前と出発予定日は、両方とも空欄でよい。片方を入れたら、もう片方も必須の印になる。
 * 空欄のときに「(任意)」とは書かず、下の注意書き（hintStay）で伝える（12/24 近藤さん決定）
 * （validateAbroad と同じ決まり。出発予定日の翌日からカルテに宿泊先を出さないため、日付が要る）
 */
export function AbroadFields({ form, onChange, t }: Props) {
  const { i18n } = useTranslation()
  const lang = (i18n.language || 'ja').split('-')[0]
  const residences = useMemo(() => countryOptions(RESIDENCE_CODES, lang), [lang])
  const nationalities = useMemo(() => countryOptions(NATIONALITY_CODES, lang), [lang])
  const optional = <span className="ml-1.5 font-normal text-stone-500">{t('register.optional')}</span>
  const stay = !!form.stayName.trim() || !!form.stayUntil
  const stayMark = stay && <RequiredMark always />
  return (
    <>
      <RequiredField name="residenceCountry">
        <label className="block">
          <span className={LABEL}>
            {t('register.labelResidenceCountry')}
            <RequiredMark always />
          </span>
          <select
            aria-label={t('register.labelResidenceCountry')}
            aria-required="true"
            value={form.residenceCountry}
            onChange={(e) => onChange({ residenceCountry: e.target.value })}
            className={FIELD}
          >
            <option value="">{t('register.selectPlaceholder')}</option>
            {residences.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </RequiredField>
      <label className="block">
        <span className={LABEL}>
          {t('register.labelNationality')}
          {optional}
        </span>
        <select
          aria-label={`${t('register.labelNationality')}${t('register.optional')}`}
          value={form.nationality}
          onChange={(e) => onChange({ nationality: e.target.value })}
          className={FIELD}
        >
          <option value="">{t('register.selectPlaceholder')}</option>
          {nationalities.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <RequiredField name="stayName">
        <label className="block">
          <span className={LABEL}>
            {t('register.labelStayName')}
            {stayMark}
          </span>
          <ImeAwareInput
            type="text"
            aria-label={t('register.labelStayName')}
            aria-required={stay}
            aria-describedby="hint-stay"
            value={form.stayName}
            onValueChange={(v) => onChange({ stayName: v })}
            className={FIELD}
            placeholder={t('register.placeholderStayName')}
          />
        </label>
      </RequiredField>
      <RequiredField name="stayUntil">
        <label className="block">
          <span className={LABEL}>
            {t('register.labelStayUntil')}
            {stayMark}
          </span>
          <input
            type="date"
            aria-label={t('register.labelStayUntil')}
            aria-required={stay}
            aria-describedby="hint-stay"
            value={form.stayUntil}
            onChange={(e) => onChange({ stayUntil: e.target.value })}
            className={`${FIELD} date-field`}
          />
        </label>
      </RequiredField>
      <p
        id="hint-stay"
        className="whitespace-pre-line rounded-xl border-2 border-amber-300 bg-amber-50 px-4 py-3 text-base font-bold leading-relaxed text-stone-900"
      >
        {t('register.hintStay')}
      </p>
    </>
  )
}
