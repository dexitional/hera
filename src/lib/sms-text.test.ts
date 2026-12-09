import { describe, expect, it } from 'vitest'
import { toPlainSms } from './sms-text'
import { organiserTemplates, nomineeTemplates, smsLength } from './bulk-sms'

describe('toPlainSms', () => {
  it('swaps look-alikes for plain characters', () => {
    expect(toPlainSms('It’s “great” – really…')).toBe('It\'s "great" - really...')
    expect(toPlainSms('• one → two × 3')).toBe('- one -> two x 3')
  })

  it('writes cedis as GHS', () => {
    expect(toPlainSms('Pay GH₵ 5.00 or ₵2')).toBe('Pay GHS 5.00 or GHS 2')
    expect(toPlainSms('GH¢10')).toBe('GHS 10')
  })

  it('drops accents the plain alphabet lacks, keeps the ones it has', () => {
    expect(toPlainSms('Crème brûlée, façade, Ğ')).toBe('Crème brulée, facade, G')
    expect(toPlainSms('Ñandú é à')).toBe('Ñandu é à')
  })

  it('removes emoji and tidies the spaces they leave', () => {
    expect(toPlainSms('Vote now 🎉🔥 for Ama 👩🏽‍🎤 today')).toBe('Vote now for Ama today')
    expect(toPlainSms('❤️ Thanks!')).toBe('Thanks!')
  })

  it('keeps line breaks, GSM extras and plain text as they are', () => {
    const plain = 'Hi Kofi,\nYour code is 1234 [ok] {x} ~ | € ^ \\ @ £ $'
    expect(toPlainSms(plain)).toBe(plain)
  })

  it('always gives a GSM (plain) message', () => {
    for (const t of ['Ama’s “night” 🎉 – GH₵5 • ✔︎', 'Ελληνικά', 'Ça va? naïve coöperate', '中文 vote']) {
      expect(smsLength(toPlainSms(t)).encoding).toBe('GSM')
    }
  })
})

describe('templates are plain text', () => {
  const base = { eventTitle: 'Ama’s Awards 🎉 – 2026', eventUrl: 'https://x.test/e', endAt: null, isActive: true }
  it('organiser and nominee templates carry no special characters', () => {
    const all = [
      ...organiserTemplates(base),
      ...nomineeTemplates({ ...base, nomineeName: 'Kwàme “KB”', nomineeCode: 'AB12', category: 'Best Voice', nomineeUrl: 'https://x.test/n' }),
    ]
    for (const t of all) expect(smsLength(t.text).encoding).toBe('GSM')
    expect(all[0].text).toContain("Ama's Awards - 2026")
  })
})
