import { useEffect, useRef, useState } from 'react'

/** カルテの写真1枚（お薬・ペットのお薬・ペットの書類）。押すと画面いっぱいに大きくなる（2本指でさらに拡大できる）。
 *  戻り方：「閉じる」・写真やまわりを押す・スマホの「戻る」・Escキー。
 *  読み込みに失敗したときは、壊れた画像アイコンではなく
 *  「読み込めませんでした」の案内(タップで元URLを開く)を出す。 */
export function MedPhoto({
  src,
  alt,
  errorText,
  openText,
  closeText,
  thumbClass = 'w-full rounded-xl border-2 border-purple-200',
}: {
  src: string
  alt: string
  errorText: string
  openText: string
  closeText: string
  /** 押す前の小さい写真の見た目 */
  thumbClass?: string
}) {
  const [failed, setFailed] = useState(false)
  const [open, setOpen] = useState(false)
  const thumbRef = useRef<HTMLButtonElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!open) return
    const thumb = thumbRef.current
    // スマホの「戻る」でカルテから出てしまわず、写真だけが閉じるようにする
    window.history.pushState({ sittePhoto: true }, '')
    const onPop = () => setOpen(false)
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') window.history.back()
      // 開いているあいだは、後ろの画面へ移らない
      if (e.key === 'Tab') e.preventDefault()
    }
    window.addEventListener('popstate', onPop)
    window.addEventListener('keydown', onKey)
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = before
      thumb?.focus({ preventScroll: true })
    }
  }, [open])

  if (failed) {
    return (
      <a
        href={src}
        target="_blank"
        rel="noopener noreferrer"
        className="flex min-h-24 items-center justify-center rounded-xl border-2 border-dashed border-purple-200 bg-purple-50 p-2 text-center text-xs text-stone-600 no-underline"
      >
        {errorText}
      </a>
    )
  }
  const close = () => window.history.back()
  return (
    <>
      <button
        ref={thumbRef}
        type="button"
        data-med-photo
        onClick={() => setOpen(true)}
        aria-label={[alt, openText].filter(Boolean).join(' ')}
        className="block w-full cursor-zoom-in"
      >
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className={thumbClass}
        />
      </button>
      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={alt || openText}
          data-med-photo-large
          onClick={close}
          className="fixed inset-0 z-[60] flex flex-col bg-black"
        >
          <div className="flex shrink-0 justify-end p-3">
            <button
              ref={closeRef}
              type="button"
              className="rounded-xl bg-white px-5 py-3 text-base font-bold text-black"
            >
              <span aria-hidden="true">✕ </span>
              {closeText}
            </button>
          </div>
          <div className="flex min-h-0 flex-1 items-center justify-center p-2">
            <img src={src} alt={alt} className="h-full w-full object-contain" />
          </div>
        </div>
      )}
    </>
  )
}
