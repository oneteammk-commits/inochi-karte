import { QRCodeSVG } from 'qrcode.react'
import { useTranslation } from 'react-i18next'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { lookupPostalCode } from '../lib/postalCodeLookup'
import { EmergencyRelationshipField } from './EmergencyRelationshipField'
import { ImeAwareInput } from './ImeAwareField'
import { MedicalFreeTextField } from './MedicalFreeTextField'
import { MedicationBlock } from './MedicationBlock'
import { uploadMedicationPhoto } from '../lib/uploadMedicationPhoto'
import { VoiceGuide } from './VoiceGuide'
import { BirthDateField, isCompleteBirthDate } from './BirthDateField'
import { resolveEmergencyRelationshipForSave } from '../lib/emergencyRelationship'
import {
ALLERGY_TAGS,  CHRONIC_TAGS,
  FACILITY_TYPES,
  PREFECTURES,
} from '../data/registrationConstants'
import { validateAbroad } from '../lib/stay'
import { ResidenceField, AbroadFields } from './ResidenceFields'
import { persistRegistration } from '../lib/persistRegistration'
import { persistPetRegistrations } from '../lib/persistPetRegistrations'
import { addMyCard } from '../lib/storage'
import { StepPetSection } from './StepPetSection'
import { createEmptyPetRow } from '../types/pet'
import type { PetRow } from '../types/pet'
import { readWhyMode, WhyModeContext } from './WhyHint'
import { RequiredContext, RequiredField, RequiredMark, StepErrorTop } from './RequiredField'
import { CompareContext, readVariant, type CompareState } from './CompareModes'
import { ModeSelect } from './ModeSelect'
import { PetQrBlock } from './PetQrBlock'
import { fetchCard } from '../lib/cardApi'
import type { PetRegistrationRow } from '../types/petRegistration'
import type { MedicationRow, RegistrationFormState } from '../types/registration'

export type { MedicationRow, RegistrationFormState }

function createEmptyMedicationRow(): MedicationRow {
  return {
    id: crypto.randomUUID(),
    name: '',
    photoPreviews: [],
  }
}

const initialForm: RegistrationFormState = {
  fullName: '',
  furigana: '',
  birthDate: '',
  emergencyContactRelationshipKey: '',
  emergencyContactRelationshipOther: '',
  emergencyContactName: '',
  emergencyContactFurigana: '',
  emergencyContactPhone: '',
  residenceType: '',
  residenceCountry: '',
  nationality: '',
  stayName: '',
  stayUntil: '',
  postalCode: '',
  prefecture: '',
  city: '',
  addressDetail: '',
  facilityName: '',
  facilityType: '',
  allergyTags: [],
  chronicTags: [],
  allergyOther: '',
  chronicOther: '',
  hospitalName: '',
  dailyNotes: '',
  medications: [createEmptyMedicationRow()],
  registerPetsEnabled: false,
  cardMode: '',
  pets: [],
  editPassword: '',
}

/** 登録の種類: null = まだ選んでいない（最初の選択画面を出す） */
type RegisterMode = null | 'person' | 'pet'

/** 「わたしの情報」: これまでどおりの順番（ペットは最後のページでいっしょに登録できる） */
const PERSON_STEPS = ['basic', 'region', 'tags', 'meds', 'password', 'done'] as const
/** 「わたしとペット」: ペットの情報から入力。飼い主はお名前と電話だけ必須 */
const PET_STEPS = ['pets', 'owner', 'password', 'done'] as const
type StepKey = (typeof PERSON_STEPS)[number] | (typeof PET_STEPS)[number]

function stepsFor(mode: RegisterMode): readonly StepKey[] {
  return mode === 'pet' ? PET_STEPS : PERSON_STEPS
}

const VOICE_KEY = 'sitte_voice_guide'
/** 声のご案内を使っている人は、選択画面を飛ばして「わたしの情報」から始める（声の流れを止めないため） */
function initialMode(): RegisterMode {
  try {
    if (localStorage.getItem(VOICE_KEY) === 'on') return 'person'
  } catch {
    // noop
  }
  return null
}

function toggleInList(list: string[], value: string): string[] {
  if (list.includes(value)) {
    return list.filter((v) => v !== value)
  }
  return [...list, value]
}

/** 足りない欄を1つ見つける。field は、その欄のそばに知らせを出すための名前 */
function validateRegistrationStep(key: StepKey, data: RegistrationFormState, t: (key: string) => string): { field: string; message: string } | null {
  switch (key) {
    case 'basic': {
      if (!data.fullName.trim()) return { field: 'fullName', message: t('register.errorName') }
      if (!data.birthDate) return { field: 'birthDate', message: t('register.errorBirthDate') }
      if (!isCompleteBirthDate(data.birthDate)) return { field: 'birthDate', message: t('register.errorBirthDateIncomplete') }
      if (
        !resolveEmergencyRelationshipForSave(
          data.emergencyContactRelationshipKey,
          data.emergencyContactRelationshipOther,
        )
      ) {
        return { field: 'relationship', message: t('register.errorEmergencyRelationship') }
      }
      if (!data.emergencyContactName.trim()) return { field: 'emergencyName', message: t('register.errorEmergencyName') }
      if (!data.emergencyContactPhone.trim()) return { field: 'emergencyPhone', message: t('register.errorEmergencyPhone') }
      return null
    }
    case 'region': {
      if (!data.residenceType) return { field: 'residenceType', message: t('register.errorResidence') }
      if (data.residenceType === 'abroad') return validateAbroad(data, t)
      if (data.postalCode.replace(/\D/g, '').length !== 7) {
        return { field: 'postalCode', message: t('register.errorPostalCode') }
      }
      if (!data.prefecture) return { field: 'prefecture', message: t('register.errorPrefecture') }
      if (!data.city.trim()) return { field: 'city', message: t('register.errorCity') }
      if (!data.facilityType) return { field: 'facilityType', message: t('register.errorFacilityType') }
      return null
    }
    case 'pets': {
      // 「わたしとペット」: ペットの名前が1匹分は入っていること
      if (!data.pets.some((p) => p.petName.trim())) return { field: 'petName', message: t('register.errorPetName') }
      return null
    }
    case 'owner': {
      // 「わたしとペット」: 飼い主はお名前と電話番号だけ必須。生年月日は入れるなら最後まで
      if (!data.fullName.trim()) return { field: 'fullName', message: t('register.errorName') }
      if (!data.emergencyContactPhone.trim()) return { field: 'emergencyPhone', message: t('register.errorOwnerPhone') }
      if (data.birthDate && !isCompleteBirthDate(data.birthDate)) return { field: 'birthDate', message: t('register.errorBirthDateIncomplete') }
      return null
    }
    case 'password': {
      if (!data.editPassword) return { field: 'editPassword', message: t('register.errorPassword') }
      if (!/^\d{4}$/.test(data.editPassword)) return { field: 'editPassword', message: t('register.errorPasswordFormat') }
      return null
    }
    default:
      return null
  }
}

