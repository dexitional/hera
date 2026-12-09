import { and, eq, inArray } from 'drizzle-orm'
import { db } from '../../db'
import { smsBroadcastRecipients, smsBroadcasts, smsContactGroups } from '../../db/schema'
import { formatCredits, MAX_SMS_RECIPIENTS, smsCredits, smsLength, smsMessageProblem, toPlainSms } from '#/lib/bulk-sms'
import { asPortionMap, portionProblem, type AudiencePortion } from '#/lib/campaigns'
import { smsAvailable } from '../sms-gateway'
import { changeBalance, phonesForGroups } from './core'
import { normalizePhone } from '#/lib/phone'
import { enqueueBroadcast, finishBroadcastIfComplete } from '../jobs/bulk-sms'

// Quoting and queueing a bulk SMS. Server only.

export type Sender =
  | { type: 'organiser'; userId: string; accountId: string }
  | { type: 'nominee'; contestantId: string; accountId: string }

/**
 * The groups a sender picked, checked against the event (and, for nominees,
 * the organiser's approval). Throws when any is missing or not allowed.
 */
export async function pickGroups(eventId: string, groupIds: unknown, nominee: boolean) {
  const ids = Array.isArray(groupIds) ? [...new Set(groupIds.filter((g): g is string => typeof g === 'string'))].slice(0, 50) : []
  if (!ids.length) throw new Error('Choose at least one contact group.')
  const rows = await db
    .select({ id: smsContactGroups.id, name: smsContactGroups.name, source: smsContactGroups.source, nomineesCanSend: smsContactGroups.nomineesCanSend })
    .from(smsContactGroups)
    .where(and(eq(smsContactGroups.eventId, eventId), inArray(smsContactGroups.id, ids)))
  if (rows.length !== ids.length || (nominee && rows.some((r) => !r.nomineesCanSend))) {
    throw new Error(nominee ? 'One of those groups is no longer available to you. Refresh the page and try again.' : "One of those groups was removed. Refresh the page and try again.")
  }
  return rows
}

/**
 * `people`: each chosen group's size before its portion (what batches are
 * counted on). `copyTo`: the sender's own phone when it was added (nominees
 * always get a copy of their message), masked.
 */
export type SmsQuote = { recipients: number; segments: number; credits: number; encoding: 'GSM' | 'Unicode'; people: Record<string, number>; groupRecipients: number; copyTo: string | null }

/** The portions sent for the chosen groups (anything else dropped). */
export const groupPortions = (raw: unknown, groups: { id: string }[]) => asPortionMap(raw, groups.map((g) => g.id))

/** Why the chosen portions can't be sent, or null. */
export function portionsProblem(groups: { id: string; name: string }[], portions: Record<string, AudiencePortion>): string | null {
  for (const g of groups) {
    const problem = portionProblem(portions[g.id], `"${g.name}"`)
    if (problem) return problem
  }
  return null
}

export async function quote(
  eventId: string, groups: { id: string; source: string }[], message: string,
  portions: Record<string, AudiencePortion> = {}, alsoTo?: string | null,
): Promise<SmsQuote & { phones: string[] }> {
  const { phones: groupPhones, people } = await phonesForGroups(eventId, groups, portions)
  // The sender's own phone (a nominee's copy), once, and charged like any other.
  const own = normalizePhone(alsoTo)
  const phones = own && !groupPhones.includes(own) ? [...groupPhones, own] : groupPhones
  // Quoted as it will be sent: plain text.
  const len = smsLength(toPlainSms(message))
  return {
    phones, people, recipients: phones.length, groupRecipients: groupPhones.length,
    copyTo: own ? `${own.slice(0, 3)}••••${own.slice(-3)}` : null,
    segments: len.segments, credits: smsCredits(len.segments, phones.length), encoding: len.encoding,
  }
}

