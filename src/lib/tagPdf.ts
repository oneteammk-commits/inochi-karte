import { BG, JP_FONT, NAVY, loadImage, readMatrix, roundRect } from './omamoriCard'

/**
 * シール・下げ札を実物大で印刷できるPDF（A4・1ページ）を作って保存する
 * - 二次元コードは線画（四角の集まり）で入れるので、印刷しても輪郭がぼけない
 * - ロゴと言葉は端末の字で描いた画像として入れる（PDFに日本語の字を持たせないため）
 */

const MM = 72 / 25.4
const A4 = { w: 210, h: 297 }
const DOT = 24 // 1mmあたりの点の数（約600dpi）

type Tag = {
  x: number
  y: number
  w: number
  h: number
  code: number
  mark: number
  markY: number
  font: number
  hole?: boolean
  caption: string
}

const TAGS: Tag[] = [
  { x: 20, y: 52, w: 40, h: 58, code: 25, mark: 12, markY: 1.5, font: 2.75, caption: 'シール ふつう 40×58mm' },
  { x: 72, y: 52, w: 33, h: 48, code: 20, mark: 10, markY: 1.2, font: 2.3, caption: 'シール 小さめ 33×48mm' },
  { x: 125, y: 52, w: 45, h: 75, code: 28, mark: 14, markY: 9.5, font: 3.1, hole: true, caption: '下げ札 45×75mm' },
]

const WORDS = ['緊急時には', '二次元コードを読み込んで', '健康情報をみてください']

function newCanvas(wmm: number, hmm: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(wmm * DOT)
  canvas.height = Math.round(hmm * DOT)
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('canvas context unavailable')
  ctx.scale(canvas.width / wmm, canvas.height / hmm)
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, wmm, hmm)
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  return { canvas, ctx }
}

