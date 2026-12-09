import { smsLength, MAX_SMS_SEGMENTS } from './bulk-sms'
import { toPlainSms } from './sms-text'
import { isRichText, plainToRichText, richTextToPlain } from './rich-text'

// Marketing campaigns (super admin): who they can go to, on which channel,
// and the opt-out footers every campaign message carries. Shared by the
// composer and the server.

export const CAMPAIGN_CHANNELS = ['sms', 'email'] as const
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number]

export const CAMPAIGN_AUDIENCES = ['users', 'election_voters', 'event_voters', 'nominees', 'contacts'] as const
export type CampaignAudience = (typeof CAMPAIGN_AUDIENCES)[number]

export const AUDIENCE_LABELS: Record<CampaignAudience, { label: string; hint: string }> = {
  users: { label: 'Signed-up users', hint: 'Everyone with a Heravote account (organisers and admins)' },
  election_voters: { label: 'Election voters', hint: 'Voters registered in any election' },
  event_voters: { label: 'Event voters', hint: 'People who paid to vote in an event (phone only)' },
  nominees: { label: 'Event nominees', hint: 'Nominees with a phone number (phone only)' },
  contacts: { label: 'Contact groups', hint: 'People you uploaded from Excel' },
}

/** Which channels each audience can be reached on. */
export const AUDIENCE_CHANNELS: Record<CampaignAudience, CampaignChannel[]> = {
  users: ['sms', 'email'],
  election_voters: ['sms', 'email'],
  event_voters: ['sms'],
  nominees: ['sms'],
  contacts: ['sms', 'email'],
}

/** Most recipients (per channel) one campaign can go to. */
export const MAX_CAMPAIGN_RECIPIENTS = 100_000

export const asChannels = (v: unknown): CampaignChannel[] =>
  Array.isArray(v) ? CAMPAIGN_CHANNELS.filter((c) => v.includes(c)) : []
export const asAudiences = (v: unknown): CampaignAudience[] =>
  Array.isArray(v) ? CAMPAIGN_AUDIENCES.filter((a) => v.includes(a)) : []

/** Most elections (or events) one campaign can be narrowed to. */
export const MAX_CAMPAIGN_TARGETS = 200

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Distinct, well-formed ids (anything else dropped). */
export const asIds = (v: unknown): string[] =>
  Array.isArray(v) ? [...new Set(v.map((x) => String(x ?? '').trim().toLowerCase()).filter((x) => UUID.test(x)))] : []

/** Which elections / events / contact groups a campaign is narrowed to; an empty list means all. */
export type CampaignTargets = { electionIds: string[]; eventIds: string[]; contactGroupIds: string[] }

export const usesElections = (audiences: CampaignAudience[]) => audiences.includes('election_voters')
export const usesEvents = (audiences: CampaignAudience[]) => audiences.includes('event_voters') || audiences.includes('nominees')
export const usesContacts = (audiences: CampaignAudience[]) => audiences.includes('contacts')

/** The narrowing that applies to the chosen audiences (the rest is dropped). */
export const campaignTargets = (audiences: CampaignAudience[], raw: any): CampaignTargets => ({
  electionIds: usesElections(audiences) ? asIds(raw?.electionIds) : [],
  eventIds: usesEvents(audiences) ? asIds(raw?.eventIds) : [],
  contactGroupIds: usesContacts(audiences) ? asIds(raw?.contactGroupIds) : [],
})

/** Appended to every campaign SMS: where to opt out. */
export const smsOptOutFooter = (siteHost: string) => `\nSTOP: ${siteHost}/stop`

/** The SMS exactly as it is sent: plain text plus the opt-out footer. */
export const campaignSmsText = (message: string, siteHost: string) => toPlainSms(message) + smsOptOutFooter(siteHost)

/** A sent SMS without its opt-out line, to reuse its words. */
export const withoutOptOut = (sms: string) => sms.replace(/\n?STOP: \S+\/stop\s*$/, '')

/**
 * Composer content from a sent campaign (for cloning): the editor message,
 * and a separate SMS when the SMS that went out wasn't just the message's
 * plain text. SMS-only campaigns kept no editor message, so their SMS
 * becomes the message.
 */
export function reusableMessage(c: { smsMessage: string | null; emailBody: string | null }): { message: string; smsOwn: string | null } {
  const sms = c.smsMessage ? withoutOptOut(c.smsMessage) : null
  if (!c.emailBody) return { message: sms ? plainToRichText(sms) : '', smsOwn: null }
  const message = isRichText(c.emailBody) ? c.emailBody : plainToRichText(c.emailBody)
  const same = sms === null || toPlainSms(richTextToPlain(message)) === sms
  return { message, smsOwn: same ? null : sms }
}

