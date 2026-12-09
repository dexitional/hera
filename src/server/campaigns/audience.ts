import { and, eq, inArray, isNotNull, or, isNull } from 'drizzle-orm'
import { db } from '../../db'
import { categories, contestants, eventTransactions, marketingOptOuts, user, voters } from '../../db/schema'
import { normalizePhone } from '#/lib/phone'
import {
  AUDIENCE_CHANNELS, normalizeEmail, type CampaignAudience, type CampaignChannel, type CampaignTargets,
} from '#/lib/campaigns'

// Who a campaign reaches. Server only.

const ALL: CampaignTargets = { electionIds: [], eventIds: [] }

/**
 * Raw addresses of one audience on one channel (not yet normalised). Election
 * voters can be narrowed to some elections, event voters and nominees to some
 * events; signed-up users are never narrowed.
 */
async function rawAddresses(audience: CampaignAudience, channel: CampaignChannel, targets: CampaignTargets = ALL): Promise<unknown[]> {
  const inElections = targets.electionIds.length ? inArray(voters.electionId, targets.electionIds) : undefined
  const inEvents = targets.eventIds.length ? inArray(categories.eventId, targets.eventIds) : undefined
  if (!AUDIENCE_CHANNELS[audience].includes(channel)) return []
  switch (audience) {
    case 'users': {
      const active = or(isNull(user.banned), eq(user.banned, false))
      const rows = channel === 'email'
        ? await db.selectDistinct({ a: user.email }).from(user).where(active)
        : await db.selectDistinct({ a: user.phone }).from(user).where(and(active, isNotNull(user.phone)))
      return rows.map((r) => r.a)
    }
    case 'election_voters': {
      const rows = channel === 'email'
        ? await db.selectDistinct({ a: voters.email }).from(voters).where(inElections)
        : await db.selectDistinct({ a: voters.phoneNumber }).from(voters).where(inElections)
      return rows.map((r) => r.a)
    }
    case 'event_voters': {
      // Paid votes only: the phone the voter paid (or dialled) with.
      const rows = inEvents
        ? await db
          .selectDistinct({ a: eventTransactions.payPhone })
          .from(eventTransactions)
          .innerJoin(contestants, eq(contestants.id, eventTransactions.contestantId))
          .innerJoin(categories, eq(categories.id, contestants.categoryId))
          .where(and(eq(eventTransactions.payStatus, true), inEvents))
        : await db.selectDistinct({ a: eventTransactions.payPhone }).from(eventTransactions).where(eq(eventTransactions.payStatus, true))
      return rows.map((r) => r.a)
    }
    case 'nominees': {
      const rows = inEvents
        ? await db
          .selectDistinct({ a: contestants.phone })
          .from(contestants)
          .innerJoin(categories, eq(categories.id, contestants.categoryId))
          .where(and(isNotNull(contestants.phone), inEvents))
        : await db.selectDistinct({ a: contestants.phone }).from(contestants).where(isNotNull(contestants.phone))
      return rows.map((r) => r.a)
    }
  }
}

const normalize = (channel: CampaignChannel, v: unknown) => (channel === 'email' ? normalizeEmail(v) : normalizePhone(v))

async function optedOut(channel: CampaignChannel): Promise<Set<string>> {
  const rows = await db.select({ a: marketingOptOuts.address }).from(marketingOptOuts).where(eq(marketingOptOuts.channel, channel))
  return new Set(rows.map((r) => r.a))
}

export type CampaignAddresses = Record<CampaignChannel, string[]>

/**
 * Every distinct, valid address the campaign reaches on each channel, with
 * people who opted out left out. An address in several audiences appears once.
 */
export async function campaignAddresses(audiences: CampaignAudience[], channels: CampaignChannel[], targets: CampaignTargets = ALL): Promise<CampaignAddresses & { optedOut: number }> {
  const out: CampaignAddresses = { sms: [], email: [] }
  let skipped = 0
  for (const channel of channels) {
    const blocked = await optedOut(channel)
    const seen = new Set<string>()
    for (const audience of audiences) {
      for (const raw of await rawAddresses(audience, channel, targets)) {
        const a = normalize(channel, raw)
        if (!a || seen.has(a)) continue
        seen.add(a)
        if (blocked.has(a)) skipped++
        else out[channel].push(a)
      }
    }
  }
  return { ...out, optedOut: skipped }
}

/** Reach per audience and channel, for the composer (after de-duplication within each audience). */
export async function audienceSizes(): Promise<Record<CampaignAudience, Partial<Record<CampaignChannel, number>>>> {
  const sizes = {} as Record<CampaignAudience, Partial<Record<CampaignChannel, number>>>
  const blocked = { sms: await optedOut('sms'), email: await optedOut('email') }
  for (const audience of Object.keys(AUDIENCE_CHANNELS) as CampaignAudience[]) {
    sizes[audience] = {}
    for (const channel of AUDIENCE_CHANNELS[audience]) {
      const set = new Set<string>()
      for (const raw of await rawAddresses(audience, channel)) {
        const a = normalize(channel, raw)
        if (a && !blocked[channel].has(a)) set.add(a)
      }
      sizes[audience][channel] = set.size
    }
  }
  return sizes
}