type WizardState = {
  step: number
  registrationId: string | null
}

const DRAFT_KEY = 'sitte_registration_draft_v1'

export function RegistrationForm() {
  const { t } = useTranslation()
  const [whyMode] = useState(readWhyMode)
  // 重要ラベル・文字と色・画面の長さの形（11/19 に決定。CompareModes.tsx の DEFAULT_VARIANTS）
  const [compare] = useState<CompareState>(() => ({
    imp: readVariant('imp'),
    ud: readVariant('ud'),
    fold: readVariant('fold'),
  }))
  const [mode, setMode] = useState<RegisterMode>(initialMode)
  const steps = stepsFor(mode)
  const [wizard, setWizard] = useState<WizardState>({ step: 0, registrationId: null })
  const [form, setForm] = useState<RegistrationFormState>(initialForm)
  const [stepError, setStepError] = useState<string | null>(null)
  // 足りない欄の名前。欄のそばに知らせを出す（欄に関係しない知らせのときは null で、ページの上に出す）
  const [errorField, setErrorField] = useState<string | null>(null)
  // 同じ欄が足りないまま「次へ」を何度押しても、そのたびに欄まで動かすための数
  const [errorCount, setErrorCount] = useState(0)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const submitLockRef = useRef(false)
  // 音声ガイドが画面の項目を読むための入れ物
  const formElRef = useRef<HTMLFormElement>(null)
  // お薬写真のアップロード中件数(0より大きい間は「次へ」を止める)
  const [photoUploading, setPhotoUploading] = useState(0)
  const photoUploadingRef = useRef(0)
  photoUploadingRef.current = photoUploading
  const formRef = useRef(form)
  formRef.current = form
  const wizardRef = useRef(wizard)
  wizardRef.current = wizard
  const stepsRef = useRef(steps)
  stepsRef.current = steps

  // 自動下書き保存: 入力途中で画面が作り直されても、続きから再開できる
  const [draftAvailable, setDraftAvailable] = useState<boolean>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY)
      if (!raw) return false
      const d = JSON.parse(raw)
      return !!(d && d.form && typeof d.form === 'object')
    } catch {
      return false
    }
  })
  useEffect(() => {
    if (wizard.registrationId) return
    if (draftAvailable) return
    try {
      if (!mode) return
      localStorage.setItem(DRAFT_KEY, JSON.stringify({ form, step: wizard.step, mode, savedAt: Date.now() }))
    } catch {
      // 保存できない環境でも入力は継続できる
    }
  }, [form, wizard.step, wizard.registrationId, draftAvailable, mode])
  const restoreDraft = () => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY)
      if (raw) {
        const d = JSON.parse(raw)
        if (d && d.form && typeof d.form === 'object') {
          // 以前の下書き（登録の種類が無いもの）は「わたしの情報」として続ける
          const m: RegisterMode = d.mode === 'pet' ? 'pet' : 'person'
          setMode(m)
          setForm({ ...initialForm, ...d.form, cardMode: m === 'pet' ? 'pet' : '' })
          const maxStep = stepsFor(m).length - 2
          setWizard((w) => ({ ...w, step: typeof d.step === 'number' ? Math.min(Math.max(d.step, 0), maxStep) : 0 }))
        }
      }
    } catch {
      // 壊れた下書きは無視して最初から
    }
    setDraftAvailable(false)
  }
  const discardDraft = () => {
    try {
      localStorage.removeItem(DRAFT_KEY)
    } catch {
      // noop
    }
    setDraftAvailable(false)
  }

  const activeStep = wizard.step
  const activeKey: StepKey = steps[Math.min(activeStep, steps.length - 1)]
  // ページが変わったら、新しいページの見出しに移る（iPhoneのVoiceOverなどで、新しいページの名前から読まれるように）
  const prevStepRef = useRef(activeStep)
  useEffect(() => {
    if (prevStepRef.current === activeStep) return
    prevStepRef.current = activeStep
    const h = formElRef.current?.querySelector('h2') as HTMLElement | null
    if (!h) return
    h.setAttribute('tabindex', '-1')
    h.style.outline = 'none'
    h.focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  }, [activeStep])
  const registrationId = wizard.registrationId

  // 足りない欄があるときは、その欄が見えるところまで画面を動かす
  useEffect(() => {
    if (errorCount === 0) return
    const box = formElRef.current?.querySelector('[data-field-error]')?.closest('[data-field]')
    // 閉じてある「ほかの情報も入れる」の中の欄なら、開いてから動かす
    const folded = box?.closest('details')
    if (folded) folded.open = true
    box?.scrollIntoView({ block: 'center' })
  }, [errorCount])

  // 足りなかった欄に入れたら、その知らせを消す
  useEffect(() => {
    if (!errorField) return
    if (validateRegistrationStep(activeKey, form, t)?.field === errorField) return
    setErrorField(null)
    setStepError(null)
  }, [form, activeKey, errorField, t])

  const qrPayload = useMemo(() => {
    if (!registrationId) return ''
    const base =
      typeof window !== 'undefined' ? window.location.origin : 'https://inochi-karte.app'
    return `${base}/card/${registrationId}`
  }, [registrationId])

  const updateForm = useCallback((patch: Partial<RegistrationFormState>) => {
    setForm((prev) => ({ ...prev, ...patch }))
  }, [])

  const goNext = async () => {
    if (submitLockRef.current) return
    const currentStep = wizardRef.current.step
    const currentSteps = stepsRef.current
    const currentKey = currentSteps[Math.min(currentStep, currentSteps.length - 1)]
    const data = formRef.current
    if (photoUploadingRef.current > 0) {
      setErrorField(null)
      setStepError(t('register.photoUploadWait'))
      return
    }
    const err = validateRegistrationStep(currentKey, data, t)
    setStepError(err?.message ?? null)
    setErrorField(err?.field ?? null)
    if (err) {
      setErrorCount((n) => n + 1)
      return
    }
    setStepError(null)

    if (currentKey === 'password') {
      submitLockRef.current = true
      setIsSubmitting(true)
      try {
        const savedId = await persistRegistration(data)
        if (data.registerPetsEnabled) {
          await persistPetRegistrations(savedId, data.pets, data.editPassword)
        }
        addMyCard(savedId, data.fullName.trim())
        try {
          localStorage.removeItem(DRAFT_KEY)
        } catch {
          // noop
        }
        setWizard((w) => ({
          step: Math.min(w.step + 1, currentSteps.length - 1),
          registrationId: savedId,
        }))
      } catch (e) {
        setErrorField(null)
        setStepError(e instanceof Error ? e.message : '登録に失敗しました。')
      } finally {
        submitLockRef.current = false
        setIsSubmitting(false)
      }
      return
    }

    setWizard((w) => {
      const maxIdx = currentSteps.length - 1
      const nextStep = Math.min(w.step + 1, maxIdx)
      return { step: nextStep, registrationId: w.registrationId }
    })
  }

  const goBack = () => {
    setErrorField(null)
    setStepError(null)
    // 最初のページで「戻る」を押したら、登録の種類を選ぶ画面に戻る（声のご案内中は戻らない）
    if (wizardRef.current.step === 0) {
      if (!initialMode()) setMode(null)
      return
    }
    setWizard((w) => ({ ...w, step: Math.max(w.step - 1, 0) }))
  }

  /** 最初の画面で登録の種類を選んだとき */
  const chooseMode = (m: 'person' | 'pet') => {
    setStepError(null)
    setMode(m)
    setWizard({ step: 0, registrationId: null })
    if (m === 'pet') {
      setForm((prev) => ({
        ...prev,
        cardMode: 'pet',
        registerPetsEnabled: true,
        pets: prev.pets.length > 0 ? prev.pets : [createEmptyPetRow()],
      }))
    } else {
      setForm((prev) => ({ ...prev, cardMode: '' }))
    }
  }

  const handleFormSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (activeKey === 'done' || isSubmitting) return
    void goNext()
  }

  const addMedicationRow = useCallback(() => {
    setForm((prev) => ({
      ...prev,
      medications: [...prev.medications, createEmptyMedicationRow()],
    }))
  }, [])

  const removeMedicationRow = useCallback((id: string) => {
    setForm((prev) => {
      const next = prev.medications.filter((m) => m.id !== id)
      return {
        ...prev,
        medications: next.length ? next : [createEmptyMedicationRow()],
      }
    })
  }, [])

  const updateMedication = useCallback((id: string, patch: Partial<Omit<MedicationRow, 'id'>>) => {
    setForm((prev) => ({
      ...prev,
      medications: prev.medications.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    }))
  }, [])

  const updateMedicationPhotos = useCallback(async (id: string, files: FileList | File[] | null) => {
    if (!files || files.length === 0) return
    setPhotoUploading((n) => n + 1)
    setStepError(null)
    try {
      // 写真は圧縮してストレージへ保存し、カルテにはURLだけを持たせる(枚数が増えても軽い)
      const uploaded = await Promise.all(Array.from(files).map((f) => uploadMedicationPhoto(f)))
      setForm((prev) => ({
        ...prev,
        medications: prev.medications.map((m) =>
          m.id === id ? { ...m, photoPreviews: [...m.photoPreviews, ...uploaded] } : m,
        ),
      }))
    } catch {
      setStepError(t('register.photoUploadError'))
    } finally {
      setPhotoUploading((n) => Math.max(0, n - 1))
    }
  }, [t])

  const addPetRow = useCallback(() => {
    setForm((prev) => ({
      ...prev,
      pets: [...prev.pets, createEmptyPetRow()],
    }))
  }, [])

  const removePetRow = useCallback((id: string) => {
    setForm((prev) => {
      const next = prev.pets.filter((p) => p.id !== id)
      return { ...prev, pets: next }
    })
  }, [])

  const updatePet = useCallback((id: string, patch: Partial<Omit<PetRow, 'id'>>) => {
    setForm((prev) => ({
      ...prev,
      pets: prev.pets.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }))
  }, [])

  const addPetPhoto = async (id: string, files: FileList | null) => {
    if (!files || files.length === 0) return
    const file = files[0]
    const toBase64 = () =>
      new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
        reader.onerror = () => reject(new Error('画像の読み込みに失敗しました。'))
        reader.readAsDataURL(file)
      })
    try {
      const encoded = await toBase64()
      if (!encoded) return
      setForm((prev) => ({
        ...prev,
        pets: prev.pets.map((p) =>
          p.id === id
            ? {
                ...p,
                medicationPhotoPreview: encoded,
                medicationPhotoUrl: null,
              }
            : p,
        ),
      }))
    } catch {
      setStepError('画像の読み込みに失敗しました。別の画像でお試しください。')
    }
  }

  const removePetPhoto = useCallback((id: string) => {
    setForm((prev) => ({
      ...prev,
      pets: prev.pets.map((p) =>
        p.id === id
          ? { ...p, medicationPhotoPreview: null, medicationPhotoUrl: null }
          : p,
      ),
    }))
  }, [])

  const removeMedicationPhoto = useCallback((id: string, index: number) => {
    setForm((prev) => ({
      ...prev,
      medications: prev.medications.map((m) =>
        m.id === id
          ? { ...m, photoPreviews: m.photoPreviews.filter((_, i) => i !== index) }
          : m,
      ),
    }))
  }, [])

  const draftBanner = draftAvailable && !registrationId && (
    <div className="mb-6 rounded-2xl border-2 border-amber-300 bg-amber-50 p-4">
      <p className="mb-3 text-sm font-semibold text-amber-900">
        入力途中のデータがあります。続きから入力しますか?
      </p>
      <div className="flex gap-3">
        <button
          style={{ color: '#ffffff' }}
          type="button"
          onClick={restoreDraft}
          className="flex-1 rounded-xl bg-red-700 py-2.5 text-sm font-bold text-white hover:bg-red-800"
        >
          続きから入力する
        </button>
        <button
          type="button"
          onClick={discardDraft}
          className="flex-1 rounded-xl border border-stone-300 bg-white py-2.5 text-sm font-semibold text-stone-700 hover:bg-stone-50"
        >
          最初から入力する
        </button>
      </div>
    </div>
  )

  const stepLabel = (key: StepKey): string => {
    switch (key) {
      case 'basic':
        return t('register.step1')
      case 'region':
        return t('register.step2')
      case 'tags':
        return t('register.step3')
      case 'meds':
        return t('register.step4')
      case 'password':
        return t('register.step5')
      case 'done':
        return t('register.step6')
      case 'pets':
        return t('register.stepPets')
      case 'owner':
        return t('register.stepOwner')
    }
  }

  return (
    <WhyModeContext.Provider value={whyMode}>
    <CompareContext.Provider value={compare}>
    <RequiredContext.Provider value={{ show: true, field: errorField, message: stepError }}>
    <div
      className="min-h-screen bg-stone-100 pb-16 pt-6 sm:pt-10"
      data-imp={compare.imp}
      data-ud={compare.ud}
      data-fold={compare.fold}
    >
      <main className="mx-auto max-w-lg px-4">
      <header className="mb-8 text-center">
          <p className="text-sm font-medium tracking-wide text-brand">{t('register.headerLabel')}</p>
          <div className="mt-1 flex items-center justify-center gap-3">
            <img src="/icon-192x192.png" alt="命のカルテ" className="w-12 h-12 rounded-2xl shadow-md" />
            <h1 className="text-2xl font-bold tracking-tight text-black sm:text-3xl">{t('register.title')}</h1>
          </div>
            <p className="mt-3 text-sm text-stone-600 leading-relaxed">
              {t('register.subtitle1')}
            </p>
                      </header>

        {mode === null ? (
          <>
            {draftBanner}
            <ModeSelect onChoose={chooseMode} />
          </>
        ) : (
        <>
        <VoiceGuide containerRef={formElRef} stepKey={activeStep} error={stepError} onNext={() => void goNext()} onBack={goBack} />

        <StepIndicator current={activeStep} labels={steps.map(stepLabel)} />

        {draftBanner}

        <form ref={formElRef} onSubmit={handleFormSubmit} noValidate className="block">
          <div className="rounded-2xl border border-stone-200/80 bg-white p-5 shadow-sm sm:p-8">
            {activeKey === 'basic' && (
<StepBasic form={form} onChange={updateForm} error={stepError} t={t} />            )}
            {activeKey === 'region' && (
<StepRegion form={form} onChange={updateForm} error={stepError} t={t} />            )}
            {activeKey === 'tags' && (
<StepMedicalTags form={form} onChange={updateForm} error={stepError} t={t} />            )}
           {activeKey === 'meds' && (
  <StepMedications
    form={form}
    onAddRow={addMedicationRow}
    onRemoveRow={removeMedicationRow}
    onUpdateMedication={updateMedication}
    onAddPhotos={updateMedicationPhotos}
    onRemovePhoto={removeMedicationPhoto}
error={stepError}
    t={t}  />
)}
            {activeKey === 'pets' && (
              <StepPetSection
                form={form}
                onChange={updateForm}
                onAddPet={addPetRow}
                onRemovePet={removePetRow}
                onUpdatePet={updatePet}
                onAddPetPhoto={addPetPhoto}
                onRemovePetPhoto={removePetPhoto}
                t={t}
                petMode
                error={stepError}
              />
            )}
            {activeKey === 'owner' && <StepOwner form={form} onChange={updateForm} error={stepError} t={t} />}
{activeKey === 'password' && (
              <>
                {mode !== 'pet' && (
                <StepPetSection
                  form={form}
                  onChange={updateForm}
                  onAddPet={addPetRow}
                  onRemovePet={removePetRow}
                  onUpdatePet={updatePet}
                  onAddPetPhoto={addPetPhoto}
                  onRemovePetPhoto={removePetPhoto}
                  t={t}
                />
                )}
                <StepEditPassword form={form} onChange={updateForm} error={stepError} t={t} />
              </>
            )}
{activeKey === 'done' && registrationId && (
  <StepComplete registrationId={registrationId} qrValue={qrPayload} t={t} petMode={mode === 'pet'} />
)}
          </div>

          {activeKey !== 'done' && (
            <nav className="mt-6 flex gap-3">
              <button
                type="button"
                onClick={goBack}
                disabled={(activeStep === 0 && !!initialMode()) || isSubmitting}
                className="flex-1 rounded-xl border border-stone-300 bg-white py-3 text-sm font-semibold text-stone-700 shadow-sm transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t('register.buttonBack')}
              </button>
              <button
                style={{ color: '#ffffff' }}
                type="submit"
                disabled={isSubmitting || photoUploading > 0}
                className="flex-1 rounded-xl bg-brand py-3 text-sm font-semibold text-white shadow-md shadow-brand/25 transition hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isSubmitting
                  ? t('register.saving')
                  : activeKey === 'password'
                    ? t('register.buttonRegister')
                    : t('register.buttonNext')}
              </button>
            </nav>
          )}
        </form>
        </>
        )}
      </main>
    </div>
    </RequiredContext.Provider>
    </CompareContext.Provider>
    </WhyModeContext.Provider>
  )
}

