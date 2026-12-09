import { describe, expect, it } from 'vitest'
import { asPortions, BATCH_SIZE, batchCount, campaignProblem, portionLabel, portionRanges, portionSize, takePortion } from './campaigns'

const people = (n: number) => Array.from({ length: n }, (_, i) => i + 1)

describe('portions', () => {
  it('splits an audience into batches of up to 500', () => {
    expect(BATCH_SIZE).toBe(500)
    expect(batchCount(0)).toBe(0)
    expect(batchCount(500)).toBe(1)
    expect(batchCount(2340)).toBe(5)
    expect(takePortion(people(2340), { kind: 'batches', batches: [5] })).toEqual(people(2340).slice(2000))
    expect(portionRanges({ kind: 'batches', batches: [1, 2, 4] }, 2340)).toEqual([[0, 1000], [1500, 2000]])
  })

  it('percent slices are consecutive and never overlap or miss anyone', () => {
    for (const total of [0, 1, 7, 999, 2340, 10_001]) {
      const slices = Array.from({ length: 10 }, (_, i) => takePortion(people(total), { kind: 'percent', from: i * 10, to: i * 10 + 10 }))
      expect(slices.flat()).toEqual(people(total))
    }
    expect(takePortion(people(2340), { kind: 'percent', from: 0, to: 10 })).toHaveLength(234)
    expect(takePortion(people(2340), { kind: 'percent', from: 50, to: 100 })[0]).toBe(1171)
  })

  it('no portion means everyone; sizes add up', () => {
    expect(takePortion(people(3), undefined)).toEqual([1, 2, 3])
    expect(portionSize({ kind: 'batches', batches: [3] }, 1200)).toBe(200)
    expect(portionSize({ kind: 'batches', batches: [9] }, 1200)).toBe(0)
  })

  it('keeps only valid portions for the chosen audiences', () => {
    const p = asPortions({
      users: { kind: 'batches', batches: [3, '1', 1, 0, -2, 2.5, 'x'] },
      nominees: { kind: 'percent', from: -5, to: 150 },
      contacts: { kind: 'other' },
    }, ['users', 'nominees', 'contacts'])
    expect(p).toEqual({ users: { kind: 'batches', batches: [1, 3] }, nominees: { kind: 'percent', from: 0, to: 100 } })
    expect(asPortions({ users: { kind: 'batches', batches: [1] } }, ['nominees'])).toEqual({})
    expect(asPortions('nope', ['users'])).toEqual({})
  })

  it('labels portions for people to read', () => {
    expect(portionLabel({ kind: 'batches', batches: [1, 2, 3, 5] })).toBe('Batches 1-3, 5')
    expect(portionLabel({ kind: 'batches', batches: [2], total: 2340 })).toBe('Batch 2 (people 501-1,000 of 2,340)')
    expect(portionLabel({ kind: 'percent', from: 10, to: 20, total: 2340 })).toBe('Second 10% (people 235-468 of 2,340)')
    expect(portionLabel({ kind: 'percent', from: 50, to: 100 })).toBe('Last half')
    expect(portionLabel({ kind: 'percent', from: 30, to: 45 })).toBe('30%-45%')
  })

  it('a campaign needs a usable portion', () => {
    const d = { name: 'x', channels: ['email' as const], audiences: ['users' as const], smsMessage: '', emailSubject: 's', emailBody: 'b' }
    expect(campaignProblem({ ...d, portions: { users: { kind: 'batches', batches: [] } } }, 'h')).toMatch(/Choose at least one batch of Signed-up users/)
    expect(campaignProblem({ ...d, portions: { users: { kind: 'percent', from: 40, to: 40 } } }, 'h')).toMatch(/must end after it starts/)
    expect(campaignProblem({ ...d, portions: { users: { kind: 'batches', batches: [2] } } }, 'h')).toBeNull()
  })
})
