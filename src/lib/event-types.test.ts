import { describe, expect, it } from 'vitest'
import { asEventType, asVotingCycle, currentCycleFor, cycleAt, cycleContaining, cycleLabel, cyclesUntil, usesCategories } from './event-types'

const d = (s: string) => new Date(s)

describe('event types', () => {
  it('defaults unknown types to dinner and only dinners use categories', () => {
    expect(asEventType('pageant')).toBe('pageant')
    expect(asEventType('nonsense')).toBe('dinner')
    expect(usesCategories('dinner')).toBe(true)
    expect(usesCategories('pageant')).toBe(false)
    expect(usesCategories('reality_show')).toBe(false)
  })
  it('only reality shows keep a voting cycle', () => {
    expect(asVotingCycle('reality_show', 'weekly')).toBe('weekly')
    expect(asVotingCycle('reality_show', 'hourly')).toBe('none')
    expect(asVotingCycle('pageant', 'weekly')).toBe('none')
  })
})

describe('weekly cycles', () => {
  const anchor = d('2026-12-01T18:00:00Z')
  it('finds the week a moment falls in', () => {
    expect(cycleContaining('weekly', anchor, d('2026-12-01T18:00:00Z'))).toEqual({ index: 0, start: anchor, end: d('2026-12-08T18:00:00Z') })
    expect(cycleContaining('weekly', anchor, d('2026-12-08T17:59:59Z'))!.index).toBe(0)
    expect(cycleContaining('weekly', anchor, d('2026-12-08T18:00:00Z'))!.index).toBe(1)
    expect(cycleContaining('weekly', anchor, d('2026-11-20T00:00:00Z'))!.index).toBe(0)
  })
  it('lists past weeks newest first and labels them', () => {
    const list = cyclesUntil('weekly', anchor, d('2026-12-20T00:00:00Z'))
    expect(list.map((w) => w.index)).toEqual([2, 1, 0])
    expect(cycleLabel('weekly', list[2])).toBe('Week 1 · 1 Dec – 8 Dec 2026')
  })
})

describe('monthly cycles', () => {
  it('steps calendar months and clamps short months', () => {
    const anchor = d('2027-01-31T00:00:00Z')
    expect(cycleAt('monthly', anchor, 1)!.start).toEqual(d('2027-02-28T00:00:00Z'))
    expect(cycleAt('monthly', anchor, 2)!.start).toEqual(d('2027-03-31T00:00:00Z'))
    expect(cycleContaining('monthly', anchor, d('2027-03-01T00:00:00Z'))!.index).toBe(1)
    expect(cycleContaining('monthly', anchor, d('2027-03-31T00:00:00Z'))!.index).toBe(2)
  })
  it('labels across a year boundary', () => {
    const w = cycleContaining('monthly', d('2026-12-15T00:00:00Z'), d('2027-01-02T00:00:00Z'))!
    expect(cycleLabel('monthly', w)).toBe('Month 1 · 15 Dec 2026 – 14 Jan 2027')
  })
})

describe('currentCycleFor', () => {
  const show = { eventType: 'reality_show', votingCycle: 'weekly', startAt: d('2026-12-01T00:00:00Z'), createdAt: d('2026-11-01T00:00:00Z') }
  it('is null unless the event is a reality show with cycles', () => {
    expect(currentCycleFor({ ...show, eventType: 'pageant' })).toBeNull()
    expect(currentCycleFor({ ...show, votingCycle: 'none' })).toBeNull()
  })
  it('is the current cycle, or the last one once the event has ended', () => {
    expect(currentCycleFor(show, d('2026-12-16T00:00:00Z'))!.index).toBe(2)
    expect(currentCycleFor({ ...show, endAt: d('2026-12-10T00:00:00Z') }, d('2027-02-01T00:00:00Z'))!.index).toBe(1)
  })
  it('counts from the creation date when there is no start date', () => {
    expect(currentCycleFor({ ...show, startAt: null }, d('2026-11-09T00:00:00Z'))!.index).toBe(1)
  })
})
