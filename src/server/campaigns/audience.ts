import { and, asc, eq, inArray, isNotNull, or, isNull, min } from 'drizzle-orm'
import { db } from '../../db'
import { campaignContacts, categories, contestants, eventTransactions, marketingOptOuts, user, voters } from '../../db/schema'
import { normalizePhone } from '#/lib/phone'
import {
  AUDIENCE_CHANNELS, normalizeEmail, takePortion,
  type CampaignAudience, type CampaignChannel, type CampaignPortions, type CampaignTargets,
} from '#/lib/campaigns'

// Who a campaign reaches. Server only.

const ALL: CampaignTargets = { electionIds: [], eventIds: [], contactGroupIds: [] }

/** One person in an audience: whatever phone and email we hold for them. */
type Person = { phone: unknown; email: unknown }

/**
 * The people in one audience, oldest first, so a portion ("batch 2", "the
 * second 10%") is the same people every time and new people join at the end.
 * Election voters can be narrowed to some elections, event voters and
 * nominees to some events, uploaded contacts to some groups; signed-up users
 * are never narrowed.
 */
export async function audiencePeople(audience: CampaignAudience, targets: CampaignTargets = ALL): Promise<Person[]> {
  const inElections = targets.electionIds.length ? inArray(voters.electionId, targets.electionIds) : undefined
  const inEvents = targets.eventIds.length ? inArray(categories.eventId, targets.eventIds) : undefined
  const inGroups = targets.contactGroupIds.length ? inArray(campaignContacts.groupId, targets.contactGroupIds) : undefined
  switch (audience) {
    case 'users':
      // By sign-up date.
      return db.select({ phone: user.phone, email: user.email }).from(user)
        .where(or(isNull(user.banned), eq(user.banned, false)))
        .orderBy(asc(user.createdAt), asc(user.id))
    case 'election_voters':
      // Voter ids are time-ordered (uuid v7): by when they were added.
      return db.select({ phone: voters.phoneNumber, email: voters.email }).from(voters).where(inElections).orderBy(asc(voters.id))
    case 'event_voters': {
      // Paid votes only: each paying phone once, by its first payment.
      const first = min(eventTransactions.createdAt)
      const base = db.select({ phone: eventTransactions.payPhone, first }).from(eventTransactions)
      const rows = inEvents
        ? await base
          .innerJoin(contestants, eq(contestants.id, eventTransactions.contestantId))
          .innerJoin(categories, eq(categories.id, contestants.categoryId))
          .where(and(eq(eventTransactions.payStatus, true), isNotNull(eventTransactions.payPhone), inEvents))
          .groupBy(eventTransactions.payPhone).orderBy(asc(first), asc(eventTransactions.payPhone))
        : await base
          .where(and(eq(eventTransactions.payStatus, true), isNotNull(eventTransactions.payPhone)))
          .groupBy(eventTransactions.payPhone).orderBy(asc(first), asc(eventTransactions.payPhone))
      return rows.map((r) => ({ phone: r.phone, email: null }))
    }
    case 'nominees': {
      const rows = inEvents
        ? await db.select({ phone: contestants.phone }).from(contestants)
          .innerJoin(categories, eq(categories.id, contestants.categoryId))
          .where(and(isNotNull(contestants.phone), inEvents))
          .orderBy(asc(contestants.createdAt), asc(contestants.id))
        : await db.select({ phone: contestants.phone }).from(contestants).where(isNotNull(contestants.phone))
          .orderBy(asc(contestants.createdAt), asc(contestants.id))
      return rows.map((r) => ({ phone: r.phone, email: null }))
    }
    case 'contacts':
      // By upload order.
      return db.select({ phone: campaignContacts.phone, email: campaignContacts.email }).from(campaignContacts).where(inGroups)
        .orderBy(asc(campaignContacts.createdAt), asc(campaignContacts.id))
  }
}

const normalize = (channel: CampaignChannel, v: unknown) => (channel === 'email' ? normalizeEmail(v) : normalizePhone(v))

async function optedOut(channel: CampaignChannel): Promise<Set<string>> {
  const rows = await db.select({ a: marketingOptOuts.address }).from(marketingOptOuts).where(eq(marketingOptOuts.channel, channel))
  return new Set(rows.map((r) => r.a))
}

export type CampaignAddresses = Record<CampaignChannel, string[]>
export type CampaignReach = CampaignAddresses & {
  optedOut: number
  /** People in each audience before the portion (what batches are counted on). */
  people: Partial<Record<CampaignAudience, number>>
}

/**
 * Every distinct, valid address the campaign reaches on each channel, with
 * people who opted out left out. Each audience is cut to its portion first;
 * an address in several audiences appears once.
 */
export async function campaignAddresses(
  audiences: CampaignAudience[], channels: CampaignChannel[], targets: CampaignTargets = ALL, portions: CampaignPortions = {},
): Promise<CampaignReach> {
  const out: CampaignAddresses = { sms: [], email: [] }
  const people: CampaignReach['people'] = {}
  const chosen: Partial<Record<CampaignAudience, Person[]>> = {}
  for (const audience of audiences) {
    const all = await audiencePeople(audience, targets)
    people[audience] = all.length
    chosen[audience] = takePortion(all, portions[audience])
  }
  let skipped = 0
  for (const channel of channels) {
    const blocked = await optedOut(channel)
    const seen = new Set<string>()
    for (const audience of audiences) {
      if (!AUDIENCE_CHANNELS[audience].includes(channel)) continue
      for (const person of chosen[audience] ?? []) {
        const a = normalize(channel, channel === 'email' ? person.email : person.phone)
        if (!a || seen.has(a)) continue
        seen.add(a)
        if (blocked.has(a)) skipped++
        else out[channel].push(a)
      }
    }
  }
  return { ...out, optedOut: skipped, people }
}

/** Reach per audience and channel, for the composer (after de-duplication within each audience). */
export async function audienceSizes(): Promise<Record<CampaignAudience, Partial<Record<CampaignChannel, number>>>> {
  const sizes = {} as Record<CampaignAudience, Partial<Record<CampaignChannel, number>>>
  const blocked = { sms: await optedOut('sms'), email: await optedOut('email') }
  for (const audience of Object.keys(AUDIENCE_CHANNELS) as CampaignAudience[]) {
    sizes[audience] = {}
    const all = await audiencePeople(audience)
    for (const channel of AUDIENCE_CHANNELS[audience]) {
      const set = new Set<string>()
      for (const p of all) {
        const a = normalize(channel, channel === 'email' ? p.email : p.phone)
        if (a && !blocked[channel].has(a)) set.add(a)
      }
      sizes[audience][channel] = set.size
    }
  }
  return sizes
}
