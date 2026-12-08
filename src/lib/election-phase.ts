// Where a public election stands, from the voter's point of view. Matches the
// rule the voter login page uses (src/components/election/AuthElection.tsx):
// ballots are open only when the organiser has started the election AND the
// clock is inside its voting window.
export type ElectionPhase = 'live' | 'upcoming' | 'waiting' | 'closed'

type Timed = { status?: string | null; startAt?: Date | string | null; endAt?: Date | string | null }

const time = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : null)

export function electionPhase(e: Timed, now: Date = new Date()): ElectionPhase {
  const t = now.getTime()
  const start = time(e.startAt)
  const end = time(e.endAt)
  if (e.status === 'ended' || (end !== null && t > end)) return 'closed'
  if (start !== null && t < start) return 'upcoming'
  // Inside the window: open only once the organiser has started it.
  return e.status === 'started' ? 'live' : 'waiting'
}

/** Share of the voting window already gone, 0-1; null without both dates. */
export function windowProgress(e: Timed, now: Date = new Date()): number | null {
  const start = time(e.startAt)
  const end = time(e.endAt)
  if (start === null || end === null || end <= start) return null
  return Math.min(Math.max((now.getTime() - start) / (end - start), 0), 1)
}

/** Compact countdown: "3d 4h", "5h 12m", "8m", "under a minute". */
export function shortDuration(ms: number): string {
  const minutes = Math.floor(Math.max(ms, 0) / 60_000)
  if (minutes < 1) return 'under a minute'
  const d = Math.floor(minutes / 1440)
  const h = Math.floor((minutes % 1440) / 60)
  const m = minutes % 60
  if (d > 0) return h ? `${d}d ${h}h` : `${d}d`
  if (h > 0) return m ? `${h}h ${m}m` : `${h}h`
  return `${m}m`
}
