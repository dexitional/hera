import { Queue, Worker, type Job } from 'bullmq'
import { and, eq, inArray, lt, sql } from 'drizzle-orm'
import { db } from '../../db'
import { smsBroadcastRecipients, smsBroadcasts } from '../../db/schema'
import { toSmsRecipient } from '#/lib/phone'
import { sendSmsMessage } from '../sms-gateway'
import { changeBalance } from '../bulk-sms/core'
import { connection } from './connection'

// Bulk SMS from organisers and nominees, one BullMQ job per recipient.
//
//   * credits are taken when the message is queued (bulk-sms.ts); this
//     worker sends, counts, and at the end refunds the pages that failed
//   * job data is the recipient row's id only, so no phone numbers or
//     messages sit in Redis
//   * a recipient row is claimed (pending -> sending) before sending, so a
//     re-run job never texts the same phone twice; a send cut off by a crash
//     is left "sending" and settled by settleStaleBroadcasts
//   * gateway errors aren't retried (sendSmsMessage already retries network
//     errors and can fail over to another gateway)
//   * paced at ~15 SMS a second, on top of the election broadcasts' 25

type BulkSmsJob = { recipientId: string }

const QUEUE_NAME = 'heravote-bulk-sms'
const LIMITER = { max: 3, duration: 200 }
/** A broadcast with no progress for this long is settled as it stands. */
export const BROADCAST_STALE_MS = 30 * 60 * 1000

let queue: Queue<BulkSmsJob> | null = null
const getQueue = () => (queue ??= new Queue<BulkSmsJob>(QUEUE_NAME, { connection: connection() }))

/** Queues every pending recipient of a broadcast. */
export async function enqueueBroadcast(broadcastId: string): Promise<void> {
  ensureBulkSmsWorker()
  const rows = await db
    .select({ id: smsBroadcastRecipients.id })
    .from(smsBroadcastRecipients)
    .where(and(eq(smsBroadcastRecipients.broadcastId, broadcastId), eq(smsBroadcastRecipients.status, 'pending')))
  for (let i = 0; i < rows.length; i += 1000) {
    await getQueue().addBulk(
      rows.slice(i, i + 1000).map((r) => ({
        name: 'send',
        data: { recipientId: r.id },
        opts: { jobId: r.id, attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: 1000, removeOnFail: 1000 },
      })),
    )
  }
}

/**
 * Ends a broadcast once every recipient has an outcome: marks it done and
 * refunds the credits of the messages that failed. Safe to call repeatedly.
 */
export async function finishBroadcastIfComplete(broadcastId: string): Promise<void> {
  await db.transaction(async (tx) => {
    const [b] = await tx
      .update(smsBroadcasts)
      .set({ status: 'done', completedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(smsBroadcasts.id, broadcastId), eq(smsBroadcasts.status, 'sending'), sql`${smsBroadcasts.sent} + ${smsBroadcasts.failed} >= ${smsBroadcasts.recipients}`))
      .returning({ accountId: smsBroadcasts.accountId, failed: smsBroadcasts.failed, segments: smsBroadcasts.segments, sent: smsBroadcasts.sent })
    if (!b) return
    const refund = b.failed * b.segments
    if (refund > 0 && b.accountId) {
      await changeBalance(tx, b.accountId, refund, { kind: 'refund', broadcastId, note: `${b.failed} message${b.failed === 1 ? '' : 's'} not delivered to the network` })
      await tx.update(smsBroadcasts).set({ creditsRefunded: refund }).where(eq(smsBroadcasts.id, broadcastId))
    }
    if (b.sent === 0) await tx.update(smsBroadcasts).set({ status: 'failed' }).where(eq(smsBroadcasts.id, broadcastId))
  })
}

async function count(broadcastId: string, outcome: 'sent' | 'failed') {
  await db
    .update(smsBroadcasts)
    .set(outcome === 'sent' ? { sent: sql`${smsBroadcasts.sent} + 1`, updatedAt: new Date() } : { failed: sql`${smsBroadcasts.failed} + 1`, updatedAt: new Date() })
    .where(eq(smsBroadcasts.id, broadcastId))
  await finishBroadcastIfComplete(broadcastId)
}

