import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { fetchCard, verifyCardPassword, isValidPasswordFormat } from '../lib/cardApi'
import { getMyCards } from '../lib/storage'
import { uploadMedicationPhoto } from '../lib/uploadMedicationPhoto'
import { updateRegistration } from '../lib/updateRegistration'
import { syncPetRegistrations } from '../lib/syncPetRegistrations'
import { petRegistrationToFormRow } from '../lib/petFormMapper'
import { parseEmergencyRelationshipFromDb } from '../lib/emergencyRelationship'
import { createEmptyPetRow, type PetRow } from '../types/pet'
import type { RegistrationFormState, MedicationRow } from '../types/registration'
import { ImeAwareInput } from './ImeAwareField'
import { RequiredContext } from './RequiredField'
import { validateAbroad } from '../lib/stay'
import {
  StepBasic,
  StepRegion,
  StepMedicalTags,
  StepMedications,
} from './RegistrationForm'
import { StepPetSection } from './StepPetSection'

function createEmptyMedicationRow(): MedicationRow {
  return {
    id: Math.random().toString(36).slice(2),
    name: '',
    photoPreviews: [],
  }
}

function dataToForm(data: any): RegistrationFormState {
  const rawMeds = Array.isArray(data.medications)
    ? data.medications
    : typeof data.medications === 'string'
    ? [data.medications]
    : []

  const medications: MedicationRow[] = rawMeds.length > 0
    ? rawMeds.map((m: any) => {
        const parsed = typeof m === 'string' ? JSON.parse(m) : m
        return {
          id: crypto.randomUUID(),
          name: parsed.name || '',
          photoPreviews: parsed.photo_urls || (parsed.photo_url ? [parsed.photo_url] : []),
        }
      })
    : [createEmptyMedicationRow()]

  const relationship = parseEmergencyRelationshipFromDb(data.emergency_contact_relationship || '')

  return {
    fullName: data.name || '',
    furigana: data.furigana || '',
    birthDate: data.birth_date || '',
    emergencyContactRelationshipKey: relationship.key,
    emergencyContactRelationshipOther: relationship.other,
    emergencyContactName: data.emergency_contact_name || '',
    emergencyContactFurigana: data.emergency_contact_furigana || '',
    emergencyContactPhone: data.emergency_contact_phone || '',
    // 前からの登録には、この項目が無い（すべて「日本に住んでいる」として扱う）
    residenceType: data.residence_type === 'abroad' ? 'abroad' : 'japan',
    residenceCountry: data.residence_country || '',
    nationality: data.nationality || '',
    stayName: data.stay_name || '',
    stayUntil: data.stay_until || '',
    prefecture: data.prefecture || '',
    city: data.city || '',
    addressDetail: data.address_detail || '',
    postalCode: data.postal_code || '',
    facilityName: data.facility_name || '',
    facilityType: data.facility_type || '',
    allergyTags: data.allergies || [],
    chronicTags: data.diseases || [],
    allergyOther: data.allergy_other || '',
    chronicOther: data.disease_other || '',
    hospitalName: data.hospital_name || '',
    dailyNotes: data.daily_notes || '',
    medications,
    registerPetsEnabled: false,
    cardMode: data.card_mode === 'pet' ? 'pet' : '',
    pets: [],
    editPassword: '',
  }
}

