import { createServerFn } from '@tanstack/react-start'
import { desc, eq, sql } from 'drizzle-orm'
import { authMiddleware } from '#/middleware/authMiddleware'
import { arcjetMiddleware, arcjetVoterLookupMiddleware } from '#/middleware/arcjetMiddleware'
import { db } from '../db'
import { campaignRecipients, campaigns } from '../db/schema'
import { assertSuperAdmin } from './access-control'
import { normalizePhone, toSmsRecipient, maskPhone } from '#/lib/phone'
import {
  asAudiences, asChannels, campaignProblem, campaignSmsText, MAX_CAMPAIGN_RECIPIENTS, normalizeEmail, shortHost,
} from '#/lib/campaigns'
import { smsLength } from '#/lib/bulk-sms'
import { sendSmsMessage, smsAvailable } from './sms-gateway'
import { campaignEmailHtml, sendEmail } from './email'
import { audienceSizes, campaignAddresses } from './campaigns/audience'
import { optOut, readOptOutToken } from './campaigns/opt-out'
import { cancelCampaign, enqueueCampaign, settleStaleCampaigns, siteBaseUrl } from './jobs/campaigns'

// Marketing campaigns: a super admin sends an SMS and/or email to signed-up
// users, election voters, event voters and nominees. Everyone can opt out;
// opted-out addresses are always left out.

const emailAvailable = () => Boolean(process.env.GMAIL_USER?.trim() && process.env.GMAIL_APP_PASSWORD?.trim())

const draftFrom = (data: any) => ({
  name: String(data?.name ?? '').trim().slice(0, 120),
  channels: asChannels(data?.channels),
  audiences: asAudiences(data?.audiences),
  smsMessage: String(data?.smsMessage ?? ''),
  emailSubject: String(data?.emailSubject ?? '').trim(),
  emailBody: String(data?.emailBody ?? ''),
})

/** Recent campaigns with their progress, plus what the composer needs. */
export const getCampaignsFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context }: any) => {
    assertSuperAdmin(context?.user)
    await settleStaleCampaigns()
    const rows = await db
      .select({
        id: campaigns.id, name: campaigns.name, channels: campaigns.channels, audiences: campaigns.audiences,
        smsMessage: campaigns.smsMessage, emailSubject: campaigns.emailSubject, status: campaigns.status,
        recipients: campaigns.recipients, sent: campaigns.sent, failed: campaigns.failed, skipped: campaigns.skipped,
        createdAt: campaigns.createdAt, completedAt: campaigns.completedAt,
        smsCount: sql<number>`(select count(*)::int from ${campaignRecipients} r where r.campaign_id = ${campaigns.id} and r.channel = 'sms')`,
        emailCount: sql<number>`(select count(*)::int from ${campaignRecipients} r where r.campaign_id = ${campaigns.id} and r.channel = 'email')`,
      })
      .from(campaigns)
      .orderBy(desc(campaigns.createdAt))
      .limit(50)
    return {
      campaigns: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), completedAt: r.completedAt?.toISOString() ?? null })),
      smsAvailable: smsAvailable(),
      emailAvailable: emailAvailable(),
      siteHost: shortHost(siteBaseUrl()),
    }
  })

/** How many phones / emails each audience reaches (opted-out ones excluded). */
export const getCampaignAudienceFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context }: any) => {
    assertSuperAdmin(context?.user)
    return audienceSizes()
  })

/** The exact recipient count for a selection (after merging audiences). */
export const quoteCampaignFn = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user)
    const channels = asChannels(data?.channels)
    const audiences = asAudiences(data?.audiences)
    const a = await campaignAddresses(audiences, channels)
    return { sms: a.sms.length, email: a.email.length, optedOut: a.optedOut }
  })

