import { describe, expect, it } from 'vitest'
import { electionPhase, shortDuration, windowProgress } from './election-phase'

const now = new Date('2026-12-08T12:00:00Z')
const before = new Date('2026-12-08T10:00:00Z')
const after = new Date('2026-12-08T14:00:00Z')

describe('electionPhase', () => {
  it('is live only when started and inside the window', () => {
    expect(electionPhase({ status: 'started', startAt: before, endAt: after }, now)).toBe('live')
    expect(electionPhase({ status: 'staged', startAt: before, endAt: after }, now)).toBe('waiting')
  })
  it('is upcoming before the window opens, whatever the status', () => {
    expect(electionPhase({ status: 'staged', startAt: after, endAt: new Date('2026-12-09') }, now)).toBe('upcoming')
    expect(electionPhase({ status: 'started', startAt: after, endAt: new Date('2026-12-09') }, now)).toBe('upcoming')
  })
  it('is closed once ended or past the window', () => {
    expect(electionPhase({ status: 'ended', startAt: before, endAt: after }, now)).toBe('closed')
    expect(electionPhase({ status: 'started', startAt: new Date('2026-12-01'), endAt: before }, now)).toBe('closed')
  })
  it('accepts ISO strings and missing dates', () => {
    expect(electionPhase({ status: 'started', startAt: before.toISOString(), endAt: after.toISOString() }, now)).toBe('live')
    expect(electionPhase({ status: 'started' }, now)).toBe('live')
  })
})

describe('windowProgress', () => {
  it('is the share of the window gone, clamped', () => {
    expect(windowProgress({ startAt: before, endAt: after }, now)).toBe(0.5)
    expect(windowProgress({ startAt: after, endAt: new Date('2026-12-09') }, now)).toBe(0)
    expect(windowProgress({ startAt: new Date('2026-12-01'), endAt: before }, now)).toBe(1)
    expect(windowProgress({ startAt: before }, now)).toBeNull()
  })
})

describe('shortDuration', () => {
  it('shows the two largest units', () => {
    expect(shortDuration((3 * 1440 + 4 * 60 + 5) * 60_000)).toBe('3d 4h')
    expect(shortDuration(2 * 1440 * 60_000)).toBe('2d')
    expect(shortDuration((5 * 60 + 12) * 60_000)).toBe('5h 12m')
    expect(shortDuration(8 * 60_000 + 30_000)).toBe('8m')
    expect(shortDuration(20_000)).toBe('under a minute')
    expect(shortDuration(-5)).toBe('under a minute')
  })
})

describe('election status rules', () => {
  it('only accepts the three statuses', async () => {
    const { statusChangeProblem } = await import('./election-phase')
    expect(statusChangeProblem('staged', 'live')).toMatch(/staged, started or ended/)
    expect(statusChangeProblem('staged', undefined)).toMatch(/staged, started or ended/)
  })

  it('allows start, end, reopen and pause; a finished election goes back to staged only for super admins', async () => {
    const { statusChangeProblem } = await import('./election-phase')
    expect(statusChangeProblem('staged', 'started')).toBeNull()
    expect(statusChangeProblem('started', 'ended')).toBeNull()
    expect(statusChangeProblem('ended', 'started')).toBeNull()
    expect(statusChangeProblem('started', 'staged')).toBeNull()
    expect(statusChangeProblem('ended', 'ended')).toBeNull()
    expect(statusChangeProblem('ended', 'staged')).toMatch(/erase the results/)
    expect(statusChangeProblem('ended', 'staged', { isSuper: true })).toBeNull()
  })

  it('resets ballots only while staged', async () => {
    const { resetProblem } = await import('./election-phase')
    expect(resetProblem('staged')).toBeNull()
    expect(resetProblem('started')).toMatch(/staged before resetting/)
    expect(resetProblem('ended')).toMatch(/staged before resetting/)
  })

  it('votingOpen matches the login page phase', async () => {
    const { votingOpen } = await import('./election-phase')
    const now = new Date('2026-12-09T12:00:00Z')
    expect(votingOpen({ isActive: true, status: 'started', startAt: '2026-12-09T08:00:00Z', endAt: '2026-12-09T18:00:00Z' }, now)).toBe(true)
    expect(votingOpen({ isActive: true, status: 'started' }, now)).toBe(true) // no dates: open while started
    expect(votingOpen({ isActive: true, status: 'staged', startAt: '2026-12-09T08:00:00Z' }, now)).toBe(false)
    expect(votingOpen({ isActive: true, status: 'started', endAt: '2026-12-09T11:00:00Z' }, now)).toBe(false)
    expect(votingOpen({ isActive: true, status: 'ended' }, now)).toBe(false)
  })
})

describe('disabled elections ("Disable election", isActive = false)', () => {
  it('suspends voting while it would otherwise be open or upcoming', async () => {
    const { votingOpen } = await import('./election-phase')
    const live = { status: 'started', startAt: before, endAt: after }
    expect(electionPhase({ ...live, isActive: false }, now)).toBe('suspended')
    expect(votingOpen({ ...live, isActive: false }, now)).toBe(false)
    expect(votingOpen({ ...live, isActive: true }, now)).toBe(true)
    expect(electionPhase({ status: 'staged', startAt: after, endAt: new Date('2026-12-09'), isActive: false }, now)).toBe('suspended')
  })
  it('still shows a finished election as closed', () => {
    expect(electionPhase({ status: 'ended', startAt: before, endAt: after, isActive: false }, now)).toBe('closed')
  })
  it('ignores a missing flag (display-only callers)', () => {
    expect(electionPhase({ status: 'started', startAt: before, endAt: after }, now)).toBe('live')
    expect(electionPhase({ status: 'started', startAt: before, endAt: after, isActive: null }, now)).toBe('live')
  })
})