export function EditPage({ id }: { id: string }) {
  const { t, i18n } = useTranslation()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [hasPassword, setHasPassword] = useState(true)
  const [name, setName] = useState<string>('')
  const [inputPassword, setInputPassword] = useState('')
  const [isOwnDevice] = useState(() => getMyCards().some((c) => c.id === id))
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [isChecking, setIsChecking] = useState(false)
  const [langOpen, setLangOpen] = useState(false)

  const [form, setForm] = useState<RegistrationFormState | null>(null)
  const [editStep, setEditStep] = useState(0)
  // ページが変わったら、新しいページの見出しに移る（iPhoneのVoiceOverなどで、新しいページの名前から読まれるように）
  const stepBoxRef = useRef<HTMLDivElement>(null)
  const prevEditStepRef = useRef(editStep)
  useEffect(() => {
    if (prevEditStepRef.current === editStep) return
    prevEditStepRef.current = editStep
    const h = stepBoxRef.current?.querySelector('h2') as HTMLElement | null
    if (!h) return
    h.setAttribute('tabindex', '-1')
    h.style.outline = 'none'
    h.focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  }, [editStep])
  const [stepError, setStepError] = useState<string | null>(null)
  // 足りない欄の名前（欄のそばに知らせを出す）と、そこまで画面を動かすための数
  const [errorField, setErrorField] = useState<string | null>(null)
  const [errorCount, setErrorCount] = useState(0)
  const [savedStayUntil, setSavedStayUntil] = useState('')
  useEffect(() => {
    if (errorCount === 0) return
    const box = stepBoxRef.current?.querySelector('[data-field-error]')?.closest('[data-field]')
    box?.scrollIntoView({ block: 'center' })
  }, [errorCount])
  const [isSaving, setIsSaving] = useState(false)
  // お薬写真のアップロード中件数(0より大きい間は「次へ」「保存」を止める)
  const [photoUploading, setPhotoUploading] = useState(0)
  const [isSaved, setIsSaved] = useState(false)

  const STEP_LABELS_EDIT = [
    t('edit.step1'),
    t('edit.step2'),
    t('edit.step3'),
    t('edit.step4'),
    t('edit.step5'),
  ]

  const changeLanguage = (lng: string) => {
    i18n.changeLanguage(lng)
    setLangOpen(false)
  }

  useEffect(() => {
    const fetchData = async () => {
      // テーブルを直接読まず、IDを1件渡して1件だけ返す関数を使う
      const bundle = await fetchCard(id)
      if (!bundle) {
        setError(t('edit.notFound'))
        setLoading(false)
        return
      }

      const data = bundle.registration
      const pets = bundle.pets.map((row) => petRegistrationToFormRow(row))
      setHasPassword(bundle.hasPassword)
      setName(data.name)
      setSavedStayUntil(data.stay_until || '')
      setForm({
        ...dataToForm(data),
        registerPetsEnabled: pets.length > 0,
        pets: pets.length > 0 ? pets : [],
      })
      setLoading(false)
    }
    void fetchData()
  }, [id, t])

  const authMessage = (reason?: string): string => {
    switch (reason) {
      case 'locked':
        return t(
          'edit.passwordLocked',
          'パスワードの入力を続けて間違えたため、しばらく編集できません。15分ほど時間をおいてから、もう一度お試しください。',
        )
      case 'notset':
        return t(
          'edit.passwordNotOwnDevice',
          'このカルテは編集用パスワードが未設定です。登録したご本人のスマホ(登録に使った端末)から開くと、パスワードを設定できます。',
        )
      case 'notfound':
        return t('edit.notFound')
      case 'format':
        return t('edit.passwordFormatError', '数字4桁を入力してください')
      default:
        return t('edit.passwordMismatch', 'パスワードが一致しません（登録時に決めた4桁と異なります）')
    }
  }

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault()
    setAuthError(null)
    if (!isValidPasswordFormat(inputPassword)) {
      setAuthError(
        t('edit.passwordFormatError', '数字4桁を入力してください') +
          '（いま読み取れた数字: ' + inputPassword.length + '桁）',
      )
      return
    }
    setIsChecking(true)
    try {
      // 照合はデータベース側で行う。パスワードのハッシュはブラウザに渡らない。
      // 未設定カルテの初回設定は、これまでどおり登録に使った端末でのみ許可する。
      const result = await verifyCardPassword(id, inputPassword, isOwnDevice)
      if (result.ok) {
        setHasPassword(true)
        setIsAuthenticated(true)
      } else {
        setAuthError(authMessage(result.reason))
      }
    } catch {
      setAuthError(t('edit.passwordError'))
    } finally {
      setIsChecking(false)
    }
  }

  const updateForm = (patch: Partial<RegistrationFormState>) => {
    // 知らせが出ている欄を直したら、知らせを消す
    if (errorField && form && validateAbroad({ ...form, ...patch }, t, savedStayUntil)?.field !== errorField) {
      setErrorField(null)
      setStepError(null)
    }
    setForm((prev) => (prev ? { ...prev, ...patch } : prev))
  }

  const addMedicationRow = () => {
    setForm((prev) =>
      prev
        ? { ...prev, medications: [...prev.medications, createEmptyMedicationRow()] }
        : prev
    )
  }

  const removeMedicationRow = (mid: string) => {
    setForm((prev) => {
      if (!prev) return prev
      const next = prev.medications.filter((m) => m.id !== mid)
      return { ...prev, medications: next.length ? next : [createEmptyMedicationRow()] }
    })
  }

  const updateMedication = (mid: string, patch: Partial<Omit<MedicationRow, 'id'>>) => {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            medications: prev.medications.map((m) => (m.id === mid ? { ...m, ...patch } : m)),
          }
        : prev
    )
  }

  const updateMedicationPhotos = async (mid: string, files: FileList | File[] | null) => {
    if (!files || files.length === 0) return
    setPhotoUploading((n) => n + 1)
    setStepError(null)
    try {
      // 写真は圧縮してストレージへ保存し、カルテにはURLだけを持たせる(枚数が増えても軽い)
      const uploaded = await Promise.all(Array.from(files).map((f) => uploadMedicationPhoto(f)))
      setForm((prev) =>
        prev
          ? {
              ...prev,
              medications: prev.medications.map((m) =>
                m.id === mid ? { ...m, photoPreviews: [...m.photoPreviews, ...uploaded] } : m
              ),
            }
          : prev
      )
    } catch {
      setStepError(t('edit.photoUploadError', '画像のアップロードに失敗しました。通信環境の良い場所でもう一度お試しください。'))
    } finally {
      setPhotoUploading((n) => Math.max(0, n - 1))
    }
  }

  const addPetRow = () => {
    setForm((prev) =>
      prev ? { ...prev, pets: [...prev.pets, createEmptyPetRow()] } : prev,
    )
  }

  const removePetRow = (pid: string) => {
    setForm((prev) => {
      if (!prev) return prev
      return { ...prev, pets: prev.pets.filter((p) => p.id !== pid) }
    })
  }

  const updatePet = (pid: string, patch: Partial<Omit<PetRow, 'id'>>) => {
    setForm((prev) =>
      prev
        ? { ...prev, pets: prev.pets.map((p) => (p.id === pid ? { ...p, ...patch } : p)) }
        : prev,
    )
  }

  const addPetPhoto = async (pid: string, files: FileList | null) => {
    if (!files || files.length === 0) return
    const file = files[0]
    const toBase64 = () =>
      new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
        reader.onerror = () => reject(new Error('image read failed'))
        reader.readAsDataURL(file)
      })
    try {
      const encoded = await toBase64()
      if (!encoded) return
      setForm((prev) =>
        prev
          ? {
              ...prev,
              pets: prev.pets.map((p) =>
                p.id === pid
                  ? { ...p, medicationPhotoPreview: encoded, medicationPhotoUrl: null }
                  : p,
              ),
            }
          : prev,
      )
    } catch {
      setStepError('error')
    }
  }

  const removePetPhoto = (pid: string) => {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            pets: prev.pets.map((p) =>
              p.id === pid
                ? { ...p, medicationPhotoPreview: null, medicationPhotoUrl: null }
                : p,
            ),
          }
        : prev,
    )
  }

  const removeMedicationPhoto = (mid: string, index: number) => {
    setForm((prev) =>
      prev
        ? {
            ...prev,
            medications: prev.medications.map((m) =>
              m.id === mid
                ? { ...m, photoPreviews: m.photoPreviews.filter((_, i) => i !== index) }
                : m
            ),
          }
        : prev
    )
  }

  const goNext = () => {
    if (photoUploading > 0) {
      setStepError(t('register.photoUploadWait'))
      return
    }
    // 「海外に住んでいる」の欄だけは、宿泊先の名前と日付がそろっているかを確かめる
    const err = editStep === 1 && form ? validateAbroad(form, t, savedStayUntil) : null
    setErrorField(err?.field ?? null)
    setStepError(err?.message ?? null)
    if (err) {
      setErrorCount((n) => n + 1)
      return
    }
    setEditStep((s) => Math.min(s + 1, STEP_LABELS_EDIT.length - 1))
  }

  const goBack = () => {
    setErrorField(null)
    setStepError(null)
    setEditStep((s) => Math.max(s - 1, 0))
  }

  const handleSave = async () => {
    if (!form) return
    if (photoUploading > 0) {
      setStepError(t('register.photoUploadWait'))
      return
    }
    setStepError(null)
    setIsSaving(true)
    try {
      await updateRegistration(id, form, inputPassword)
      await syncPetRegistrations(id, form.registerPetsEnabled, form.pets, inputPassword)
      setIsSaved(true)
    } catch (e) {
      setStepError(e instanceof Error ? e.message : 'error')
    } finally {
      setIsSaving(false)
    }
  }

  const LanguageSwitcher = () => (
    <div className="fixed top-2 right-2 z-50">
      <button onClick={() => setLangOpen(!langOpen)} className="bg-white border-2 border-red-700 text-red-700 font-bold px-3 py-2 rounded-xl shadow-md text-sm">🌍 {t('language')}</button>
      {langOpen && (
        <div className="mt-2 bg-white border-2 border-stone-300 rounded-xl shadow-lg overflow-hidden">
          <button onClick={() => changeLanguage('ja')} className="block w-full text-left px-4 py-3 hover:bg-stone-100 border-b border-stone-200 text-black font-bold">日本語</button>
          <button onClick={() => changeLanguage('en')} className="block w-full text-left px-4 py-3 hover:bg-stone-100 border-b border-stone-200 text-black font-bold">English</button>
            <button onClick={() => changeLanguage('id')} className="block w-full text-left px-4 py-3 hover:bg-stone-100 border-b border-stone-200 text-black font-bold">Bahasa Indonesia</button>
          <button onClick={() => changeLanguage('zh')} className="block w-full text-left px-4 py-3 hover:bg-stone-100 border-b border-stone-200 text-black font-bold">中文</button>
          <button onClick={() => changeLanguage('ko')} className="block w-full text-left px-4 py-3 hover:bg-stone-100 border-b border-stone-200 text-black font-bold">한국어</button>
          <button onClick={() => changeLanguage('my')} className="block w-full text-left px-4 py-3 hover:bg-stone-100 border-b border-stone-200 text-black font-bold">မြန်မာ</button>
          <button onClick={() => changeLanguage('fr')} className="block w-full text-left px-4 py-3 hover:bg-stone-100 text-black font-bold">Français</button>
        </div>
      )}
    </div>
  )

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <LanguageSwitcher />
        <p>{t('edit.loading')}</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        <LanguageSwitcher />
        <p className="text-red-600">{error}</p>
      </div>
    )
  }

  if (isSaved) {
    const backUrl = "/card/" + id
    return (
      <div className="min-h-screen bg-stone-100 p-4">
        <LanguageSwitcher />
        <div className="max-w-lg mx-auto bg-white rounded-2xl shadow p-6 mt-8 text-center">
          <h1 className="text-2xl font-bold text-green-700 mb-4">{t('edit.savedTitle')}</h1>
          <p className="mb-6 text-stone-700">{t('edit.savedMessage', { name })}</p>
          <a href={backUrl} className="block w-full bg-red-700 hover:bg-red-800 text-white text-center py-3 rounded-xl font-semibold">{t('edit.buttonViewCard')}</a>
        </div>
      </div>
    )
  }

  if (isAuthenticated && form) {
    return (
      <div className="min-h-screen bg-stone-100 pb-16 pt-6">
        <LanguageSwitcher />
        <main className="mx-auto max-w-lg px-4">
          <header className="mb-6 text-center mt-12">
            <p className="text-sm font-medium text-red-700">{t('edit.title')}</p>
            <h1 className="mt-1 text-2xl font-bold text-stone-900">{t('home.title')}</h1>
            <p className="mt-2 text-sm text-stone-600">{t('edit.subtitle')}</p>
          </header>

          <div className="mb-6 flex justify-between items-center">
            {STEP_LABELS_EDIT.map((label, i) => (
              <div key={i} className="flex-1 text-center">
                <div className={"mx-auto w-8 h-8 rounded-full flex items-center justify-center text-sm font-bold " + (i === editStep ? "bg-red-700 text-white" : i < editStep ? "bg-stone-400 text-white" : "bg-stone-200 text-stone-500")}>
                  {i + 1}
                </div>
                <p className="text-xs mt-1 text-stone-600">{label}</p>
              </div>
            ))}
          </div>

          <div ref={stepBoxRef} className="rounded-2xl border border-stone-200 bg-white p-5 shadow-sm sm:p-8">
            {editStep === 0 && (
<StepBasic form={form} onChange={updateForm} error={stepError} t={t} />            )}
            {editStep === 1 && (
<RequiredContext.Provider value={{ show: false, field: errorField, message: stepError }}>
                <StepRegion form={form} onChange={updateForm} error={stepError} t={t} />
              </RequiredContext.Provider>            )}
            {editStep === 2 && (
<StepMedicalTags form={form} onChange={updateForm} error={stepError} t={t} />            )}
            {editStep === 3 && (
              <StepMedications
                form={form}
                onAddRow={addMedicationRow}
                onRemoveRow={removeMedicationRow}
                onUpdateMedication={updateMedication}
                onAddPhotos={updateMedicationPhotos}
                onRemovePhoto={removeMedicationPhoto}
                error={stepError}
                t={t}
              />
            )}
            {editStep === 4 && (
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
          </div>

          {stepError && !errorField && (
            <div className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 border border-red-200">{stepError}</div>
          )}

          <nav className="mt-6 flex gap-3">
            <button
              type="button"
              onClick={goBack}
              disabled={editStep === 0 || isSaving}
              className="flex-1 rounded-xl border border-stone-300 bg-white py-3 text-sm font-semibold text-stone-700 hover:bg-stone-50 disabled:opacity-40"
            >
              {t('edit.buttonBack')}
            </button>
            {editStep < STEP_LABELS_EDIT.length - 1 ? (
              <button
                style={{ color: '#ffffff' }}
                type="button"
                onClick={goNext}
                disabled={photoUploading > 0}
                className="flex-1 rounded-xl bg-red-700 py-3 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
              >
                {t('edit.buttonNext')}
              </button>
            ) : (
              <button
                style={{ color: '#ffffff' }}
                type="button"
                onClick={handleSave}
                disabled={isSaving || photoUploading > 0}
                className="flex-1 rounded-xl bg-red-700 py-3 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
              >
                {isSaving ? t('edit.saving') : t('edit.buttonSave')}
              </button>
            )}
          </nav>
        </main>
      </div>
    )
  }

  const cancelUrl = "/card/" + id

  return (
    <div className="min-h-screen bg-stone-100 p-4">
      <LanguageSwitcher />
      <div className="max-w-lg mx-auto">
        <header className="mb-8 text-center mt-12">
          <p className="text-sm font-medium text-red-700">{t('edit.title')}</p>
          <h1 className="mt-1 text-2xl font-bold text-stone-900">{t('home.title')}</h1>
        </header>

        <form onSubmit={handleVerify} className="bg-white rounded-2xl shadow p-6">
          <h2 className="text-lg font-bold text-stone-900 mb-4">{t('edit.passwordPrompt')}</h2>

          <p className="text-sm text-stone-600 mb-4">
            <span className="font-semibold">{name}</span>
          </p>

          {authError && (
            <div role="alert" className="mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-700 border border-red-200">{authError}</div>
          )}

          {!hasPassword && isOwnDevice && (
            <div className="mb-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-800 border border-amber-200">{t('edit.passwordFirstTime', 'このカルテはまだ編集用パスワードが未設定です。ここで入力した数字4桁が、そのまま編集用パスワードとして設定されます(必ずメモしてください)。')}</div>
          )}

          <label className="block mb-6">
            <span className="mb-1.5 block text-sm font-medium text-stone-700">{t('edit.passwordPlaceholder')}</span>
            <ImeAwareInput
              type="password"
              inputMode="numeric"
              maxLength={4}
              autoComplete="one-time-code"
              value={inputPassword}
              onValueChange={(v) => setInputPassword(v.replace(/[\uFF10-\uFF19]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/[^0-9]/g, ''))}
              className="w-full rounded-xl border border-stone-300 px-4 py-3 text-center text-2xl tracking-widest text-stone-900 focus:border-red-700 focus:outline-none"
              placeholder="----"
            />
          </label>

          <div className="flex gap-3">
            <a href={cancelUrl} className="flex-1 text-center rounded-xl border border-stone-300 bg-white py-3 text-sm font-semibold text-stone-700 hover:bg-stone-50">{t('edit.passwordCancel')}</a>
            <button
              style={{ color: '#ffffff' }}
              type="submit"
              disabled={isChecking}
              className="flex-1 rounded-xl bg-red-700 py-3 text-sm font-semibold text-white hover:bg-red-800 disabled:opacity-60"
            >
              {isChecking ? t('edit.loading') : t('edit.passwordSubmit')}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
