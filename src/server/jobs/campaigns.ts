import { Queue, Worker, type Job } from 'bullmq'
import { and, eq, inArray, lt, sql } from 'drizzle-orm'
import { db } from '../../db'
import { campaignRecipients, campaigns } from '../../db/schema'
import { toSmsRecipient } from '#/lib/phone'
import { sendSmsMessage } from '../sms-gateway'
import { campaignEmailHtml, sendEmail } from '../email'
import { unsubscribeUrl } from '../campaigns/opt-out'
import { connection } from './connection'

// Marketing campaigns, one BullMQ job per recipient, on two queues so each
// channel has its own pace:
//   * SMS ~10 a second (on top of the other SMS queues)
//   * email 1 every 2 seconds: Gmail SMTP allows only ~500 (personal) to
//     ~2,000 (Workspace) messages a day, and sending in a burst gets the
//     account throttled. Failures are recorded per recipient.
// Like bulk SMS: job data is the recipient row id only, a row is claimed
// (pending -> sending) before sending so a re-run never sends twice, and a
// cancelled campaign's pending rows are skipped.

type CampaignJob = { recipientId: string }
type Channel = 'sms' | 'email'

const QUEUES: Record<Channel, string> = { sms: 'heravote-campaign-sms', email: 'heravote-campaign-email' }
const LIMITS: Record<Channel, { max: number; duration: number }> = { sms: { max: 2, duration: 200 }, email: { max: 1, duration: 2000 } }
/** A campaign with no progress for this long is settled as it stands. */
export const CAMPAIGN_STALE_MS = 60 * 60 * 1000

const queues: Partial<Record<Channel, Queue<CampaignJob>>> = {}
const getQueue = (c: Channel) => (queues[c] ??= new Queue<CampaignJob>(QUEUES[c], { connection: connection() }))

/**
 * Who campaign emails come from: CAMPAIGN_FROM_ADDRESS (default
 * marketing@heravote.com), with replies going back to the same address.
 * Through Gmail SMTP the address must be added to the Gmail account under
 * Settings > Accounts > "Send mail as", or Gmail swaps in the account's own.
 */
export const campaignSender = () => ({
  name: process.env.CAMPAIGN_FROM_NAME?.trim() || 'Heravote',
  address: process.env.CAMPAIGN_FROM_ADDRESS?.trim() || 'marketing@heravote.com',
})

export const siteBaseUrl = () => (process.env.BETTER_AUTH_URL || process.env.VITE_BASE_URL || 'https://www.heravote.com').replace(/\/+$/, '')

/** Queues every pending recipient of a campaign. */
export async function enqueueCampaign(campaignId: string): Promise<void> {
  ensureCampaignWorkers()
  const rows = await db
    .select({ id: campaignRecipients.id, channel: campaignRecipients.channel })
    .from(campaignRecipients)
    .where(and(eq(campaignRecipients.campaignId, campaignId), eq(campaignRecipients.status, 'pending')))
  for (const channel of ['sms', 'email'] as const) {
    const ids = rows.filter((r) => r.channel === channel).map((r) => r.id)
    for (let i = 0; i < ids.length; i += 1000) {
      await getQueue(channel).addBulk(
        ids.slice(i, i + 1000).map((id) => ({
          name: 'send',
          data: { recipientId: id },
          opts: { jobId: id, attempts: 3, backoff: { type: 'exponential', delay: 5000 }, removeOnComplete: 1000, removeOnFail: 1000 },
        })),
      )
    }
  }
}

/** Marks a campaign done once every recipient has an outcome. Safe to call repeatedly. */
export async function finishCampaignIfComplete(campaignId: string): Promise<void> {
  await db
    .update(campaigns)
    .set({ status: sql`case when ${campaigns.sent} = 0 and ${campaigns.failed} > 0 then 'failed' else 'done' end`, completedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.status, 'sending'), sql`${campaigns.sent} + ${campaigns.failed} + ${campaigns.skipped} >= ${campaigns.recipients}`))
}

async function count(campaignId: string, outcome: 'sent' | 'failed' | 'skipped') {
  const col = campaigns[outcome]
  await db.update(campaigns).set({ [outcome]: sql`${col} + 1`, updatedAt: new Date() }).where(eq(campaigns.id, campaignId))
  await finishCampaignIfComplete(campaignId)
}