/** "https://www.heravote.com/" -> "heravote.com" (short, for the SMS footer). */
export const shortHost = (baseUrl: string) => {
  try {
    return new URL(baseUrl).host.replace(/^www\./, '')
  } catch {
    return 'heravote.com'
  }
}

export type CampaignDraft = {
  name: string
  channels: CampaignChannel[]
  audiences: CampaignAudience[]
  smsMessage: string
  emailSubject: string
  emailBody: string
  electionIds?: string[]
  eventIds?: string[]
  contactGroupIds?: string[]
  portions?: CampaignPortions
}

/** The reason a campaign can't be sent as it is, or null. */
export function campaignProblem(d: CampaignDraft, siteHost: string): string | null {
  if (!d.name.trim()) return 'Give the campaign a name (only admins see it).'
  if (!d.channels.length) return 'Choose SMS, email or both.'
  if (!d.audiences.length) return 'Choose who to send to.'
  const reachable = d.audiences.some((a) => AUDIENCE_CHANNELS[a].some((c) => d.channels.includes(c)))
  if (!reachable) return 'Those people can only be reached by SMS. Tick SMS too.'
  if ((d.electionIds?.length ?? 0) > MAX_CAMPAIGN_TARGETS) return `Choose ${MAX_CAMPAIGN_TARGETS} elections or fewer (or all elections).`
  if ((d.eventIds?.length ?? 0) > MAX_CAMPAIGN_TARGETS) return `Choose ${MAX_CAMPAIGN_TARGETS} events or fewer (or all events).`
  if ((d.contactGroupIds?.length ?? 0) > MAX_CAMPAIGN_TARGETS) return `Choose ${MAX_CAMPAIGN_TARGETS} contact groups or fewer (or all groups).`
  for (const a of d.audiences) {
    const problem = portionProblem(d.portions?.[a], AUDIENCE_LABELS[a].label)
    if (problem) return problem
  }
  if (d.channels.includes('sms')) {
    if (!d.smsMessage.trim()) return 'Write the SMS message.'
    const pages = smsLength(campaignSmsText(d.smsMessage, siteHost)).segments
    if (pages > MAX_SMS_SEGMENTS) return `The SMS is ${pages} pages long with the opt-out line. Keep it to ${MAX_SMS_SEGMENTS} pages or fewer.`
  }
  if (d.channels.includes('email')) {
    if (!d.emailSubject.trim()) return 'Write the email subject.'
    if (d.emailSubject.trim().length > 150) return 'Keep the email subject under 150 characters.'
    if (!richTextToPlain(d.emailBody)) return 'Write the email message.'
    if (d.emailBody.length > 20_000) return 'The email message is too long (20,000 characters at most).'
  }
  return null
}

/** Lower-cased email, or null when it doesn't look like one. */
export function normalizeEmail(v: unknown): string | null {
  const e = String(v ?? '').trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : null
}

// ---------------------------------------------------------------------------
// Portions: sending to part of an audience. Each audience's people are
// counted oldest first (sign-up date, when added or first paid, upload
// order) and split into batches of up to BATCH_SIZE, so "batch 2" or "the
// second 10%" means the same people every time and portions never overlap.
// ---------------------------------------------------------------------------

export const BATCH_SIZE = 500

export type AudiencePortion =
  | { kind: 'batches'; batches: number[]; total?: number }
  | { kind: 'percent'; from: number; to: number; total?: number }
/** Missing audience = everyone in it. `total` is filled in when sent (people in the audience then). */
export type CampaignPortions = Partial<Record<CampaignAudience, AudiencePortion>>

export const batchCount = (people: number) => Math.ceil(Math.max(0, people) / BATCH_SIZE)

/** Percentage presets for the picker. */
export const PERCENT_PRESETS: { label: string; from: number; to: number }[] = [
  ...Array.from({ length: 10 }, (_, i) => ({ label: `${['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Last'][i]} 10%`, from: i * 10, to: i * 10 + 10 })),
  { label: 'First quarter', from: 0, to: 25 },
  { label: 'Second quarter', from: 25, to: 50 },
  { label: 'Third quarter', from: 50, to: 75 },
  { label: 'Last quarter', from: 75, to: 100 },
  { label: 'First half', from: 0, to: 50 },
  { label: 'Last half', from: 50, to: 100 },
]