function StepIndicator({ current, labels }: { current: number; labels: string[] }) {
  const { t } = useTranslation()
  return (
    <ol
      aria-label={t('register.a11yProgress', { current: Math.min(current + 1, labels.length), total: labels.length })}
      className="mb-8 flex justify-between gap-1 text-[10px] font-medium text-stone-600 sm:text-xs"
    >
      {labels.map((label, i) => {
        const active = i === current
        const done = i < current
        return (
          <li key={label} aria-current={active ? 'step' : undefined} className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
            <span
              aria-hidden="true"
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold sm:h-9 sm:w-9 ${
                active
                  ? 'bg-brand text-white shadow-md shadow-brand/30'
                  : done
                    ? 'bg-brand-muted text-brand'
                    : 'bg-stone-200 text-stone-500'
              }`}
            >
              {done ? '✓' : i + 1}
            </span>
            <span
              className={`line-clamp-2 text-center leading-tight ${active ? 'text-brand font-semibold' : ''}`}
            >
              {label}
              {done && <span className="sr-only">{t('register.a11yStepDone')}</span>}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

export function StepBasic({
  form,
  onChange,
  error,
  t,
}: {
  form: RegistrationFormState
  onChange: (p: Partial<RegistrationFormState>) => void
  error: string | null
  t: (key: string) => string
}) {
  return (
    <section aria-labelledby="step-basic-title">
      <h2 id="step-basic-title" className="mb-6 text-lg font-bold text-stone-900">
        {t('register.basicTitle')}
      </h2>
      <StepErrorTop message={error} />
      <div className="space-y-5">
        <RequiredField name="fullName">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-stone-700">{t('register.labelName')}<RequiredMark /></span>
            <ImeAwareInput
              autoComplete="name"
              aria-required="true"
              aria-label={t('register.labelName')}
              value={form.fullName}
              onValueChange={(v) => onChange({ fullName: v })}
              className="w-full rounded-xl border border-stone-300 px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2"
              placeholder={t('register.placeholderName')}
            />
          </label>
        </RequiredField>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-stone-700">{t('register.labelFurigana')}</span>
          <ImeAwareInput
            value={form.furigana}
            onValueChange={(v) => onChange({ furigana: v })}
            className="w-full rounded-xl border border-stone-300 px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2"
            placeholder={t('register.placeholderFurigana')}
          />
        </label>
        <RequiredField name="birthDate">
          <BirthDateField value={form.birthDate} onChange={(birthDate) => onChange({ birthDate })} t={t} required />
        </RequiredField>
        <RequiredField name="relationship">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-stone-700">
              {t('register.labelEmergencyRelationship')}<RequiredMark />
            </span>
            <EmergencyRelationshipField
              relationshipKey={form.emergencyContactRelationshipKey}
              relationshipOther={form.emergencyContactRelationshipOther}
              onChange={onChange}
              t={t}
            />
          </label>
        </RequiredField>
        <RequiredField name="emergencyName">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-stone-700">{t('register.labelEmergencyName')}<RequiredMark /></span>
            <ImeAwareInput
              type="text"
              aria-required="true"
              aria-label={t('register.labelEmergencyName')}
              value={form.emergencyContactName}
              onValueChange={(v) => onChange({ emergencyContactName: v })}
              className="w-full rounded-xl border border-stone-300 px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2"
              placeholder={t('register.placeholderEmergencyName')}
            />
          </label>
        </RequiredField>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-stone-700">{t('register.labelEmergencyFurigana')}</span>
          <ImeAwareInput
            type="text"
            value={form.emergencyContactFurigana}
            onValueChange={(v) => onChange({ emergencyContactFurigana: v })}
            className="w-full rounded-xl border border-stone-300 px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2"
            placeholder={t('register.placeholderEmergencyFurigana')}
          />
        </label>
        <RequiredField name="emergencyPhone">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-stone-700">{t('register.labelEmergencyPhone')}<RequiredMark /></span>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              aria-required="true"
              aria-label={t('register.labelEmergencyPhone')}
              aria-describedby="hint-phone-abroad"
              value={form.emergencyContactPhone}
              onChange={(e) => onChange({ emergencyContactPhone: e.target.value })}
              className="w-full rounded-xl border border-stone-300 px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2"
              placeholder={t('register.placeholderEmergencyPhone')}
            />
            <p id="hint-phone-abroad" className="mt-1.5 text-balance text-xs font-medium leading-relaxed text-stone-700">
              {t('register.hintPhoneAbroad')}
            </p>
          </label>
        </RequiredField>
      </div>
    </section>
  )
}
/**
 * 「わたしとペット」の飼い主のページ。
 * 必須はお名前と電話番号だけ。そのほかは「ほかの情報も入れる」を開いたときだけ出す。
 */
function StepOwner({
  form,
  onChange,
  error,
  t,
}: {
  form: RegistrationFormState
  onChange: (p: Partial<RegistrationFormState>) => void
  error: string | null
  t: (key: string) => string
}) {
  const hasExtra = !!(
    form.furigana ||
    form.birthDate ||
    form.emergencyContactName ||
    form.emergencyContactRelationshipKey
  )
  const fieldClass =
    'w-full rounded-xl border border-stone-300 px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2'
  return (
    <section aria-labelledby="step-owner-title">
      <h2 id="step-owner-title" className="mb-2 text-lg font-bold text-stone-900">
        {t('register.ownerTitle')}
      </h2>
      <p className="mb-6 text-sm font-medium text-stone-700">{t('register.ownerSubtitle')}</p>
      <StepErrorTop message={error} />
      <div className="space-y-5">
        <RequiredField name="fullName">
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-stone-800">
              {t('register.labelOwnerName')}
              <span className="ml-1.5 rounded border border-red-800 bg-red-50 px-1.5 py-px text-[11px] font-bold text-red-900">
                {t('register.required')}
              </span>
            </span>
            <ImeAwareInput
              autoComplete="name"
              aria-required="true"
              aria-label={t('register.labelOwnerName')}
              value={form.fullName}
              onValueChange={(v) => onChange({ fullName: v })}
              className={fieldClass}
              placeholder={t('register.placeholderName')}
            />
          </label>
        </RequiredField>
        <RequiredField name="emergencyPhone">
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold text-stone-800">
              {t('register.labelOwnerPhone')}
              <span className="ml-1.5 rounded border border-red-800 bg-red-50 px-1.5 py-px text-[11px] font-bold text-red-900">
                {t('register.required')}
              </span>
            </span>
            <input
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              aria-required="true"
              aria-label={t('register.labelOwnerPhone')}
              aria-describedby="hint-owner-phone hint-phone-abroad"
              value={form.emergencyContactPhone}
              onChange={(e) => onChange({ emergencyContactPhone: e.target.value })}
              className={fieldClass}
              placeholder={t('register.placeholderEmergencyPhone')}
            />
            <p id="hint-owner-phone" className="mt-1.5 text-xs font-medium leading-relaxed text-stone-700">
              {t('register.hintOwnerPhone')}
            </p>
            <p id="hint-phone-abroad" className="mt-1.5 text-balance text-xs font-medium leading-relaxed text-stone-700">
              {t('register.hintPhoneAbroad')}
            </p>
          </label>
        </RequiredField>

        <details className="rounded-xl border border-stone-300 bg-stone-50 p-4" open={hasExtra}>
          <summary className="cursor-pointer text-sm font-bold text-stone-800">{t('register.ownerMore')}</summary>
          <div className="mt-4 space-y-5">
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-stone-700">{t('register.labelFurigana')}</span>
              <ImeAwareInput
                value={form.furigana}
                onValueChange={(v) => onChange({ furigana: v })}
                className={fieldClass}
                placeholder={t('register.placeholderFurigana')}
              />
            </label>
            <RequiredField name="birthDate">
              <BirthDateField value={form.birthDate} onChange={(birthDate) => onChange({ birthDate })} t={t} />
            </RequiredField>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-stone-700">
                {t('register.labelEmergencyRelationship')}
              </span>
              <EmergencyRelationshipField
                relationshipKey={form.emergencyContactRelationshipKey}
                relationshipOther={form.emergencyContactRelationshipOther}
                onChange={onChange}
                t={t}
              />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium text-stone-700">{t('register.labelEmergencyName')}</span>
              <ImeAwareInput
                type="text"
                value={form.emergencyContactName}
                onValueChange={(v) => onChange({ emergencyContactName: v })}
                className={fieldClass}
                placeholder={t('register.placeholderEmergencyName')}
              />
            </label>
          </div>
        </details>
        <p className="rounded-lg bg-sky-50 p-3 text-sm font-medium leading-relaxed text-sky-900">
          {t('register.ownerLaterNote')}
        </p>
      </div>
    </section>
  )
}

export function StepRegion({
  form,
  onChange,
  error,
  t,
}: {
  form: RegistrationFormState
  onChange: (p: Partial<RegistrationFormState>) => void
  error: string | null
  t: (key: string) => string
}) {
  const [postalLookupError, setPostalLookupError] = useState<string | null>(null)
  const [postalLookupLoading, setPostalLookupLoading] = useState(false)
  const lookupRequestId = useRef(0)

  const handlePostalCodeChange = (raw: string) => {
    onChange({ postalCode: raw })
    setPostalLookupError(null)

    const digits = raw.replace(/\D/g, '')
    if (digits.length !== 7) return

    const requestId = ++lookupRequestId.current
    setPostalLookupLoading(true)
    void lookupPostalCode(digits).then((result) => {
      if (lookupRequestId.current !== requestId) return
      setPostalLookupLoading(false)
      if (!result) {
        setPostalLookupError(t('register.postalLookupError'))
        return
      }
      onChange({ prefecture: result.prefecture, city: result.city })
    }).catch(() => {
      // 通信失敗(圏外・サービス停止など)でも「検索しています…」を残さず、手入力に進めるようにする
      if (lookupRequestId.current !== requestId) return
      setPostalLookupLoading(false)
      setPostalLookupError(t('register.postalLookupError'))
    })
  }

  return (
    <section aria-labelledby="step-region-title">
      <h2 id="step-region-title" className="mb-6 text-lg font-bold text-stone-900">
        {t('register.regionTitle')}
      </h2>
      <StepErrorTop message={error} />
      <div className="space-y-5">
        <ResidenceField form={form} onChange={onChange} t={t} />
        {form.residenceType === 'abroad' && <AbroadFields form={form} onChange={onChange} t={t} />}
        {form.residenceType === 'japan' && (
        <>
        <RequiredField name="postalCode">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-stone-700">
              {t('register.labelPostalCode')}<RequiredMark />
            </span>
            <ImeAwareInput
              autoComplete="postal-code"
              inputMode="numeric"
              aria-required="true"
              aria-label={t('register.labelPostalCode')}
              maxLength={8}
              placeholder={t('register.placeholderPostalCode')}
              value={form.postalCode ?? ''}
              onValueChange={handlePostalCodeChange}
              className="w-full rounded-xl border border-stone-300 px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2"
            />
            <span role="status" className="block">
              {postalLookupLoading && (
                <span className="mt-1.5 block text-xs text-stone-500">{t('register.postalLookupLoading')}</span>
              )}
              {postalLookupError && (
                <span className="mt-1.5 block text-xs text-amber-700">{postalLookupError}</span>
              )}
            </span>
          </label>
        </RequiredField>
        <RequiredField name="prefecture">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-stone-700">
              {t('register.labelPrefecture')}<RequiredMark />
            </span>
            <select
              aria-label={t('register.labelPrefecture')}
              aria-required="true"
              value={form.prefecture}
              onChange={(e) => onChange({ prefecture: e.target.value })}
              className="w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2"
            >
              <option value="">{t('register.selectPlaceholder')}</option>
              {PREFECTURES.map((p) => (
                <option key={p} value={p}>
  {t(`prefectures.${p}`)}              </option>
              ))}
            </select>
          </label>
        </RequiredField>
        <RequiredField name="city">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-stone-700">
              {t('register.labelCity')}<RequiredMark />
            </span>
            <ImeAwareInput
              aria-required="true"
              aria-label={t('register.labelCity')}
              aria-describedby="hint-city"
              value={form.city}
              onValueChange={(v) => onChange({ city: v })}
              className="w-full rounded-xl border border-stone-300 bg-stone-50 px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2"
              placeholder={t('register.placeholderCity')}
            />
            <p id="hint-city" className="mt-1.5 text-xs leading-relaxed text-stone-500">
              {t('register.hintCity')}
            </p>
          </label>
        </RequiredField>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-stone-700">
            {t('register.labelAddressDetail')}
            <span className="ml-1.5 font-normal text-stone-500">{t('register.optional')}</span>
          </span>
          <ImeAwareInput
            aria-label={`${t('register.labelAddressDetail')}${t('register.optional')}`}
            aria-describedby="hint-address-detail"
            value={form.addressDetail}
            onValueChange={(v) => onChange({ addressDetail: v })}
            className="w-full rounded-xl border border-stone-300 px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2"
            placeholder={t('register.placeholderAddressDetail')}
          />
          <p id="hint-address-detail" className="mt-1.5 text-xs leading-relaxed text-stone-500">
            {t('register.hintAddressDetail')}
          </p>
        </label>
        {/* 自宅のときは施設名は不要なので出さない */}
        {form.facilityType !== '自宅' && (
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-stone-700">
            {t('register.labelFacilityName')}<span className="ml-1.5 font-normal text-stone-500">{t('register.optional')}</span>
          </span>
          <ImeAwareInput
            value={form.facilityName}
            onValueChange={(v) => onChange({ facilityName: v })}
            className="w-full rounded-xl border border-stone-300 px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2"
            placeholder={t('register.placeholderFacilityName')}
          />
        </label>
        )}
        <RequiredField name="facilityType">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-stone-700">{t('register.labelFacilityType')}<RequiredMark /></span>
            <select
              aria-label={t('register.labelFacilityType')}
              aria-required="true"
              value={form.facilityType}
              onChange={(e) => onChange({ facilityType: e.target.value })}
              className="w-full rounded-xl border border-stone-300 bg-white px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2"
            >
              <option value="">{t('register.selectPlaceholder')}</option>
              {FACILITY_TYPES.map((type) => (
                <option key={type} value={type}>
  {t(`facilityTypes.${type}`)}              </option>
              ))}
            </select>
          </label>
        </RequiredField>
        {form.facilityType.includes('その他') && (
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-stone-700">{t('register.labelOtherFacility')}</span>
            <ImeAwareInput
              value={form.facilityName}
              onValueChange={(v) => onChange({ facilityName: v })}
              className="w-full rounded-xl border border-stone-300 px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2"
              placeholder={t('register.placeholderOtherFacility')}
            />
          </label>
        )}
        </>
        )}
      </div>
    </section>
  )
}function TagGrid({
  title,
  tags,
  selected,
onToggle,
  t,
  tKey,}: {
  title: string
  tags: readonly string[]
  selected: string[]
onToggle: (tag: string) => void
  t: (key: string) => string
  tKey: string}) {
  return (
    <div role="group" aria-label={title}>
    <p className="mb-2 text-lg font-bold text-stone-700" aria-hidden="true">{title}</p>
      <div className="flex flex-wrap gap-2">
        {tags.map((tag) => {
          const on = selected.includes(tag)
          return (
            <button
              key={tag}
              type="button"
              aria-pressed={on}
              onClick={() => onToggle(tag)}
              className={`rounded-full border px-3 py-1.5 text-sm font-medium transition ${
                on
                  ? 'border-brand bg-brand-muted text-brand ring-1 ring-brand/30'
                  : 'border-stone-200 bg-stone-50 text-stone-700 hover:border-stone-300'
              }`}
            >
{t(`${tKey}.${tag}`)}            </button>
          )
        })}
      </div>
    </div>
  )
}

export function StepMedicalTags({
  form,
  onChange,
  error,
  t,
}: {
  form: RegistrationFormState
  onChange: (p: Partial<RegistrationFormState>) => void
  error: string | null
  t: (key: string) => string
}) {
  return (
    <section aria-labelledby="step-tags-title">
      <h2 id="step-tags-title" className="mb-2 text-lg font-bold text-stone-900">
        {t('register.medicalTagsTitle')}
      </h2>
      <p className="mb-6 text-sm text-stone-600">
        {t('register.medicalTagsSubtitle')}
      </p>
      <StepErrorTop message={error} />
      <div className="space-y-8">
        <div>
          <TagGrid
            title={t('register.tagsAllergyTitle')}
            tags={ALLERGY_TAGS}
            selected={form.allergyTags}
onToggle={(tag) => onChange({ allergyTags: toggleInList(form.allergyTags, tag) })}
            t={t}
            tKey="allergyTags"          />
          <MedicalFreeTextField
            label={t('register.labelOtherFreeInput')}
            value={form.allergyOther}
            onValueChange={(v) => onChange({ allergyOther: v })}
            placeholder={t('register.placeholderAllergyOther')}
          />
        </div>
        <div>
          <TagGrid
            title={t('register.tagsChronicTitle')}
            tags={CHRONIC_TAGS}
            selected={form.chronicTags}
onToggle={(tag) => onChange({ chronicTags: toggleInList(form.chronicTags, tag) })}
            t={t}
            tKey="chronicTags"          />
          <MedicalFreeTextField
            label={t('register.labelOtherFreeInput')}
            value={form.chronicOther}
            onValueChange={(v) => onChange({ chronicOther: v })}
            placeholder={t('register.placeholderChronicOther')}
          />
        </div>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-stone-700">
            {t('register.labelHospital')}
          </span>
          <ImeAwareInput
            aria-label={t('register.labelHospital')}
            aria-describedby="hint-hospital"
            value={form.hospitalName}
            onValueChange={(v) => onChange({ hospitalName: v })}
            className="w-full rounded-xl border border-stone-300 px-4 py-3 text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2"
            placeholder={t('register.placeholderHospital')}
          />
          <span id="hint-hospital" className="mt-1.5 block text-xs text-stone-500">
            {t('register.hintHospital')}
          </span>
        </label>

        <MedicalFreeTextField
          label={t('register.labelDailyNotes')}
          value={form.dailyNotes}
          onValueChange={(v) => onChange({ dailyNotes: v })}
          placeholder={t('register.placeholderDailyNotes')}
          rows={4}
        />
      </div>
    </section>
  )
  }

export function StepMedications({
  form,
  onAddRow,
  onRemoveRow,
  onUpdateMedication,
  onAddPhotos,
  onRemovePhoto,
  error,
  t,
}: {
  form: RegistrationFormState
  onAddRow: () => void
  onRemoveRow: (id: string) => void
  onUpdateMedication: (id: string, patch: Partial<Omit<MedicationRow, 'id'>>) => void
  onAddPhotos: (id: string, files: FileList | File[] | null) => Promise<void>
  onRemovePhoto: (id: string, index: number) => void
  error: string | null
  t: (key: string, options?: { num?: number }) => string
}) {
  return (
    <section aria-labelledby="step-med-title">
      <h2 id="step-med-title" className="mb-2 text-lg font-bold text-stone-900">
        {t('register.medicationsTitle')}
      </h2>
      <p className="mb-6 text-sm text-stone-600">
        {t('register.medicationsSubtitle')}
      </p>
      <StepErrorTop message={error} />

      <div className="space-y-6">
        {form.medications.map((med, index) => (
          <MedicationBlock
            key={med.id}
            med={med}
            index={index}
            canRemove={form.medications.length > 0}
            onRemoveRow={onRemoveRow}
            onUpdateMedication={onUpdateMedication}
            onAddPhotos={onAddPhotos}
            onRemovePhoto={onRemovePhoto}
            t={t}
          />
        ))}
        <button
          type="button"
          onClick={onAddRow}
          className="w-full rounded-xl border-2 border-dashed border-stone-300 py-3 text-sm font-semibold text-brand transition hover:border-brand hover:bg-brand-50"
        >
          {t('register.buttonAddMedicine')}
        </button>
      </div>
    </section>
  )
}

function StepEditPassword({
  form,
  onChange,
  error,
  t,
}: {
  form: RegistrationFormState
  onChange: (p: Partial<RegistrationFormState>) => void
  error: string | null
  t: (key: string) => string
}) {
  return (
    <section aria-labelledby="step-edit-password-title">
      <h2 id="step-edit-password-title" className="mb-6 text-lg font-bold text-stone-900">
        {t('register.editPasswordTitle')}
      </h2>
      <StepErrorTop message={error} />
      <div className="space-y-5">
        <div className="rounded-xl bg-stone-50 p-4 text-sm text-stone-700">
          <p className="mb-2 font-semibold text-stone-900">
            {t('register.editPasswordDescription')}
          </p>
          <ul className="list-disc pl-5 space-y-1">
            <li>{t('register.editPasswordRule1')}</li>
            <li>{t('register.editPasswordRule2')}</li>
            <li>{t('register.editPasswordRule3')}</li>
          </ul>
        </div>
        <RequiredField name="editPassword">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-stone-700">
              {t('register.editPasswordLabel')}<RequiredMark />
            </span>
            <ImeAwareInput
              type="password"
              inputMode="numeric"
              maxLength={4}
              autoComplete="off"
              aria-required="true"
              aria-label={t('register.editPasswordLabel')}
              value={form.editPassword}
              onValueChange={(v) => onChange({ editPassword: v.replace(/[^0-9]/g, '') })}
              className="w-full rounded-xl border border-stone-300 px-4 py-3 text-center text-2xl tracking-[0.5em] text-stone-900 outline-none ring-brand/30 transition focus:border-brand focus:ring-2"
              placeholder="••••"
            />
          </label>
        </RequiredField>
      </div>
    </section>
  )
}function StepComplete({
  registrationId,
  qrValue,
  t,
  petMode = false,
}: {
  registrationId: string
  qrValue: string
  t: (key: string) => string
  petMode?: boolean
}) {
  const viewUrl = "/card/" + registrationId
  // 「わたしとペット」のときは、首輪用（ペット用）の二次元コードもこの画面で見せる
  const [pets, setPets] = useState<PetRegistrationRow[]>([])
  useEffect(() => {
    if (!petMode) return
    let alive = true
    void fetchCard(registrationId).then((b) => {
      if (alive && b) setPets(b.pets)
    })
    return () => {
      alive = false
    }
  }, [petMode, registrationId])
  return (
  <section className="text-center" aria-labelledby="step-done-title">
      <div className="mb-4 flex items-center justify-center gap-3">
        <img src="/icon-192x192.png" alt="命のカルテ" className="w-12 h-12 rounded-2xl shadow-md" />
        <h2 id="step-done-title" className="text-xl font-bold text-black">
          {t('register.doneTitle')}
        </h2>
      </div>
      <p className="mb-8 text-base leading-relaxed text-black">
        {t('register.doneMessage')}
      </p>
      <div className="mx-auto mb-6 flex justify-center rounded-2xl border border-stone-200 bg-[#FDF7EC] p-6 shadow-inner">
        <QRCodeSVG
          value={qrValue}
          size={200}
          level="M"
          includeMargin
          fgColor="#374A66"
          bgColor="#FDF7EC"
        />
      </div>
      <p className="mb-1 text-sm font-medium tracking-wide text-stone-600">
        {t('register.registrationId')}
      </p>
      <p className="mb-8 font-mono text-sm text-black break-all">{registrationId}</p>
      {petMode && pets.length > 0 && (
        <div className="mb-8 space-y-4 text-left">
          {pets.map((p) => (
            <PetQrBlock key={p.id} petId={p.id} petName={p.pet_name} />
          ))}
        </div>
      )}
      <a href={viewUrl} className="block w-full bg-red-700 hover:bg-red-800 text-white text-center py-5 rounded-2xl text-lg font-bold shadow-md mb-3">{t('register.buttonViewCard')}</a>
      <a href="/" className="block w-full bg-white border-2 border-stone-400 hover:bg-stone-50 text-black text-center py-4 rounded-2xl text-base font-bold">{t('register.buttonHome')}</a>
    </section>
  )
}
