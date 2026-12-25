import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { formatDisplayAddress } from '../lib/formatAddress'
import { fetchCard } from '../lib/cardApi'
import { getMyCards } from '../lib/storage'
import { QRCodeSVG, QRCodeCanvas } from 'qrcode.react'
import { downloadOmamoriCard, downloadQrOnly, downloadWatchQr } from '../lib/omamoriCard'
import { downloadTagPdf } from '../lib/tagPdf'
import { BirthDateText } from './BirthDateText'
import { MedPhoto } from './MedPhoto'
import { PetViewSection, formatPetDate } from './PetViewSection'
import { countryNameJa } from '../data/countries'
import { isStayVisible } from '../lib/stay'
import type { PetRegistrationRow } from '../types/petRegistration'
import { downloadCardCsv } from '../lib/cardCsv'

export function ViewPage({ id }: { id: string }) {
  const { t, i18n } = useTranslation()
  const [isOwnDevice] = useState(() => getMyCards().some((c) => c.id === id))
  const [data, setData] = useState<any>(null)
  const [pets, setPets] = useState<PetRegistrationRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [langOpen, setLangOpen] = useState(false)
  const [savingCard, setSavingCard] = useState(false)

  useEffect(() => {
    const fetchData = async () => {
      // テーブルを直接読まず、IDを1件渡して1件だけ返す関数を使う
      const bundle = await fetchCard(id)
      if (!bundle) {
        setError(t('view.notFound'))
        setLoading(false)
        return
      }
      setData(bundle.registration)
      setPets(bundle.pets)
      setLoading(false)
    }
    void fetchData()
  }, [id, t])

  const changeLanguage = (lng: string) => {
    i18n.changeLanguage(lng)
    setLangOpen(false)
  }

  // 観光庁「具合が悪くなったときに役立つガイド」— 表示言語に合った言語版ページを開く。
  // JNTOサイトに無い言語（my/id/frなど）は英語版（あんしんパスと同じ対応表）
  const JNTO_GUIDE: Record<string, string> = { en: 'eng', ja: 'jpn', zh: 'chs', ko: 'kor' }
  const uiLang = (i18n.language || 'ja').split('-')[0]
  const guideUrl = `https://www.jnto.go.jp/emergency/${JNTO_GUIDE[uiLang] ?? 'eng'}/mi_guide.html`

  const [savingQr, setSavingQr] = useState(false)
  const [savingWatch, setSavingWatch] = useState(false)
  const [savingTag, setSavingTag] = useState(false)
  const handleSaveTag = async () => {
    const src = document.getElementById('omamori-qr-src') as HTMLCanvasElement | null
    if (!src) return
    setSavingTag(true)
    try {
      await downloadTagPdf(src)
    } finally {
      setSavingTag(false)
    }
  }
  const handleSaveWatchQr = async () => {
    const src = document.getElementById('omamori-qr-src') as HTMLCanvasElement | null
    if (!src) return
    setSavingWatch(true)
    try {
      await downloadWatchQr(src)
    } finally {
      setSavingWatch(false)
    }
  }
  const handleSaveQrOnly = async () => {
    const src = document.getElementById('omamori-qr-src') as HTMLCanvasElement | null
    if (!src) return
    setSavingQr(true)
    try {
      await downloadQrOnly(src)
    } finally {
      setSavingQr(false)
    }
  }
  const handleSaveOmamori = async () => {
    const src = document.getElementById('omamori-qr-src') as HTMLCanvasElement | null
    if (!src) return
    setSavingCard(true)
    try {
      await downloadOmamoriCard(src)
    } finally {
      setSavingCard(false)
    }
  }

  if (loading) return <div className="min-h-screen flex items-center justify-center"><p className="text-lg font-bold">{t('view.loading')}</p></div>
  if (error || !data) return <div className="min-h-screen flex items-center justify-center"><p className="text-red-700 text-lg font-bold">{t('view.notFound')}</p></div>

  const rawMeds = Array.isArray(data.medications)
    ? data.medications
    : typeof data.medications === 'string'
    ? JSON.parse(data.medications)
    : []
  const medications = rawMeds.map((m: any) =>
    typeof m === 'string' ? JSON.parse(m) : m
  )
  const addressLine = formatDisplayAddress(data.city, data.address_detail)

  return (
    <div className="min-h-screen bg-stone-100 p-4">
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

      <div className="max-w-2xl mx-auto">

        <div className="bg-red-700 text-white text-center py-5 rounded-t-3xl shadow-md">
          <div className="flex items-center justify-center gap-3">
            <img src="/icon-192x192.png" alt="命のカルテ" className="w-12 h-12 rounded-full bg-white p-1" />
            <div className="text-left">
              <h1 className="text-2xl font-bold">{t('view.headerTitle')}</h1>
              <p className="text-sm">{t('view.headerSubtitle')}</p>
            </div>
          </div>
        </div>

        <div className="bg-blue-50 border-l-4 border-blue-500 shadow-sm p-5 mb-3 rounded-r-2xl">
          <h2 className="text-lg font-bold text-blue-800 border-b-2 border-blue-200 pb-2 mb-3">👤 {t('view.basicInfo')}</h2>
          <p className="text-3xl font-bold text-black">{data.name}</p>
          {data.furigana && <p className="text-base text-stone-700 mt-1">{data.furigana}</p>}
          {data.birth_date && (
            <p className="text-base text-black mt-2">{t('view.birthDate')}: <BirthDateText value={data.birth_date} showAge /></p>
          )}
        </div>

        <div className="bg-pink-50 border-l-4 border-pink-500 shadow-sm p-5 mb-3 rounded-r-2xl">
          <h2 className="text-lg font-bold text-pink-700 border-b-2 border-pink-200 pb-2 mb-3">🆘 {t('view.emergencyContact')}</h2>
          {data.emergency_contact_relationship && (
            <p className="text-base text-black">
              {t('view.labelEmergencyRelationship')}:{' '}
              <span className="font-bold">{data.emergency_contact_relationship}</span>
            </p>
          )}
          {data.emergency_contact_name && <p className="text-xl font-bold text-black mt-1">{data.emergency_contact_name}</p>}
          {data.emergency_contact_furigana && <p className="text-base text-stone-700">{data.emergency_contact_furigana}</p>}
          <a href={"tel:" + data.emergency_contact_phone} className="mt-3 inline-block text-2xl font-bold text-blue-700 underline">📞 {data.emergency_contact_phone}</a>
        </div>

        {(data.allergies?.length > 0 || data.allergy_other) && (
          <div className="bg-orange-50 border-l-4 border-orange-500 shadow-sm p-5 mb-3 rounded-r-2xl">
            <h2 className="text-lg font-bold text-orange-700 border-b-2 border-orange-200 pb-2 mb-3">⚠️ {t('view.allergies')}</h2>
            <div className="flex flex-wrap gap-2 mb-2">
              {data.allergies?.map((a: string) => (
<span key={a} className="bg-orange-200 text-orange-900 px-3 py-1 rounded-full text-base font-bold">{t(`allergyTags.${a}`)}</span>              ))}
            </div>
            {data.allergy_other && <p className="text-base text-black mt-2">{t('view.other')}: {data.allergy_other}</p>}
          </div>
        )}

        {(data.diseases?.length > 0 || data.disease_other) && (
          <div className="bg-green-50 border-l-4 border-green-500 shadow-sm p-5 mb-3 rounded-r-2xl">
            <h2 className="text-lg font-bold text-green-700 border-b-2 border-green-200 pb-2 mb-3">🏥 {t('view.diseases')}</h2>
            <div className="flex flex-wrap gap-2 mb-2">
              {data.diseases?.map((d: string) => (
<span key={d} className="bg-green-200 text-green-900 px-3 py-1 rounded-full text-base font-bold">{t(`chronicTags.${d}`)}</span>              ))}
            </div>
            {data.disease_other && <p className="text-base text-black mt-2">{t('view.other')}: {data.disease_other}</p>}
          </div>
        )}

        {/* 「わたしとペット」で登録してお薬が無いときは、空の欄を出さない */}
        {!(data.card_mode === 'pet' && medications.length === 0) && (
        <div className="bg-purple-50 border-l-4 border-purple-500 shadow-sm p-5 mb-3 rounded-r-2xl">
          <h2 className="text-lg font-bold text-purple-700 border-b-2 border-purple-200 pb-2 mb-3">💊 {t('view.medications')}</h2>
          {medications.length === 0 ? (
            <p className="text-stone-500 text-base">{t('view.noRegistration')}</p>
          ) : (
            medications.map((m: any, i: number) => (
              <div key={i} className="mb-4 border-b border-purple-100 pb-3 last:border-0">
                <p className="font-bold text-lg text-black">{m.name}</p>
{m.photo_urls && m.photo_urls.length > 0 ? (
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {m.photo_urls.map((src: string, idx: number) => (
                      <MedPhoto key={idx} src={src} alt={m.name} errorText={t('view.photoLoadError')} openText={t('view.photoOpen')} closeText={t('view.photoClose')} />
                    ))}
                  </div>
                ) : (
                  <p className="text-stone-500 text-sm">{t('view.noPhoto')}</p>
                )}
              </div>
            ))
          )}
        </div>
        )}

        {data.hospital_name && (
          <div className="bg-sky-50 border-l-4 border-sky-500 shadow-sm p-5 mb-3 rounded-r-2xl">
            <h2 className="text-lg font-bold text-sky-700 border-b-2 border-sky-200 pb-2 mb-3">🏥 {t('view.hospital', 'かかりつけ病院')}</h2>
            <p className="text-base text-black whitespace-pre-wrap">{data.hospital_name}</p>
          </div>
        )}

        {data.daily_notes && (
          <div className="bg-yellow-50 border-l-4 border-yellow-500 shadow-sm p-5 mb-3 rounded-r-2xl">
            <h2 className="text-lg font-bold text-yellow-700 border-b-2 border-yellow-200 pb-2 mb-3">📝 {t('view.dailyNotes')}</h2>
            <p className="text-base text-black whitespace-pre-wrap">{data.daily_notes}</p>
          </div>
        )}

        {/* 海外に住んでいる人。国の名前は、救急隊員の方が読めるように全言語で日本語のまま出す */}
        {data.residence_type === 'abroad' && (
          <div data-abroad className="bg-stone-50 border-l-4 border-stone-500 shadow-sm p-5 mb-3 rounded-r-2xl">
            <h2 className="text-lg font-bold text-stone-700 border-b-2 border-stone-200 pb-2 mb-3">🏠 {t('view.residenceTitle')}</h2>
            <p className="text-base text-black">
              {t('register.labelResidenceCountry')}: <span lang="ja" className="font-bold">{countryNameJa(data.residence_country)}</span>
            </p>
            {data.nationality && (
              <p className="text-base text-black mt-1">
                {t('register.labelNationality')}: <span lang="ja" className="font-bold">{countryNameJa(data.nationality)}</span>
              </p>
            )}
            {isStayVisible(data.stay_name, data.stay_until) && (
              <div data-stay className="mt-3 border-t border-stone-200 pt-3">
                <p className="text-base text-black">
                  {t('register.labelStayName')}: <span className="font-bold">{data.stay_name}</span>
                </p>
                <p className="text-base text-black mt-1">
                  {t('register.labelStayUntil')}: <span className="font-bold">{formatPetDate(data.stay_until, uiLang)}</span>
                </p>
              </div>
            )}
          </div>
        )}

        {(data.facility_name || data.facility_type || data.prefecture) && (
          <div className="bg-stone-50 border-l-4 border-stone-500 shadow-sm p-5 mb-3 rounded-r-2xl">
<h2 className="text-lg font-bold text-stone-700 border-b-2 border-stone-200 pb-2 mb-3">🏠 {t('view.facility')}</h2>            {data.facility_name && <p className="text-base font-bold text-black">{data.facility_name}</p>}
{data.facility_type && <p className="text-base text-stone-700">{t(`facilityTypes.${data.facility_type}`)}</p>}            {data.postal_code && <p className="text-sm text-stone-600 mt-1">〒{data.postal_code}</p>}
{(data.prefecture || addressLine) && (
              <p className="text-sm text-stone-600">
                {data.prefecture && t(`prefectures.${data.prefecture}`)}
                {addressLine ? ` ${addressLine}` : ''}
              </p>
            )}          </div>
        )}

        <PetViewSection
          pets={pets}
          t={t}
          lang={i18n.language}
          owner={{
            name: data.name,
            emergencyName: data.emergency_contact_name,
            emergencyPhone: data.emergency_contact_phone,
          }}
          showQr
        />

<div className="bg-white border-2 border-red-700 shadow-md p-5 mb-3 rounded-2xl">
          <h2 className="text-lg font-bold text-red-700 text-center pb-2 mb-3">📱 {t('view.qrCardTitle')}</h2>
          {/* sitteの目印：ロゴマーク → 二次元コード → 言葉。どこでも同じ形にするため、言葉は全言語で日本語のまま出す */}
          <div data-sitte-mark className="mx-auto mb-3 w-full max-w-[272px] rounded-2xl border-2 border-[#374A66] bg-white px-3 pb-4 pt-3 text-center">
            <img src="/sitte-mark.png" alt="sitte" width={84} height={84} className="mx-auto h-[84px] w-[84px]" />
            <div className="mx-auto mt-1 w-fit rounded-xl bg-[#FDF7EC] p-1">
              <QRCodeSVG
                value={`${window.location.origin}/card/${id}`}
                size={208}
                level="M"
                includeMargin
                fgColor="#374A66"
                bgColor="#FDF7EC"
              />
            </div>
            <p lang="ja" className="mt-2 text-base font-bold leading-snug text-[#374A66]">
              緊急時には<br />二次元コードを読み込んで<br />健康情報をみてください
            </p>
          </div>
          {/* ご本人が救急隊員の方に言う一言。登録した端末で開いたときだけ出す（読み取った側の画面には出さない） */}
          {isOwnDevice && (
            <div data-say-phrase className="mx-auto mb-3 max-w-[340px] bg-[#FDF7EC] px-3 py-3 text-center text-[#374A66]">
              <p lang="ja" className="text-xl font-bold leading-snug">
                <span className="inline-block">「私の命のカルテを</span>
                <span className="inline-block">見てください」</span>
              </p>
              {t('view.sayPhrase') && <p className="mt-1 text-base leading-snug">{t('view.sayPhrase')}</p>}
            </div>
          )}
          {/* 読み取り方。救急隊員の方が読む文なので、全言語で日本語のまま出す */}
          <p lang="ja" data-read-how className="mb-2 text-sm font-bold text-black text-center">
            <span className="inline-block">スマホやタブレットのカメラで読み取ると、</span>
            <span className="inline-block">健康情報が表示されます</span>
          </p>
          <p className="text-sm text-stone-600 text-center">{t('view.qrCardInstruction')}</p>
          <button onClick={handleSaveOmamori} disabled={savingCard} style={{ color: '#ffffff' }} className="mt-3 block w-full bg-[#1B3A5C] hover:opacity-90 disabled:opacity-60 text-white text-center py-4 rounded-2xl text-base font-bold shadow">🐶 {t('view.omamoriSave', 'お守りカードを保存')}</button>
          <button data-tag-pdf onClick={handleSaveTag} disabled={savingTag} style={{ color: '#ffffff' }} className="mt-2 block w-full bg-[#374A66] hover:opacity-90 disabled:opacity-60 text-white text-center py-3 px-2 rounded-2xl text-sm font-bold shadow">🏷️ {t('view.tagSave')}</button>
          <button onClick={handleSaveQrOnly} disabled={savingQr} style={{ color: '#ffffff' }} className="mt-2 block w-full bg-[#0F766E] hover:opacity-90 disabled:opacity-60 text-white text-center py-3 rounded-2xl text-sm font-bold shadow">{t('view.qrOnlySave', '二次元コードだけを保存')}</button>
          <button onClick={handleSaveWatchQr} disabled={savingWatch} style={{ color: '#ffffff' }} className="mt-2 block w-full bg-[#D97706] hover:opacity-90 disabled:opacity-60 text-white text-center py-2.5 rounded-2xl text-sm font-bold shadow">⌚ {t('view.watchQrSave', 'Apple Watch用に保存')}</button>
        </div>

        <div aria-hidden="true" style={{ position: 'fixed', left: '-9999px', top: 0 }}>
          <QRCodeCanvas id="omamori-qr-src" value={`${window.location.origin}/card/${id}`} size={296} level="M" marginSize={0} fgColor="#000000" bgColor="#FFFFFF" />
        </div>

        {/* 緊急のとき — AMDA・観光庁「具合が悪くなったときに役立つガイド」（119・110はホーム画面にあるためここには置かない）
            観光庁（外客受入担当・矢野様）確認済みの表記（2026年10月）。
            表示言語に合わせて観光庁ガイドの言語版ページを開く（JNTOに無い言語は英語版）。 */}
        <div className="mt-6 mb-3">
          <h2 className="text-lg font-bold text-red-700 mb-3">🚨 {t('view.emTitle', '緊急のとき')}</h2>
          <a href="tel:0120-339-266" className="flex items-center gap-3 w-full bg-[#1F618D] text-white rounded-2xl px-4 py-3.5 mb-2 shadow font-bold no-underline">
            <span className="text-2xl w-16 text-center shrink-0">☎</span>
            <span className="flex-1 text-left">
              <span className="block text-base leading-snug">{t('view.emAmda', '医療の相談 — AMDA（通話無料）')}</span>
              <span className="block text-xs font-normal opacity-90 leading-snug">{t('view.emAmdas', '多言語の医療相談 0120-339-266・平日10:00〜16:00')}</span>
            </span>
          </a>
          <a
            id="find-hospital"
            href={guideUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 w-full bg-[#EAF4EF] text-[#1E5C41] border-2 border-[#2E7D5B] rounded-2xl px-4 py-3.5 mb-2 shadow font-bold no-underline"
          >
            <span className="text-2xl w-16 text-center shrink-0">🏥</span>
            <span className="flex-1 text-left">
              <span className="block text-base leading-snug">{t('view.emFind', '病院をさがす')}</span>
              <span className="block text-xs font-normal opacity-80 leading-snug">{t('view.emFinds', '具合が悪くなったときに役立つガイド（JNTOサイト）')}</span>
            </span>
          </a>
        </div>

        {/* 文字のデータ（CSV）: 行政などに渡すとき、写真を見て打ち直さなくて済むように */}
        <div className="mt-6 rounded-2xl border border-stone-300 bg-white p-4">
          <button
            type="button"
            onClick={() => downloadCardCsv(data, pets)}
            data-csv
            className="block w-full rounded-xl border-2 border-stone-700 bg-white py-3 text-center text-base font-bold text-stone-900"
          >
            📄 {t('view.csvSave')}
          </button>
          <p className="mt-2 text-xs font-medium leading-relaxed text-stone-700">{t('view.csvNote')}</p>
        </div>

        <div className="mt-6 mb-4">          <a href={"/edit/" + id} className="block w-full bg-stone-700 hover:bg-stone-800 text-white text-center py-5 rounded-2xl text-lg font-bold shadow">{t('view.buttonEdit')}</a>
        </div>

        <div className="mt-4 mb-4">
          <a href="/" className="block w-full bg-white border-2 border-stone-300 hover:bg-stone-50 text-black text-center py-4 rounded-2xl text-base font-bold">{t('view.buttonHome')}</a>
        </div>

      </div>
    </div>
  )
}