const MAX_BATCHES = Math.ceil(MAX_CAMPAIGN_RECIPIENTS * 10 / BATCH_SIZE)

/** Valid portions for the chosen audiences (anything else dropped). */
export function asPortions(v: unknown, audiences: CampaignAudience[]): CampaignPortions {
  return asPortionMap(v, audiences) as CampaignPortions
}

/** Valid portions for the given keys (audiences, or contact group ids); anything else dropped. */
export function asPortionMap(v: unknown, keys: string[]): Record<string, AudiencePortion> {
  const out: Record<string, AudiencePortion> = {}
  if (!v || typeof v !== 'object') return out
  for (const a of keys) {
    const p = (v as any)[a]
    if (!p || typeof p !== 'object') continue
    if (p.kind === 'batches' && Array.isArray(p.batches)) {
      const batches = [...new Set(p.batches.map(Number).filter((b: number) => Number.isInteger(b) && b >= 1 && b <= MAX_BATCHES))].sort((x, y) => (x as number) - (y as number)) as number[]
      out[a] = { kind: 'batches', batches }
    } else if (p.kind === 'percent') {
      const from = Math.round(Number(p.from))
      const to = Math.round(Number(p.to))
      if (Number.isFinite(from) && Number.isFinite(to)) out[a] = { kind: 'percent', from: Math.min(Math.max(from, 0), 100), to: Math.min(Math.max(to, 0), 100) }
    }
  }
  return out
}

/** Why a portion can't be sent, or null. */
export function portionProblem(p: AudiencePortion | undefined, audienceLabel: string): string | null {
  if (!p) return null
  if (p.kind === 'batches' && !p.batches.length) return `Choose at least one batch of ${audienceLabel}, or send to all of them.`
  if (p.kind === 'percent' && p.to <= p.from) return `The ${audienceLabel} percentage must end after it starts.`
  return null
}

/** The people a portion covers: 0-based [start, end) ranges over the audience, merged. */
export function portionRanges(p: AudiencePortion | undefined, total: number): [number, number][] {
  if (!p) return total > 0 ? [[0, total]] : []
  const raw: [number, number][] = p.kind === 'percent'
    ? [[Math.floor((total * p.from) / 100), Math.floor((total * p.to) / 100)]]
    : p.batches.map((b) => [(b - 1) * BATCH_SIZE, Math.min(b * BATCH_SIZE, total)])
  const merged: [number, number][] = []
  for (const [s, e] of raw.filter(([s, e]) => e > s).sort((x, y) => x[0] - y[0])) {
    const last = merged[merged.length - 1]
    if (last && s <= last[1]) last[1] = Math.max(last[1], e)
    else merged.push([s, e])
  }
  return merged
}

export const portionSize = (p: AudiencePortion | undefined, total: number) => portionRanges(p, total).reduce((n, [s, e]) => n + e - s, 0)

/** Picks the portion out of an audience's people (already in oldest-first order). */
export const takePortion = <T,>(people: T[], p: AudiencePortion | undefined): T[] =>
  p ? portionRanges(p, people.length).flatMap(([s, e]) => people.slice(s, e)) : people

/** "1-3, 5" from [1, 2, 3, 5]. */
export const batchList = (batches: number[]) => {
  const parts: string[] = []
  for (let i = 0; i < batches.length; i++) {
    let j = i
    while (j + 1 < batches.length && batches[j + 1] === batches[j] + 1) j++
    parts.push(i === j ? String(batches[i]) : `${batches[i]}-${batches[j]}`)
    i = j
  }
  return parts.join(', ')
}

/** "Batches 1-3, 5" or "First 10%" or "30%-45%", plus "(people 1-1,500 of 2,340)" when the total is known. */
export function portionLabel(p: AudiencePortion, total = p.total): string {
  const what = p.kind === 'batches'
    ? `${p.batches.length === 1 ? 'Batch' : 'Batches'} ${batchList(p.batches)}`
    : PERCENT_PRESETS.find((x) => x.from === p.from && x.to === p.to)?.label ?? `${p.from}%-${p.to}%`
  if (total === undefined) return what
  const ranges = portionRanges(p, total)
  if (!ranges.length) return `${what} (nobody of ${total.toLocaleString('en-GH')})`
  const people = ranges.map(([s, e]) => (e - s === 1 ? `${(s + 1).toLocaleString('en-GH')}` : `${(s + 1).toLocaleString('en-GH')}-${e.toLocaleString('en-GH')}`)).join(', ')
  return `${what} (people ${people} of ${total.toLocaleString('en-GH')})`
}
