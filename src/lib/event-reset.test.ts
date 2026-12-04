import { describe, expect, it } from 'vitest'
import { confirmsTitle, lockedParts, nothingSelected, withImpliedParts } from './event-reset'

describe('event reset selection', () => {
  it('pulls in the parts a bigger part depends on', () => {
    expect(withImpliedParts({ categories: true })).toEqual({ categories: true, nominees: true, transactions: true, chat: false })
    expect(withImpliedParts({ nominees: true })).toEqual({ categories: false, nominees: true, transactions: true, chat: false })
    expect(withImpliedParts({ transactions: true, chat: true })).toEqual({ categories: false, nominees: false, transactions: true, chat: true })
  })
  it('locks implied parts and spots an empty selection', () => {
    expect([...lockedParts(withImpliedParts({ categories: true }))]).toEqual(['nominees', 'transactions'])
    expect(nothingSelected(withImpliedParts({}))).toBe(true)
    expect(nothingSelected(withImpliedParts({ chat: true }))).toBe(false)
  })
  it('accepts the event title typed loosely, nothing else', () => {
    expect(confirmsTitle('  miss  ghana 2026 ', 'Miss Ghana 2026')).toBe(true)
    expect(confirmsTitle('Miss Ghana', 'Miss Ghana 2026')).toBe(false)
    expect(confirmsTitle(undefined, 'X')).toBe(false)
  })
})