async function processRecipient(job: Job<CampaignJob>): Promise<void> {
  const [r] = await db
    .update(campaignRecipients)
    .set({ status: 'sending' })
    .where(and(eq(campaignRecipients.id, job.data.recipientId), eq(campaignRecipients.status, 'pending')))
    .returning({ campaignId: campaignRecipients.campaignId, channel: campaignRecipients.channel, address: campaignRecipients.address })
  if (!r) return
  const [c] = await db
    .select({ status: campaigns.status, smsMessage: campaigns.smsMessage, emailSubject: campaigns.emailSubject, emailBody: campaigns.emailBody })
    .from(campaigns)
    .where(eq(campaigns.id, r.campaignId))
  if (!c) return // campaign deleted
  if (c.status !== 'sending') {
    // Cancelled after this job was queued.
    await db.update(campaignRecipients).set({ status: 'skipped' }).where(eq(campaignRecipients.id, job.data.recipientId))
    await db.update(campaigns).set({ skipped: sql`${campaigns.skipped} + 1` }).where(eq(campaigns.id, r.campaignId))
    return
  }

  // From here on, never throw: a retry would skip this address (already claimed).
  let error: string | null = null
  try {
    if (r.channel === 'sms') {
      const result = await sendSmsMessage(toSmsRecipient(r.address), c.smsMessage ?? '')
      if (!result.ok) error = result.error ?? 'The gateway did not accept the message.'
    } else {
      const link = unsubscribeUrl(siteBaseUrl(), 'email', r.address)
      await sendEmail({
        to: r.address,
        subject: c.emailSubject ?? '',
        html: campaignEmailHtml({ subject: c.emailSubject ?? '', body: c.emailBody ?? '', unsubscribeUrl: link }),
        from: campaignSender(),
        replyTo: campaignSender().address,
        // One-click unsubscribe from the mail app itself (Gmail / Yahoo bulk-sender rules).
        headers: {
          'List-Unsubscribe': `<${link.replace('/unsubscribe?', '/api/unsubscribe?')}>`,
          'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        },
      })
    }
  } catch (err: any) {
    error = err?.message ?? 'Sending failed.'
  }
  try {
    await db
      .update(campaignRecipients)
      .set({ status: error ? 'failed' : 'sent', error: error?.slice(0, 300) ?? null, sentAt: error ? null : new Date() })
      .where(eq(campaignRecipients.id, job.data.recipientId))
    await count(r.campaignId, error ? 'failed' : 'sent')
  } catch (err: any) {
    console.error('[CAMPAIGN] could not record an outcome:', err?.message)
  }
}

/** Stops a campaign: everything not yet sent is skipped. */
export async function cancelCampaign(campaignId: string): Promise<boolean> {
  const [c] = await db
    .update(campaigns)
    .set({ status: 'cancelled', updatedAt: new Date(), completedAt: new Date() })
    .where(and(eq(campaigns.id, campaignId), eq(campaigns.status, 'sending')))
    .returning({ id: campaigns.id })
  if (!c) return false
  const skipped = await db
    .update(campaignRecipients)
    .set({ status: 'skipped' })
    .where(and(eq(campaignRecipients.campaignId, campaignId), eq(campaignRecipients.status, 'pending')))
    .returning({ id: campaignRecipients.id })
  await db.update(campaigns).set({ skipped: sql`${campaigns.skipped} + ${skipped.length}` }).where(eq(campaigns.id, campaignId))
  return true
}

/**
 * Campaigns with no progress for an hour (jobs lost with Redis, a crash):
 * never-sent recipients are failed; ones cut off mid-send count as sent.
 */
export async function settleStaleCampaigns(): Promise<void> {
  const stale = await db
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.status, 'sending'), lt(campaigns.updatedAt, new Date(Date.now() - CAMPAIGN_STALE_MS))))
  for (const { id } of stale) {
    const marked = await db
      .update(campaignRecipients)
      .set({
        status: sql`case when ${campaignRecipients.status} = 'pending' then 'failed' else 'sent' end`,
        error: sql`case when ${campaignRecipients.status} = 'pending' then 'Not sent: the send was interrupted' else ${campaignRecipients.error} end`,
      })
      .where(and(eq(campaignRecipients.campaignId, id), inArray(campaignRecipients.status, ['pending', 'sending'])))
      .returning({ status: campaignRecipients.status })
    const failed = marked.filter((m) => m.status === 'failed').length
    await db
      .update(campaigns)
      .set({ sent: sql`${campaigns.sent} + ${marked.length - failed}`, failed: sql`${campaigns.failed} + ${failed}`, updatedAt: new Date() })
      .where(eq(campaigns.id, id))
    await finishCampaignIfComplete(id)
  }
}

const WORKER_KEY = Symbol.for('heravote.campaignWorkers')
const registry = globalThis as unknown as { [WORKER_KEY]?: Worker<CampaignJob>[] | null }

/** Starts this process's campaign workers (idempotent); see plugins/jobs.ts. */
export function ensureCampaignWorkers(): void {
  if (registry[WORKER_KEY] || process.env.HERAVOTE_DISABLE_WORKERS === '1') return
  registry[WORKER_KEY] = (['sms', 'email'] as const).map((channel) => {
    const worker = new Worker<CampaignJob>(QUEUES[channel], processRecipient, {
      connection: connection(),
      concurrency: channel === 'sms' ? 10 : 1,
      limiter: LIMITS[channel],
    })
    worker.on('error', (err) => console.error(`[CAMPAIGN ${channel}] worker error:`, err?.message))
    return worker
  })
}

export async function closeCampaignWorkers(): Promise<void> {
  const ws = registry[WORKER_KEY] ?? []
  registry[WORKER_KEY] = null
  await Promise.allSettled([...ws.map((w) => w.close()), ...Object.values(queues).map((q) => q?.close())])
  for (const k of Object.keys(queues) as Channel[]) delete queues[k]
}
