import sharp from 'sharp'
import { describe, expect, it } from 'vitest'
import { escapeXml, finishFlyer, fitFontSize, stripSvg } from './compose'

const solid = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 3, background: '#40206a' } }).png().toBuffer()
const strip = { qrUrl: 'https://heravote.com/nominee/G0716', title: 'NOMINEE CODE  G0716', lines: ['Dial *928*330*1*0716#', 'or *928*330# · heravote.com/nominee/G0716'] }

describe('finishing flyers', () => {
  it('outputs the exact format size whatever the engine drew', async () => {
    for (const [w, h, format, ew, eh] of [[1024, 1536, 'post', 1440, 1800], [1152, 2048, 'story', 1440, 2560], [1024, 1024, 'square', 1440, 1440], [1536, 2048, 'post', 1440, 1800]] as const) {
      const out = await finishFlyer(await solid(w, h), format, strip)
      const meta = await sharp(out).metadata()
      expect([meta.format, meta.width, meta.height]).toEqual(['jpeg', ew, eh])
    }
  })

  it('escapes text in the strip and keeps it inside the canvas', () => {
    expect(escapeXml(`A & B <"x">`)).toBe('A &amp; B &lt;&quot;x&quot;&gt;')
    const { svg, qr } = stripSvg({ ...strip, title: 'R&B <AWARDS>' }, 1440, 1800)
    expect(svg).toContain('R&amp;B &lt;AWARDS&gt;')
    expect(qr.top + qr.size).toBeLessThanOrEqual(1800)
    expect(qr.left).toBeGreaterThan(0)
  })

  it('shrinks long lines to fit', () => {
    expect(fitFontSize('short', 1000, 40)).toBe(40)
    expect(fitFontSize('x'.repeat(200), 1000, 40)).toBeLessThan(40)
    expect(fitFontSize('x'.repeat(2000), 100, 40)).toBe(12)
  })
})
