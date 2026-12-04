// Event types and reality-show voting cycles. Pure functions, shared by the
// server and the UI.
//
//   dinner        Event -> Categories -> Nominees (awards nights)
//   pageant       Event -> Nominees (no categories)
//   reality_show  Event -> Nominees, optionally with weekly or monthly voting
//                 cycles: vote counts start again from zero each cycle.
//
// Nominees always belong to a category in the database. An event without
// categories keeps one hidden "default" category holding all its nominees, so
// voting, USSD, payments and results work the same for every type.

export const EVENT_TYPES = ['dinner', 'pageant', 'reality_show'] as const
export type EventType = (typeof EVENT_TYPES)[number]

export const EVENT_TYPE_LABELS: Record<EventType, string> = {
  dinner: 'Dinner / Awards',
  pageant: 'Beauty Pageant',
  reality_show: 'Reality Show',
}

export const EVENT_TYPE_HINTS: Record<EventType, string> = {
  dinner: 'Nominees are grouped into award categories.',
  pageant: 'One list of contestants, no categories.',
  reality_show: 'One list of contestants. Votes can reset every week or month.',
}

export const VOTING_CYCLES = ['none', 'weekly', 'monthly'] as const
export type VotingCycle = (typeof VOTING_CYCLES)[number]

export const VOTING_CYCLE_LABELS: Record<VotingCycle, string> = {
  none: 'No reset',
  weekly: 'Weekly',
  monthly: 'Monthly',
}

export const asEventType = (v: unknown): EventType => ((EVENT_TYPES as readonly unknown[]).includes(v) ? (v as EventType) : 'dinner')

/** Only reality shows have cycles; anything else is "none". */
export const asVotingCycle = (type: EventType, v: unknown): VotingCycle =>
  type === 'reality_show' && (VOTING_CYCLES as readonly unknown[]).includes(v) ? (v as VotingCycle) : 'none'

export const usesCategories = (type: unknown) => asEventType(type) === 'dinner'

// ---------------------------------------------------------------------------
// Voting cycles
// ---------------------------------------------------------------------------

export type CycleWindow = { index: number; start: Date; end: Date }

const DAY = 86_400_000

/** anchor + n calendar months (UTC), clamped to the month's last day (31 Jan + 1 -> 28/29 Feb). */
function addMonths(anchor: Date, n: number): Date {
  const y = anchor.getUTCFullYear()
  const m = anchor.getUTCMonth() + n
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate()
  return new Date(Date.UTC(y, m, Math.min(anchor.getUTCDate(), lastDay), anchor.getUTCHours(), anchor.getUTCMinutes(), anchor.getUTCSeconds(), anchor.getUTCMilliseconds()))
}

/** The index-th cycle (0 = the first) counted from the anchor. */
export function cycleAt(cycle: VotingCycle, anchor: Date, index: number): CycleWindow | null {
  if (cycle === 'none') return null
  const i = Math.max(0, Math.floor(index))
  if (cycle === 'weekly') return { index: i, start: new Date(anchor.getTime() + i * 7 * DAY), end: new Date(anchor.getTime() + (i + 1) * 7 * DAY) }
  return { index: i, start: addMonths(anchor, i), end: addMonths(anchor, i + 1) }
}

/** The cycle a moment falls in. Moments before the anchor count as the first cycle. */
export function cycleContaining(cycle: VotingCycle, anchor: Date, at: Date): CycleWindow | null {
  if (cycle === 'none') return null
  const elapsed = at.getTime() - anchor.getTime()
  if (elapsed < 0) return cycleAt(cycle, anchor, 0)
  if (cycle === 'weekly') return cycleAt(cycle, anchor, Math.floor(elapsed / (7 * DAY)))
  // Monthly: start from the calendar-month difference and step to the right one.
  let i = (at.getUTCFullYear() - anchor.getUTCFullYear()) * 12 + (at.getUTCMonth() - anchor.getUTCMonth())
  i = Math.max(0, i)
  while (i > 0 && addMonths(anchor, i) > at) i--
  while (addMonths(anchor, i + 1) <= at) i++
  return cycleAt(cycle, anchor, i)
}

/** Every cycle from the first up to the one containing `until`, newest first (at most `max`). */
export function cyclesUntil(cycle: VotingCycle, anchor: Date, until: Date, max = 260): CycleWindow[] {
  const last = cycleContaining(cycle, anchor, until)
  if (!last) return []
  const out: CycleWindow[] = []
  for (let i = last.index; i >= 0 && out.length < max; i--) out.push(cycleAt(cycle, anchor, i)!)
  return out
}

/** When an event's cycles start counting: its start date, else when it was created. */
export const cycleAnchor = (event: { startAt?: Date | string | null; createdAt?: Date | string | null }): Date =>
  new Date(event.startAt ?? event.createdAt ?? Date.now())

const fmt = (d: Date, withYear: boolean) =>
  d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(withYear ? { year: 'numeric' } : {}), timeZone: 'UTC' })

/** "Week 3 · 15 Dec – 21 Dec 2026" (dates in UTC, which is Ghana time). */
export function cycleLabel(cycle: VotingCycle, w: CycleWindow): string {
  const lastDay = new Date(w.end.getTime() - 1)
  const range = `${fmt(w.start, w.start.getUTCFullYear() !== lastDay.getUTCFullYear())} – ${fmt(lastDay, true)}`
  return `${cycle === 'monthly' ? 'Month' : 'Week'} ${w.index + 1} · ${range}`
}

/**
 * The window votes are counted in for an event right now: the current cycle
 * for a reality show with cycles (or the last one, once the event has ended),
 * else null (all votes count).
 */
export function currentCycleFor(event: { eventType?: unknown; votingCycle?: unknown; startAt?: Date | string | null; endAt?: Date | string | null; createdAt?: Date | string | null }, now = new Date()): CycleWindow | null {
  const cycle = asVotingCycle(asEventType(event.eventType), event.votingCycle)
  if (cycle === 'none') return null
  const end = event.endAt ? new Date(event.endAt) : null
  const at = end && end < now ? new Date(end.getTime() - 1) : now
  return cycleContaining(cycle, cycleAnchor(event), at)
}
