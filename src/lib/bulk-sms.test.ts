import { describe, expect, it } from 'vitest'
import { normalizePhone } from './phone'
import {
  contactsFromRows, daysLeft, nomineeTemplates, organiserTemplates, parseContactText, smsCredits, smsLength, smsMessageProblem, toPlainSms,
} from './bulk-sms'

describe('smsLength', () => {
  it('counts plain messages in 160/153-character pages', () => {
    expect(smsLength('').segments).toBe(0)
    expect(smsLength('a'.repeat(160))).toMatchObject({ encoding: 'GSM', segments: 1, remaining: 0 })
    expect(smsLength('a'.repeat(161))).toMatchObject({ segments: 2, remaining: 306 - 161 })
    expect(smsLength('a'.repeat(306)).segments).toBe(2)
    expect(smsLength('a'.repeat(307)).segments).toBe(3)
  })

  it('counts € and brackets as two characters', () => {
    expect(smsLength('€').characters).toBe(2)
    expect(smsLength('a'.repeat(159) + '[').segments).toBe(2)
  })

  it('switches to 70/67-character pages for emoji and curly quotes', () => {
    const r = smsLength('Vote for me 😊')
    expect(r.encoding).toBe('Unicode')
    expect(r.unicodeChars).toEqual(['😊'])
    expect(r.characters).toBe(14) // the emoji takes two units
    expect(smsLength('’'.repeat(70)).segments).toBe(1)
    expect(smsLength('’'.repeat(71)).segments).toBe(2)
  })

  it('swaps look-alike characters for plain ones', () => {
    expect(toPlainSms('It’s “great” – really…')).toBe('It\'s "great" - really...')
    expect(smsLength(toPlainSms('It’s “great”')).encoding).toBe('GSM')
  })

  it('prices pages × phones and refuses empty or over-long messages', () => {
    expect(smsCredits(2, 1500)).toBe(3000)
    expect(smsMessageProblem('  ')).toMatch(/Write a message/)
    expect(smsMessageProblem('a'.repeat(612))).toBeNull()
    expect(smsMessageProblem('a'.repeat(613))).toMatch(/5 SMS pages/)
  })
})

describe('templates', () => {
  const now = new Date('2026-12-08T10:00:00Z')
  const ctx = { eventTitle: 'Campus Awards 2026', eventUrl: 'heravote.com/events/abc', endAt: '2026-12-12T20:00:00Z', isActive: true, now }

  it('counts days left in GMT calendar days', () => {
    expect(daysLeft('2026-12-12T20:00:00Z', now)).toBe(4)
    expect(daysLeft('2026-12-08T20:00:00Z', now)).toBe(0)
    expect(daysLeft('2026-12-07T20:00:00Z', now)).toBeNull()
    expect(daysLeft(null, now)).toBeNull()
  })

  it('fills organiser templates with the event, the close date and the shortcode', () => {
    const t = organiserTemplates(ctx)
    expect(t.map((x) => x.id)).toEqual(['voting-open', 'reminder', 'countdown', 'last-call', 'thank-you'])
    expect(t.find((x) => x.id === 'countdown')!.text).toContain('Only 4 days left to vote in Campus Awards 2026')
    expect(t.find((x) => x.id === 'reminder')!.text).toContain('closes on Sat 12 Dec')
    // One SMS page each, even with a full event link (a 36-character id) and a typical name.
    const long = organiserTemplates({ ...ctx, eventTitle: 'Campus Excellence Awards 2026', eventUrl: 'heravote.com/events/01a22c94-fc4f-7916-bcda-1345cbb3f327' })
    for (const x of long) expect(smsLength(x.text).segments, x.id).toBe(1)
    expect(t[0].text).toContain('*928*330#')
    // Plain characters only, so they cost as little as possible.
    for (const x of t) expect(smsLength(x.text).encoding).toBe('GSM')
  })

  it('leaves out the countdown without an end date, and says "soon"', () => {
    const t = organiserTemplates({ ...ctx, endAt: null })
    expect(t.some((x) => x.id === 'countdown')).toBe(false)
    expect(t.find((x) => x.id === 'reminder')!.text).toContain('closes soon')
  })

  it("puts the nominee's code and direct dial in their templates", () => {
    const t = nomineeTemplates({ ...ctx, endAt: '2026-12-09T18:30:00Z', nomineeName: 'Ama Mensah', nomineeCode: 'A3412', category: 'Best Voice', nomineeUrl: 'heravote.com/nominee/A3412' })
    expect(t[0].text).toBe("Hi! I'm Ama Mensah, nominee for Best Voice at Campus Awards 2026. Vote for me: dial *928*330*1*3412# or heravote.com/nominee/A3412 (code A3412). Thank you!")
    expect(t.find((x) => x.id === 'final-push')!.text).toContain('closes tomorrow at 18:30')
    for (const x of t) expect(smsLength(x.text).encoding).toBe('GSM')
    expect(smsLength(t[0].text).segments).toBe(1)
  })
})

describe('contacts', () => {
  it('reads pasted numbers with optional names in any common form', () => {
    const r = parseContactText([
      '0241234567',
      'Ama Mensah, 0201234567',
      '+233 26 123 4567 Kofi',
      '0551234567; 0571234567',
      'not a number',
      '024 123 4567', // repeat of the first
    ].join('\n'), normalizePhone)
    expect(r.contacts).toEqual([
      { phone: '0241234567', name: null },
      { phone: '0201234567', name: 'Ama Mensah' },
      { phone: '0261234567', name: 'Kofi' },
      { phone: '0551234567', name: null },
      { phone: '0571234567', name: null },
    ])
    expect(r.invalid).toBe(1)
    expect(r.duplicates).toBe(1)
  })

  it('finds the phone and name columns of a spreadsheet', () => {
    const r = contactsFromRows([
      { 'Full Name': 'Ama', 'Mobile No.': '024 123 4567', Town: 'Accra' },
      { 'Full Name': 'Kofi', 'Mobile No.': '233201234567', Town: 'Kumasi' },
      { 'Full Name': 'Bad', 'Mobile No.': '12', Town: 'Tema' },
    ], normalizePhone)
    expect(r.contacts).toEqual([{ phone: '0241234567', name: 'Ama' }, { phone: '0201234567', name: 'Kofi' }])
    expect(r.invalid).toBe(1)
  })

  it('guesses the phone column when no header says so', () => {
    const r = contactsFromRows([{ A: 'Ama', B: '0241234567' }, { A: 'Kofi', B: '0201234567' }], normalizePhone)
    expect(r.contacts.map((c) => c.phone)).toEqual(['0241234567', '0201234567'])
  })
})
