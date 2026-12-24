import { ageOn, toWareki } from '../lib/wareki'

/**
 * 生年月日を「昭和25年4月1日（1950年4月1日）」の形で出す（全言語共通・和暦は日本語のまま）
 * 救急隊員の方が和暦で病院へ伝えるため、和暦を先に大きく出す。直せない日付は、保存されている文字のまま
 * showAge のとき（カルテ画面）は、読んだ日の満年齢を続けて出す
 */
export function BirthDateText({ value, showAge = false }: { value: string; showAge?: boolean }) {
  const w = toWareki(value)
  const age = showAge && w ? ageOn(value) : null
  if (!w) return <span className="font-bold">{value}</span>
  return (
    <span lang="ja" data-wareki>
      <span className="inline-block text-2xl font-bold leading-snug">{w.wareki}</span>
      <span className="inline-block text-sm text-stone-700">（{w.seireki}）</span>
      {age !== null && <span data-age className="inline-block text-2xl font-bold leading-snug">{age}歳</span>}
    </span>
  )
}