/** Saves the campaign and starts sending it. */
export const sendCampaignFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin = assertSuperAdmin(context?.user)
    const draft = draftFrom(data)
    const host = shortHost(siteBaseUrl())
    const problem = campaignProblem(draft, host)
    if (problem) throw new Error(problem)
    if (draft.channels.includes('sms') && !smsAvailable()) throw new Error("SMS isn't set up on this server yet.")
    if (draft.channels.includes('email') && !emailAvailable()) throw new Error("Email isn't set up on this server yet (GMAIL_USER / GMAIL_APP_PASSWORD).")

    const addresses = await campaignAddresses(draft.audiences, draft.channels)
    const total = addresses.sms.length + addresses.email.length
    if (total === 0) throw new Error('Nobody to send to: those audiences have no phones or emails on the chosen channels.')
    for (const c of draft.channels) {
      if (addresses[c].length > MAX_CAMPAIGN_RECIPIENTS) {
        throw new Error(`That's ${addresses[c].length.toLocaleString()} ${c === 'sms' ? 'phones' : 'emails'}; one campaign can reach at most ${MAX_CAMPAIGN_RECIPIENTS.toLocaleString()}. Choose fewer audiences.`)
      }
    }

    const campaignId = await db.transaction(async (tx) => {
      const [c] = await tx
        .insert(campaigns)
        .values({
          name: draft.name,
          channels: draft.channels,
          audiences: draft.audiences,
          // Stored exactly as sent: plain text with the opt-out line.
          smsMessage: draft.channels.includes('sms') ? campaignSmsText(draft.smsMessage, host) : null,
          emailSubject: draft.channels.includes('email') ? draft.emailSubject : null,
          emailBody: draft.channels.includes('email') ? draft.emailBody.trim() : null,
          recipients: total,
          createdBy: admin.id,
        })
        .returning({ id: campaigns.id })
      for (const channel of draft.channels) {
        const list = addresses[channel]
        for (let i = 0; i < list.length; i += 2000) {
          await tx.insert(campaignRecipients).values(list.slice(i, i + 2000).map((address) => ({ campaignId: c.id, channel, address })))
        }
      }
      return c.id
    })

    try {
      await enqueueCampaign(campaignId)
    } catch (err: any) {
      console.error('[CAMPAIGN] could not queue', campaignId, err?.message)
      await cancelCampaign(campaignId)
      await db.update(campaigns).set({ status: 'failed' }).where(eq(campaigns.id, campaignId))
      throw new Error("The campaign couldn't be queued (the message queue is unavailable). Nothing was sent; please try again.")
    }
    return {
      id: campaignId,
      name: draft.name,
      sms: addresses.sms.length,
      email: addresses.email.length,
      smsPages: draft.channels.includes('sms') ? smsLength(campaignSmsText(draft.smsMessage, host)).segments : 0,
    }
  })

/** Sends the campaign to the admin's own phone and/or email first, to check how it looks. */
export const sendCampaignTestFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user)
    const draft = draftFrom(data)
    const host = shortHost(siteBaseUrl())
    const sent: string[] = []
    if (draft.channels.includes('sms')) {
      const phone = normalizePhone(data?.testPhone)
      if (!phone) throw new Error('Enter your phone number for the test, e.g. 0241234567.')
      if (!draft.smsMessage.trim()) throw new Error('Write the SMS message first.')
      const r = await sendSmsMessage(toSmsRecipient(phone), campaignSmsText(draft.smsMessage, host))
      if (!r.ok) throw new Error(r.error ?? 'The SMS gateway did not accept the test.')
      sent.push(maskPhone(phone))
    }
    if (draft.channels.includes('email')) {
      const email = normalizeEmail(data?.testEmail)
      if (!email) throw new Error('Enter your email address for the test.')
      if (!draft.emailSubject || !draft.emailBody.trim()) throw new Error('Write the email subject and message first.')
      await sendEmail({
        to: email,
        subject: `[Test] ${draft.emailSubject}`,
        html: campaignEmailHtml({ subject: draft.emailSubject, body: draft.emailBody, unsubscribeUrl: `${siteBaseUrl()}/unsubscribe` }),
      })
      sent.push(email)
    }
    if (!sent.length) throw new Error('Choose SMS, email or both.')
    return { sentTo: sent }
  })

export const cancelCampaignFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user)
    const ok = await cancelCampaign(String(data?.campaignId ?? ''))
    if (!ok) throw new Error('That campaign has already finished.')
    return { ok: true, campaignId: String(data?.campaignId) }
  })

// ---------------------------------------------------------------------------
// Public: opting out
// ---------------------------------------------------------------------------

const maskEmail = (e: string) => {
  const [local, domain] = e.split('@')
  return `${local.slice(0, 2)}${'•'.repeat(Math.max(1, Math.min(local.length - 2, 6)))}@${domain}`
}

/** What an unsubscribe link is for (masked), without changing anything. */
export const readUnsubscribeLinkFn = createServerFn({ method: 'GET' })
  .middleware([arcjetVoterLookupMiddleware])
  .handler(async ({ data }: any) => {
    const t = readOptOutToken(data?.t)
    if (!t) return { valid: false as const }
    return { valid: true as const, channel: t.channel, shown: t.channel === 'email' ? maskEmail(t.address) : maskPhone(t.address) }
  })

/** Unsubscribes the address in a signed link. */
export const unsubscribeByLinkFn = createServerFn({ method: 'POST' })
  .middleware([arcjetVoterLookupMiddleware])
  .handler(async ({ data }: any) => {
    const t = readOptOutToken(data?.t)
    if (!t) throw new Error("That unsubscribe link isn't valid. Use the link in the latest message.")
    await optOut(t.channel, t.address)
    return { ok: true }
  })

/** /stop: opts a phone number out of campaign SMS. */
export const stopSmsFn = createServerFn({ method: 'POST' })
  .middleware([arcjetVoterLookupMiddleware])
  .handler(async ({ data }: any) => {
    const phone = normalizePhone(data?.phone)
    if (!phone) throw new Error('Enter your phone number, e.g. 0241234567.')
    await optOut('sms', phone)
    return { ok: true, shown: maskPhone(phone) }
  })
