import { describe, expect, it } from 'vitest'
import { activityFilename, activityRange, describeActivityFilters, describeDevice, normalizeActivityFilters } from './activity'

describe('activity filters', () => {
  it('keeps only valid values and orders the date range', () => {
    expect(normalizeActivityFilters({ category: 'auth', from: '2026-12-04', to: '2026-12-01', search: '  kofi ', userId: 'u1' }))
      .toEqual({ category: 'auth', from: '2026-12-01', to: '2026-12-04', search: 'kofi', userId: 'u1' })
    expect(normalizeActivityFilters({ category: 'nope', from: '04/12/2026', to: '2026-13-40', search: '' })).toEqual({})
    expect(normalizeActivityFilters(undefined)).toEqual({})
  })
  it('makes the "to" day inclusive', () => {
    const { start, end } = activityRange({ from: '2026-12-01', to: '2026-12-01' })
    expect(start?.toISOString()).toBe('2026-12-01T00:00:00.000Z')
    expect(end?.toISOString()).toBe('2026-12-02T00:00:00.000Z')
  })
  it('describes the filters in one line', () => {
    expect(describeActivityFilters({})).toBe('All users · All activity · All dates')
    expect(describeActivityFilters({ category: 'finance', from: '2026-12-01', to: '2026-12-04', search: 'payout' }, 'Ama (ama@x.com)'))
      .toBe('User: Ama (ama@x.com) · Payments & payouts · 2026-12-01 to 2026-12-04 · matching "payout"')
  })
})

describe('describeDevice', () => {
  it('names common browsers and systems', () => {
    expect(describeDevice('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36')).toBe('Chrome on macOS')
    expect(describeDevice('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1')).toBe('Safari on iOS')
    expect(describeDevice('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0')).toBe('Edge on Windows')
    expect(describeDevice('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36')).toBe('Chrome on Android')
    expect(describeDevice(null)).toBe('')
    expect(describeDevice('something odd')).toBe('Other')
  })
})

it('builds a safe export filename', () => {
  expect(activityFilename('Kofi Mensah', new Date('2026-12-04T10:00:00Z'))).toBe('activity-kofi-mensah-2026-12-04.xlsx')
  expect(activityFilename(null, new Date('2026-12-04T10:00:00Z'))).toBe('activity-2026-12-04.xlsx')
})