/** Takes the credits and queues the message. Returns the new broadcast's id and the quote. */
export async function sendBroadcast(
  eventId: string, sender: Sender, groups: { id: string; name: string; source: string }[], rawMessage: string,
  portions: Record<string, AudiencePortion> = {}, alsoTo?: string | null,
) {
  // Stored, charged and sent as plain text, so the credits match what goes out.
  const message = toPlainSms(rawMessage)
  const problem = smsMessageProblem(message) ?? portionsProblem(groups, portions)
  if (problem) throw new Error(problem)
  if (!smsAvailable()) throw new Error("SMS isn't set up on this server yet. Please contact the platform admin.")

  const q = await quote(eventId, groups, message, portions, alsoTo)
  if (q.groupRecipients === 0) throw new Error(Object.keys(portions).length ? 'Nobody in that part of the groups has a phone number.' : 'Those groups have no phone numbers yet.')
  if (q.recipients > MAX_SMS_RECIPIENTS) throw new Error(`That's ${q.recipients.toLocaleString()} phones; one message can go to at most ${MAX_SMS_RECIPIENTS.toLocaleString()}. Choose fewer groups.`)

  const broadcastId = await db.transaction(async (tx) => {
    const [b] = await tx
      .insert(smsBroadcasts)
      .values({
        eventId,
        accountId: sender.accountId,
        senderType: sender.type,
        userId: sender.type === 'organiser' ? sender.userId : null,
        contestantId: sender.type === 'nominee' ? sender.contestantId : null,
        groupNames: groups.map((g) => g.name),
        // Each portion with its group's name and size at sending, so "batch 2"
        // reads later as "people 501-1,000 of 2,340".
        portions: Object.fromEntries(groups.filter((g) => portions[g.id]).map((g) => [g.id, { ...portions[g.id], total: q.people[g.id] ?? 0, name: g.name }])),
        message,
        segments: q.segments,
        recipients: q.recipients,
        creditsCharged: q.credits,
      })
      .returning({ id: smsBroadcasts.id })
    const balance = await changeBalance(tx, sender.accountId, -q.credits, {
      kind: 'send',
      broadcastId: b.id,
      note: `${q.recipients.toLocaleString()} phone${q.recipients === 1 ? '' : 's'} × ${q.segments} page${q.segments === 1 ? '' : 's'}`,
      createdBy: sender.type === 'organiser' ? sender.userId : null,
    })
    if (balance === null) {
      throw new Error(`This message needs ${formatCredits(q.credits)} (${q.recipients.toLocaleString()} phones × ${q.segments} SMS page${q.segments === 1 ? '' : 's'}). Buy a bundle to top up, or send to fewer people.`)
    }
    for (let i = 0; i < q.phones.length; i += 2000) {
      await tx.insert(smsBroadcastRecipients).values(q.phones.slice(i, i + 2000).map((phone) => ({ broadcastId: b.id, phone })))
    }
    return b.id
  })

  try {
    await enqueueBroadcast(broadcastId)
  } catch (err: any) {
    // Couldn't queue (Redis down): fail it now and give the credits back.
    console.error('[BULK SMS] could not queue broadcast', broadcastId, err?.message)
    const failed = await db
      .update(smsBroadcastRecipients)
      .set({ status: 'failed', error: 'Not sent: the message queue was unavailable' })
      .where(and(eq(smsBroadcastRecipients.broadcastId, broadcastId), eq(smsBroadcastRecipients.status, 'pending')))
      .returning({ id: smsBroadcastRecipients.id })
    await db.update(smsBroadcasts).set({ failed: failed.length }).where(eq(smsBroadcasts.id, broadcastId))
    await finishBroadcastIfComplete(broadcastId)
    throw new Error("We couldn't start sending just now, and your credits were returned. Please try again in a few minutes.")
  }
  return { id: broadcastId, recipients: q.recipients, segments: q.segments, credits: q.credits, portions: Object.keys(portions).length, copyTo: q.copyTo }
}