function jpegBytes(canvas: HTMLCanvasElement): Uint8Array {
  const bin = atob(canvas.toDataURL('image/jpeg', 0.95).split(',')[1])
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

const rgb = (hex: string) => [1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(4)).join(' ')
const num = (n: number) => n.toFixed(3)

export async function buildTagPdf(qrCanvas: HTMLCanvasElement): Promise<Blob> {
  const m = readMatrix(qrCanvas)
  const n = m.length
  const mark = await loadImage('/sitte-mark.png')
  const images: { bytes: Uint8Array; w: number; h: number }[] = []
  let draw = ''

  const place = (canvas: HTMLCanvasElement, x: number, y: number, w: number, h: number) => {
    images.push({ bytes: jpegBytes(canvas), w: canvas.width, h: canvas.height })
    draw += `q ${num(w * MM)} 0 0 ${num(h * MM)} ${num(x * MM)} ${num((A4.h - y - h) * MM)} cm /I${images.length} Do Q\n`
  }

  // 上の案内
  const head = newCanvas(170, 24)
  head.ctx.textAlign = 'left'
  head.ctx.fillStyle = NAVY
  head.ctx.font = `bold 6px ${JP_FONT}`
  head.ctx.fillText('命のカルテ sitte　シール・下げ札', 0, 5)
  head.ctx.font = `4px ${JP_FONT}`
  head.ctx.fillText('「実際のサイズ（100%）」で印刷し、点線で切りとってお使いください。', 0, 14)
  place(head.canvas, 20, 20, 170, 24)

  for (const tag of TAGS) {
    const { canvas, ctx } = newCanvas(tag.w, tag.h)
    const quiet = (tag.code / n) * 4 // 読み取りに必要な余白（4マス）
    const panel = tag.code + quiet * 2
    const panelX = (tag.w - panel) / 2
    const panelY = tag.markY + tag.mark + 0.4
    ctx.drawImage(mark, (tag.w - tag.mark) / 2, tag.markY, tag.mark, tag.mark)
    ctx.fillStyle = BG
    roundRect(ctx, panelX, panelY, panel, panel, 1.5)
    ctx.fill()
    ctx.fillStyle = NAVY
    ctx.font = `bold ${tag.font}px ${JP_FONT}`
    WORDS.forEach((line, i) => ctx.fillText(line, tag.w / 2, panelY + panel + tag.font * (0.95 + i * 1.32)))
    place(canvas, tag.x, tag.y, tag.w, tag.h)

    // 二次元コード（横に続くマスは1本の四角にまとめて、すき間を出さない）
    const mod = tag.code / n
    const cx = tag.x + (tag.w - tag.code) / 2
    const cy = tag.y + panelY + quiet
    draw += `${rgb(NAVY)} rg\n`
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        if (!m[i][j]) continue
        let k = j
        while (k + 1 < n && m[i][k + 1]) k++
        draw += `${num((cx + j * mod) * MM)} ${num((A4.h - cy - (i + 1) * mod) * MM)} ${num((k - j + 1) * mod * MM)} ${num(mod * MM + 0.02)} re\n`
        j = k
      }
    }
    draw += 'f\n'

    // 切り取り線
    draw += `q 0.55 0.6 0.66 RG 0.6 w [3 2.4] 0 d ${num(tag.x * MM)} ${num((A4.h - tag.y - tag.h) * MM)} ${num(tag.w * MM)} ${num(tag.h * MM)} re S Q\n`
    if (tag.hole) {
      // ひもを通す穴（直径4mm）
      const r = 2 * MM
      const c = r * 0.5523
      const hx = (tag.x + tag.w / 2) * MM
      const hy = (A4.h - tag.y - 5.5) * MM
      const p = (a: number, b: number) => `${num(hx + a)} ${num(hy + b)}`
      draw += `q 0.55 0.6 0.66 RG 0.6 w ${p(r, 0)} m ${p(r, c)} ${p(c, r)} ${p(0, r)} c ${p(-c, r)} ${p(-r, c)} ${p(-r, 0)} c ${p(-r, -c)} ${p(-c, -r)} ${p(0, -r)} c ${p(c, -r)} ${p(r, -c)} ${p(r, 0)} c S Q\n`
    }

    const cap = newCanvas(50, 6)
    cap.ctx.fillStyle = NAVY
    cap.ctx.font = `3.2px ${JP_FONT}`
    cap.ctx.fillText(tag.caption, 25, 3)
    place(cap.canvas, tag.x + tag.w / 2 - 25, tag.y + tag.h + 2, 50, 6)
  }

  // PDFに組み立てる
  const enc = new TextEncoder()
  const parts: Uint8Array[] = []
  const offsets: number[] = []
  let size = 0
  const push = (d: string | Uint8Array) => {
    const b = typeof d === 'string' ? enc.encode(d) : d
    parts.push(b)
    size += b.length
  }
  const obj = (id: number, dict: string, stream?: Uint8Array) => {
    offsets[id] = size
    push(`${id} 0 obj\n${dict}\n`)
    if (stream) {
      push('stream\n')
      push(stream)
      push('\nendstream\n')
    }
    push('endobj\n')
  }
  push('%PDF-1.4\n')
  obj(1, '<< /Type /Catalog /Pages 2 0 R /ViewerPreferences << /PrintScaling /None >> >>')
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>')
  const xobj = images.map((_, i) => `/I${i + 1} ${i + 5} 0 R`).join(' ')
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(A4.w * MM)} ${num(A4.h * MM)}] /Contents 4 0 R /Resources << /XObject << ${xobj} >> >> >>`)
  const content = enc.encode(draw)
  obj(4, `<< /Length ${content.length} >>`, content)
  images.forEach((im, i) =>
    obj(
      i + 5,
      `<< /Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>`,
      im.bytes,
    ),
  )
  const count = images.length + 5
  const xref = size
  push(`xref\n0 ${count}\n0000000000 65535 f \n`)
  for (let i = 1; i < count; i++) push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`)
  push(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`)
  return new Blob(parts as BlobPart[], { type: 'application/pdf' })
}

export async function downloadTagPdf(qrCanvas: HTMLCanvasElement): Promise<void> {
  const blob = await buildTagPdf(qrCanvas)
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = 'seal-sagefuda-sitte.pdf'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10000)
}
