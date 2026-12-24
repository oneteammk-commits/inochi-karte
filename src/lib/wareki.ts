/**
 * 西暦の日付を和暦に直す（画面に出すためだけに使う。保存するデータは西暦のまま）
 * - 日付は「年・月・日」の数字だけで比べる。Date は使わないので、海外の時刻設定でも1日ずれない
 * - 1872年までは暦そのものが違うため直さない（1873年1月1日＝明治6年1月1日 から）
 */
const ERAS: { label: string; from: number; base: number }[] = [
  { label: '令和', from: 20190501, base: 2018 },
  { label: '平成', from: 19890108, base: 1988 },
  { label: '昭和', from: 19261225, base: 1925 },
  { label: '大正', from: 19120730, base: 1911 },
  { label: '明治', from: 18730101, base: 1867 },
]

const lastDay = (y: number, m: number) => {
  if (m === 2) return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 29 : 28
  return [4, 6, 9, 11].includes(m) ? 30 : 31
}

/** 保存されている形（「1950年4月1日」と、古い「1950-04-01」）を読む。それ以外は null */
function parse(value: string): { y: number; m: number; d: number } | null {
  const hit = (value || '')
    .normalize('NFKC')
    .trim()
    .match(/^(\d{4})(?:年(\d{1,2})月(\d{1,2})日|-(\d{1,2})-(\d{1,2}))$/)
  if (!hit) return null
  const y = Number(hit[1])
  const m = Number(hit[2] ?? hit[4])
  const d = Number(hit[3] ?? hit[5])
  if (m < 1 || m > 12 || d < 1 || d > lastDay(y, m)) return null
  return { y, m, d }
}

/** 和暦と西暦の文字。和暦に直せないときは null（間違った和暦は出さない） */
export function toWareki(value: string): { wareki: string; seireki: string } | null {
  const p = parse(value)
  if (!p || p.y > 2100) return null
  const n = p.y * 10000 + p.m * 100 + p.d
  const era = ERAS.find((e) => n >= e.from)
  if (!era) return null
  const year = p.y - era.base
  return {
    wareki: `${era.label}${year === 1 ? '元' : year}年${p.m}月${p.d}日`,
    seireki: `${p.y}年${p.m}月${p.d}日`,
  }
}

/** 今日の日付（日本の日付）。カルテを読んだスマホの時刻設定が海外でも、日本の日付で数える */
export function todayInJapan(now: Date): { y: number; m: number; d: number } {
  const j = new Date(now.getTime() + 9 * 60 * 60 * 1000)
  return { y: j.getUTCFullYear(), m: j.getUTCMonth() + 1, d: j.getUTCDate() }
}

/** カルテを読んだ日の満年齢（誕生日の当日に1つ増える）。日付が読めないとき・未来の日付は null（間違った年齢は出さない） */
export function ageOn(value: string, now: Date = new Date()): number | null {
  const b = parse(value)
  if (!b) return null
  const t = todayInJapan(now)
  const age = t.y - b.y - (t.m * 100 + t.d < b.m * 100 + b.d ? 1 : 0)
  return age >= 0 ? age : null
}
