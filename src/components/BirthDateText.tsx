import { toWareki } from '../lib/wareki'

/**
 * 生年月日を「昭和25年4月1日（1950年4月1日）」の形で出す（全言語共通・和暦は日本語のまま）
 * 救急隊員の方が和暦で病院へ伝えるため、和暦を先に大きく出す。直せない日付は、保存されている文字のまま
 */
export function BirthDateText({ value }: { value: string }) {
  const w = toWareki(value)
  if (!w) return <span className="font-bold">{value}</span>
  return (
    <span lang="ja" data-wareki>
      <span className="inline-block text-2xl font-bold leading-snug">{w.wareki}</span>
      <span className="inline-block text-sm text-stone-700">（{w.seireki}）</span>
    </span>
  )
}
