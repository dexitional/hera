// Where a public election stands, from the voter's point of view. Matches the
// rule the voter login page uses (src/components/election/AuthElection.tsx):
// ballots are open only when the organiser has started the election AND the
// clock is inside its voting window AND a super admin hasn't disabled it
// ("Disable election" sets is_active = false).
export type ElectionPhase = 'live' | 'upcoming' | 'waiting' | 'suspended' | 'closed'

type Timed = { status?: string | null; startAt?: Date | string | null; endAt?: Date | string | null; isActive?: boolean | null }

const time = (d: Date | string | null | undefined) => (d ? new Date(d).getTime() : null)

export function electionPhase(e: Timed, now: Date = new Date()): ElectionPhase {
  const t = now.getTime()
  const start = time(e.startAt)
  const end = time(e.endAt)
  if (e.status === 'ended' || (end !== null && t > end)) return 'closed'
  // Disabled by a super admin: no voting until it's enabled again. Only an
  // explicit false counts, so display-only callers can leave the field out.
  if (e.isActive === false) return 'suspended'
  if (start !== null && t < start) return 'upcoming'
  // Inside the window: open only once the organiser has started it.
  return e.status === 'started' ? 'live' : 'waiting'
}

/**
 * True while ballots can be cast: the one rule for web, ballots and USSD.
 * isActive is required here (not optional) so a voting check can't forget it.
 */
export const votingOpen = (e: Timed & { isActive: boolean | null | undefined }, now: Date = new Date()) =>
  electionPhase(e, now) === 'live'

export const SUSPENDED_MESSAGE = 'Voting for this election has been suspended. Please contact the election organiser.'

// ---------------------------------------------------------------------------
// The organiser's switch: staged (setting up) -> started (voting allowed in
// the window) -> ended. The database only accepts these three values.
// ---------------------------------------------------------------------------

export const ELECTION_STATUSES = ['staged', 'started', 'ended'] as const
export type ElectionStatus = (typeof ELECTION_STATUSES)[number]

export const isElectionStatus = (v: unknown): v is ElectionStatus => (ELECTION_STATUSES as readonly unknown[]).includes(v)

/**
 * Why an election can't move from one status to another, or null when it can.
 * Start, end, reopen and pause are all allowed. Only a finished election going
 * back to setup is limited to super admins: in setup it can be reset, which
 * erases every ballot, so its final result would no longer be safe.
 */
export function statusChangeProblem(from: string | null | undefined, to: unknown, opts: { isSuper?: boolean } = {}): string | null {
  if (!isElectionStatus(to)) return 'Choose staged, started or ended.'
  if (from === 'ended' && to === 'staged' && !opts.isSuper) {
    return 'A finished election can’t go back to staged, because staged elections can be reset and that would erase the results. Choose Started to reopen it, or ask a super admin.'
  }
  return null
}

/** Why the ballots can't be reset right now, or null. Only while staged, so live or final results are never wiped. */
export const resetProblem = (status: string | null | undefined): string | null =>
  status === 'staged' ? null : 'Switch the election to staged before resetting it. Resetting erases every ballot, so it’s only allowed before voting starts.'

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
