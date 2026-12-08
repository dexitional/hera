import { describe, expect, it } from 'vitest'
import { cleanReference, voteReceiptSms } from './vote-verify'

describe('vote verification', () => {
  it('accepts references as pasted, and refuses anything else', () => {
    expect(cleanReference('  T123456789012345 ')).toBe('T123456789012345')
    expect(cleanReference('hv_abc-123.x=')).toBe('hv_abc-123.x=')
    expect(cleanReference('4 2 3 9 8 7 1 1')).toBe('42398711')
    expect(cleanReference('abc')).toBeNull()
    expect(cleanReference("x'; drop table")).toBeNull()
    expect(cleanReference('a'.repeat(101))).toBeNull()
  })

  it('writes a one-page SMS receipt', () => {
    const text = voteReceiptSms({ votes: 5, nominee: 'Ama Mensah', event: 'Campus Awards 2026', reference: 'T123456789012345' })
    expect(text).toBe('Heravote: 5 votes for Ama Mensah in Campus Awards 2026 are confirmed. Ref: T123456789012345. Thank you for voting!')
    expect(text.length).toBeLessThanOrEqual(160)
    expect(voteReceiptSms({ votes: 1, nominee: 'A', event: 'B', reference: 'R1' })).toContain('1 vote for A in B is confirmed')
  })
})
