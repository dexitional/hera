import sharp from 'sharp'
import QRCode from 'qrcode'
import { FLYER_FORMATS, type FlyerFormat } from '#/lib/flyers'
import { STRIP_SHARE, type StripSpec } from './brief'

// Turns an engine's image into the finished flyer: exact size, and (when
// asked) the voting strip stamped on by us so the code, USSD string and link
// are always right, whatever the model drew.

const FONT = "Inter, 'Helvetica Neue', Arial, 'DejaVu Sans', sans-serif"

export const escapeXml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')

/** Largest size (<= max) at which `text` fits `width`, using an average glyph width. */
export function fitFontSize(text: string, width: number, max: number, weight: 'bold' | 'normal' = 'normal'): number {
  const em = weight === 'bold' ? 0.62 : 0.54
  return Math.max(12, Math.min(max, Math.floor(width / Math.max(1, text.length * em))))
}

/** The strip as SVG (band + text); the QR code is composited separately at `qr`. */
export function stripSvg(spec: StripSpec, w: number, h: number) {
  const band = Math.round(h * STRIP_SHARE)
  const top = h - band
  const pad = Math.round(w * 0.05)
  const qrSize = Math.round(band * 0.7)
  const qrBox = qrSize + Math.round(band * 0.08)
  const textX = pad + qrBox + Math.round(w * 0.04)
  const textW = w - textX - pad
  const titleSize = fitFontSize(spec.title, textW, Math.round(band * 0.26), 'bold')
  const lineSize = Math.min(...spec.lines.map((l) => fitFontSize(l, textW, Math.round(band * 0.15))))
  const block = titleSize + spec.lines.length * lineSize * 1.35 + titleSize * 0.35
  let y = top + (band - block) / 2 + titleSize
  const rows = [`<text x="${textX}" y="${Math.round(y)}" font-family="${FONT}" font-size="${titleSize}" font-weight="800" fill="#ffffff" letter-spacing="1">${escapeXml(spec.title)}</text>`]
  y += titleSize * 0.35
  for (const line of spec.lines) {
    y += lineSize * 1.35
    rows.push(`<text x="${textX}" y="${Math.round(y)}" font-family="${FONT}" font-size="${lineSize}" font-weight="600" fill="#e4e4e7">${escapeXml(line)}</text>`)
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">
  <defs><linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0" stop-color="#000" stop-opacity="0"/><stop offset="0.35" stop-color="#05070d" stop-opacity="0.82"/><stop offset="1" stop-color="#05070d" stop-opacity="0.94"/>
  </linearGradient></defs>
  <rect x="0" y="${top - Math.round(band * 0.35)}" width="${w}" height="${band + Math.round(band * 0.35)}" fill="url(#fade)"/>
  <rect x="${pad}" y="${Math.round(top + (band - qrBox) / 2)}" width="${qrBox}" height="${qrBox}" rx="${Math.round(qrBox * 0.08)}" fill="#ffffff"/>
  ${rows.join('\n  ')}
</svg>`
  return { svg, qr: { size: qrSize, left: pad + Math.round((qrBox - qrSize) / 2), top: Math.round(top + (band - qrSize) / 2) } }
}

/** Resizes to the exact format. Close ratios are cropped; others sit on a blurred fill so no text is cut. */
async function fitToFormat(input: Buffer, w: number, h: number): Promise<Buffer> {
  const meta = await sharp(input).metadata()
  const ratio = (meta.width ?? w) / (meta.height ?? h)
  // Up to 7% off (e.g. Higgsfield's 3:4 for a 4:5 post) is cropped; prompts ask for a 5% safe margin.
  if (Math.abs(ratio - w / h) / (w / h) < 0.07) {
    return sharp(input).resize(w, h, { fit: 'cover', position: 'centre' }).toBuffer()
  }
  const [bg, fg] = await Promise.all([
    sharp(input).resize(w, h, { fit: 'cover' }).blur(40).modulate({ brightness: 0.6 }).toBuffer(),
    sharp(input).resize(w, h, { fit: 'inside' }).toBuffer(),
  ])
  return sharp(bg).composite([{ input: fg, gravity: 'centre' }]).toBuffer()
}

export async function finishFlyer(input: Buffer, format: FlyerFormat, strip: StripSpec | null): Promise<Buffer> {
  const { w, h } = FLYER_FORMATS[format]
  const base = await fitToFormat(input, w, h)
  const layers: sharp.OverlayOptions[] = []
  if (strip) {
    const { svg, qr } = stripSvg(strip, w, h)
    const qrPng = await QRCode.toBuffer(strip.qrUrl, { width: qr.size, margin: 0, errorCorrectionLevel: 'M', color: { dark: '#05070d', light: '#ffffff' } })
    // The QR library rounds to whole modules, so centre what it actually drew.
    const actual = (await sharp(qrPng).metadata()).width ?? qr.size
    const shift = Math.round((qr.size - actual) / 2)
    layers.push({ input: Buffer.from(svg), top: 0, left: 0 }, { input: qrPng, top: qr.top + shift, left: qr.left + shift })
  }
  return sharp(base).composite(layers).jpeg({ quality: 90, mozjpeg: true }).toBuffer()
}
