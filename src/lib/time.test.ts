import { describe, expect, it } from 'vitest'
import { parseUtc, toUtcInput, utcDay } from './time'

describe('UTC times', () => {
  it('reads datetime-local values and dates as UTC, whatever the local timezone', () => {
    expect(parseUtc('2026-12-10T10:00')?.toISOString()).toBe('2026-12-10T10:00:00.000Z')
    expect(parseUtc('2026-12-10 10:00:30')?.toISOString()).toBe('2026-12-10T10:00:30.000Z')
    expect(parseUtc('2026-12-10')?.toISOString()).toBe('2026-12-10T00:00:00.000Z')
  })
  it('keeps an explicit offset', () => {
    expect(parseUtc('2026-12-10T10:00:00+01:00')?.toISOString()).toBe('2026-12-10T09:00:00.000Z')
    expect(parseUtc('2026-12-10T10:00:00.000Z')?.toISOString()).toBe('2026-12-10T10:00:00.000Z')
  })
  it('passes Dates through and rejects junk', () => {
    const d = new Date('2026-01-01T00:00:00Z')
    expect(parseUtc(d)).toBe(d)
    expect(parseUtc('')).toBeNull()
    expect(parseUtc(null)).toBeNull()
    expect(parseUtc('not a date')).toBeNull()
    expect(parseUtc(new Date('x'))).toBeNull()
  })
  it('writes datetime-local values in UTC and round-trips', () => {
    expect(toUtcInput('2026-12-10T23:30:00Z')).toBe('2026-12-10T23:30')
    expect(toUtcInput(parseUtc(toUtcInput('2026-06-01T05:07:00Z')))).toBe('2026-06-01T05:07')
    expect(toUtcInput(null)).toBe('')
    expect(utcDay('2026-12-10T23:59:59Z')).toBe('2026-12-10')
  })
})
