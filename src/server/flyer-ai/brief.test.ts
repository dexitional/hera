import { describe, expect, it } from 'vitest'
import { MAX_LOGO_REFERENCES, buildFlyerBrief, type BriefInput } from './brief'

const base: Omit<BriefInput, 'kind'> = {
  format: 'post',
  event: { id: 'ev1', title: 'Campus Excellence Awards 2026' },
  kit: { logoUrl: 'https://cdn.test/logo.webp', theme: 'Celebrating Excellence', colors: 'gold and purple', sponsors: [], organizers: [] },
  inspirationUrl: 'https://cdn.test/insp.webp',
  exactStrip: true,
  host: 'heravote.com',
  baseUrl: 'https://heravote.com',
}

describe('flyer brief', () => {
  it('orders nominee references as inspiration, photo, logo and numbers them in the prompt', () => {
    const b = buildFlyerBrief({ ...base, kind: 'nominee', nominee: { name: 'Ama Owusu', code: 'G0716', imageUrl: 'https://cdn.test/ama.webp', category: 'Most Influential' } })
    expect(b.references.map((r) => r.role)).toEqual(['style', 'person', 'logo'])
    expect(b.prompt).toContain('Image 1 as the main inspiration')
    expect(b.prompt).toContain('person in Image 2')
    expect(b.texts).toEqual(['VOTE AMA OWUSU', 'Most Influential', 'Campus Excellence Awards 2026'])
    // With the strip on, the AI is told to leave room and not to draw the code.
    expect(b.prompt).toContain('bottom 17%')
    expect(b.texts.join(' ')).not.toContain('G0716')
    expect(b.strip).toEqual({
      qrUrl: 'https://heravote.com/nominee/G0716',
      title: 'NOMINEE CODE  G0716',
      lines: ['Dial *928*330*1*0716#', 'or *928*330# · heravote.com/nominee/G0716'],
    })
  })

  it('asks the AI to draw the voting details when there is no strip', () => {
    const b = buildFlyerBrief({ ...base, kind: 'nominee', exactStrip: false, nominee: { name: 'Kofi', code: '3445', imageUrl: null, category: null } })
    expect(b.strip).toBeNull()
    expect(b.texts).toContain('NOMINEE CODE: 3445')
    expect(b.texts).toContain('DIAL *928*330*1*3445#')
    expect(b.texts).toContain('VOTE ONLINE: heravote.com/nominee/3445')
    expect(b.prompt).toContain('no photo of the nominee')
    expect(b.prompt).not.toContain('bottom 17%')
  })

  it('leaves hidden categories off the flyer', () => {
    const b = buildFlyerBrief({ ...base, kind: 'nominee', nominee: { name: 'Esi', code: 'A12', category: null } })
    expect(b.facts).not.toContain('Category')
    expect(b.texts).toEqual(['VOTE ESI', 'Campus Excellence Awards 2026'])
  })

  it('builds countdown flyers from the brand kit, printing extra sponsors as names', () => {
    const sponsors = Array.from({ length: 8 }, (_, i) => ({ name: `Sponsor ${i + 1}`, logoUrl: `https://cdn.test/s${i}.webp` }))
    const b = buildFlyerBrief({
      ...base,
      kind: 'countdown',
      inspirationUrl: null,
      kit: { ...base.kit!, organizers: [{ name: 'SRC', logoUrl: 'https://cdn.test/src.webp' }, { name: 'Hall Council', logoUrl: null }], sponsors },
      countdown: { target: new Date('2026-12-12T19:00:00Z'), label: '5 days to go' },
    })
    const logos = b.references.filter((r) => r.role === 'logo')
    expect(logos).toHaveLength(MAX_LOGO_REFERENCES)
    expect(logos[0].label).toBe('event logo')
    expect(logos[1].label).toBe('organiser logo: SRC')
    expect(b.texts.slice(0, 4)).toEqual(['5 DAYS TO GO', 'Campus Excellence Awards 2026', 'Saturday, 12 December 2026', 'Celebrating Excellence'])
    // Hall Council has no logo, and sponsors 5 to 8 don't fit as images.
    expect(b.texts).toEqual(expect.arrayContaining(['Hall Council', 'Sponsor 5', 'Sponsor 8']))
    expect(b.texts).not.toContain('Sponsor 4')
    expect(b.strip?.qrUrl).toBe('https://heravote.com/events/ev1')
    expect(b.facts).toContain('Sponsors: Sponsor 1, Sponsor 2')
  })

  it('designs templates with placeholder slots and sample voting details', () => {
    const b = buildFlyerBrief({ ...base, kind: 'template', template: { url: 'https://cdn.test/ignored.jpg', format: 'post' } })
    // A template is designed from the inspiration, never from another template.
    expect(b.references.map((r) => r.role)).toEqual(['style', 'logo'])
    expect(b.texts).toEqual(['VOTE NOMINEE NAME', 'CATEGORY NAME', 'Campus Excellence Awards 2026', 'Celebrating Excellence'])
    expect(b.prompt).toContain('grey placeholder silhouette')
    expect(b.prompt).toContain('Image 1 as the main inspiration')
    expect(b.strip).toEqual({ qrUrl: 'https://heravote.com/events/ev1', title: 'NOMINEE CODE  XXXX', lines: ['Dial *928*330*1*XXXX#', 'or *928*330# · heravote.com/nominee/XXXX'] })
  })

  it('makes nominee flyers by recreating the locked template', () => {
    const template = { url: 'https://cdn.test/template.jpg', format: 'post' as const }
    const b = buildFlyerBrief({ ...base, kind: 'nominee', template, nominee: { name: 'Ama Owusu', code: 'G0716', imageUrl: 'https://cdn.test/ama.webp', category: 'Most Influential' } })
    expect(b.references.map((r) => [r.role, r.url])).toEqual([['template', template.url], ['person', 'https://cdn.test/ama.webp'], ['logo', 'https://cdn.test/logo.webp']])
    expect(b.prompt).toContain('Recreate Image 1')
    expect(b.prompt).toContain('replace "VOTE NOMINEE NAME" with "VOTE AMA OWUSU"')
    expect(b.prompt).toContain('replace "CATEGORY NAME" with "Most Influential"')
    expect(b.prompt).toContain('the person in Image 2')
    expect(b.prompt).not.toContain('main inspiration')
    expect(b.prompt).not.toContain('Adapt the template')
    expect(b.texts).toContain('Celebrating Excellence')

    const other = buildFlyerBrief({ ...base, kind: 'nominee', format: 'story', template, nominee: { name: 'Kofi Mensah', code: 'A12', category: null } })
    expect(other.prompt).toContain('remove the "CATEGORY NAME" line')
    expect(other.prompt).toContain('initials "KM"')
    expect(other.prompt).toContain('Adapt the template\'s composition to this 9:16 canvas')
  })

  it('makes countdown flyers in the template\'s style', () => {
    const b = buildFlyerBrief({ ...base, kind: 'countdown', template: { url: 'https://cdn.test/template.jpg', format: 'post' }, countdown: { target: new Date('2026-12-12T19:00:00Z'), label: '5 DAYS TO GO' } })
    expect(b.references[0].role).toBe('template')
    expect(b.prompt).toContain("Use Image 1, the event's approved flyer template, as the design system")
    expect(b.prompt).not.toContain('Use the brand colours')
  })

  it('refuses a flyer without its subject', () => {
    expect(() => buildFlyerBrief({ ...base, kind: 'nominee' })).toThrow(/nominee/)
    expect(() => buildFlyerBrief({ ...base, kind: 'countdown' })).toThrow(/date/)
  })
})