async function processRecipient(job: Job<BulkSmsJob>): Promise<void> {
  // Claim the row: a re-run or duplicate job finds it already taken.
  const [r] = await db
    .update(smsBroadcastRecipients)
    .set({ status: 'sending' })
    .where(and(eq(smsBroadcastRecipients.id, job.data.recipientId), eq(smsBroadcastRecipients.status, 'pending')))
    .returning({ phone: smsBroadcastRecipients.phone, broadcastId: smsBroadcastRecipients.broadcastId })
  if (!r) return
  const [b] = await db.select({ message: smsBroadcasts.message }).from(smsBroadcasts).where(eq(smsBroadcasts.id, r.broadcastId))
  if (!b) return // broadcast deleted with its event

  // From here on, never throw: a retry would skip this phone (already claimed).
  let error: string | null = null
  try {
    const result = await sendSmsMessage(toSmsRecipient(r.phone), b.message)
    if (!result.ok) error = result.error ?? 'The gateway did not accept the message.'
  } catch (err: any) {
    error = err?.message ?? 'Sending failed.'
  }
  try {
    await db
      .update(smsBroadcastRecipients)
      .set({ status: error ? 'failed' : 'sent', error: error?.slice(0, 300) ?? null, sentAt: error ? null : new Date() })
      .where(eq(smsBroadcastRecipients.id, job.data.recipientId))
    await count(r.broadcastId, error ? 'failed' : 'sent')
  } catch (err: any) {
    // Left "sending"; settleStaleBroadcasts counts it as sent.
    console.error('[BULK SMS] could not record an outcome:', err?.message)
  }
}

/**
 * Broadcasts with no progress for 30 minutes (jobs lost with Redis, a crash
 * mid-send): recipients never sent are failed and refunded; ones cut off
 * mid-send are counted as sent, since the gateway may have taken them.
 */
export async function settleStaleBroadcasts(where: { eventId?: string; contestantId?: string }): Promise<void> {
  const stale = await db
    .select({ id: smsBroadcasts.id })
    .from(smsBroadcasts)
    .where(and(
      eq(smsBroadcasts.status, 'sending'),
      lt(smsBroadcasts.updatedAt, new Date(Date.now() - BROADCAST_STALE_MS)),
      where.eventId ? eq(smsBroadcasts.eventId, where.eventId) : undefined,
      where.contestantId ? eq(smsBroadcasts.contestantId, where.contestantId) : undefined,
    ))
  for (const { id } of stale) {
    const marked = await db
      .update(smsBroadcastRecipients)
      .set({ status: sql`case when ${smsBroadcastRecipients.status} = 'pending' then 'failed' else 'sent' end`, error: sql`case when ${smsBroadcastRecipients.status} = 'pending' then 'Not sent: the send was interrupted' else ${smsBroadcastRecipients.error} end` })
      .where(and(eq(smsBroadcastRecipients.broadcastId, id), inArray(smsBroadcastRecipients.status, ['pending', 'sending'])))
      .returning({ status: smsBroadcastRecipients.status })
    const failed = marked.filter((m) => m.status === 'failed').length
    const sent = marked.length - failed
    await db
      .update(smsBroadcasts)
      .set({ sent: sql`${smsBroadcasts.sent} + ${sent}`, failed: sql`${smsBroadcasts.failed} + ${failed}`, updatedAt: new Date() })
      .where(eq(smsBroadcasts.id, id))
    await finishBroadcastIfComplete(id)
  }
}

const WORKER_KEY = Symbol.for('heravote.bulkSmsWorker')
const registry = globalThis as unknown as { [WORKER_KEY]?: Worker<BulkSmsJob> | null }

/** Starts this process's bulk SMS worker (idempotent); see plugins/jobs.ts. */
export function ensureBulkSmsWorker(): void {
  if (registry[WORKER_KEY] || process.env.HERAVOTE_DISABLE_WORKERS === '1') return
  const worker = new Worker<BulkSmsJob>(QUEUE_NAME, processRecipient, {
    connection: connection(),
    concurrency: 15,
    limiter: LIMITER,
  })
  registry[WORKER_KEY] = worker
  worker.on('error', (err) => console.error('[BULK SMS] worker error:', err?.message))
}

export async function closeBulkSmsWorker(): Promise<void> {
  const w = registry[WORKER_KEY]
  registry[WORKER_KEY] = null
  await Promise.allSettled([w?.close(), queue?.close()])
  queue = null
}
