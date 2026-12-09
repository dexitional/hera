import { and, eq, inArray } from 'drizzle-orm'
import { db } from '../../db'
import { smsBroadcastRecipients, smsBroadcasts, smsContactGroups } from '../../db/schema'
import { formatCredits, MAX_SMS_RECIPIENTS, smsCredits, smsLength, smsMessageProblem, toPlainSms } from '#/lib/bulk-sms'
import { smsAvailable } from '../sms-gateway'
import { changeBalance, phonesForGroups } from './core'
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

export type SmsQuote = { recipients: number; segments: number; credits: number; encoding: 'GSM' | 'Unicode' }

export async function quote(eventId: string, groups: { id: string; source: string }[], message: string): Promise<SmsQuote & { phones: string[] }> {
  const phones = await phonesForGroups(eventId, groups)
  // Quoted as it will be sent: plain text.
  const len = smsLength(toPlainSms(message))
  return { phones, recipients: phones.length, segments: len.segments, credits: smsCredits(len.segments, phones.length), encoding: len.encoding }
}

/** Takes the credits and queues the message. Returns the new broadcast's id and the quote. */
export async function sendBroadcast(eventId: string, sender: Sender, groups: { id: string; name: string; source: string }[], rawMessage: string) {
  // Stored, charged and sent as plain text, so the credits match what goes out.
  const message = toPlainSms(rawMessage)
  const problem = smsMessageProblem(message)
  if (problem) throw new Error(problem)
  if (!smsAvailable()) throw new Error("SMS isn't set up on this server yet. Please contact the platform admin.")

  const q = await quote(eventId, groups, message)
  if (q.recipients === 0) throw new Error('Those groups have no phone numbers yet.')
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
  return { id: broadcastId, recipients: q.recipients, segments: q.segments, credits: q.credits }
}
