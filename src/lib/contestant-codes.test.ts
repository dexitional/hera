import { describe, expect, it } from 'vitest'
import { allocateCodes, isValidNomineeCode, normalizeNomineeCode } from './contestant-codes'

describe('allocateCodes', () => {
  it('starts at 1000 and counts up', () => {
    expect(allocateCodes([], 3)).toEqual(['1000', '1001', '1002'])
  })
  it('continues after the highest 4-digit code, ignoring older code styles', () => {
    expect(allocateCodes(['1000', '1007', '23445', 'A3243'], 2)).toEqual(['1008', '1009'])
  })
  it('skips codes already taken (e.g. ones typed in an import sheet)', () => {
    expect(allocateCodes(['1003', '1004', '1005'], 1)).toEqual(['1006'])
    expect(allocateCodes(['1002', '1004'], 3)).toEqual(['1005', '1006', '1007'])
  })
  it('reuses freed numbers once 9999 is taken, lowest first', () => {
    expect(allocateCodes(['9999', '1000', '1002'], 2)).toEqual(['1001', '1003'])
  })
  it('fails clearly when every code is used', () => {
    const all = Array.from({ length: 9000 }, (_, i) => String(1000 + i))
    expect(() => allocateCodes(all, 1)).toThrow(/All 9,000/)
  })
})

describe('admin-supplied codes', () => {
  it('normalises and validates', () => {
    expect(normalizeNomineeCode(' a3243 ')).toBe('A3243')
    expect(normalizeNomineeCode('')).toBeNull()
    expect(isValidNomineeCode('1234')).toBe(true)
    expect(isValidNomineeCode('A3243')).toBe(true)
    expect(isValidNomineeCode('12')).toBe(false)
    expect(isValidNomineeCode('12-34')).toBe(false)
  })
})
