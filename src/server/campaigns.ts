import { createServerFn } from '@tanstack/react-start'
import { desc, eq, inArray, sql } from 'drizzle-orm'
import { authMiddleware } from '#/middleware/authMiddleware'
import { arcjetMiddleware, arcjetVoterLookupMiddleware } from '#/middleware/arcjetMiddleware'
import { db } from '../db'
import { campaignRecipients, campaigns, elections, events } from '../db/schema'
import { assertSuperAdmin } from './access-control'
import { normalizePhone, toSmsRecipient, maskPhone } from '#/lib/phone'
import {
  asAudiences, asChannels, campaignProblem, campaignSmsText, campaignTargets, MAX_CAMPAIGN_RECIPIENTS, normalizeEmail, shortHost,
} from '#/lib/campaigns'
import { smsLength } from '#/lib/bulk-sms'
import { sendSmsMessage, smsAvailable } from './sms-gateway'
import { campaignEmailHtml, sendEmail } from './email'
import { audienceSizes, campaignAddresses } from './campaigns/audience'
import { optOut, readOptOutToken } from './campaigns/opt-out'
import { campaignSender, cancelCampaign, enqueueCampaign, settleStaleCampaigns, siteBaseUrl } from './jobs/campaigns'

// Marketing campaigns: a super admin sends an SMS and/or email to signed-up
// users, election voters, event voters and nominees. Everyone can opt out;
// opted-out addresses are always left out.

const emailAvailable = () => Boolean(process.env.GMAIL_USER?.trim() && process.env.GMAIL_APP_PASSWORD?.trim())

const draftFrom = (data: any) => {
  const audiences = asAudiences(data?.audiences)
  return {
    name: String(data?.name ?? '').trim().slice(0, 120),
    channels: asChannels(data?.channels),
    audiences,
    smsMessage: String(data?.smsMessage ?? ''),
    emailSubject: String(data?.emailSubject ?? '').trim(),
    emailBody: String(data?.emailBody ?? ''),
    ...campaignTargets(audiences, data),
  }
}

/** Titles of the given elections and events, by id. */
async function targetTitles(electionIds: string[], eventIds: string[]): Promise<Map<string, string>> {
  const titles = new Map<string, string>()
  if (electionIds.length) {
    for (const r of await db.select({ id: elections.id, title: elections.title }).from(elections).where(inArray(elections.id, electionIds))) titles.set(r.id, r.title)
  }
  if (eventIds.length) {
    for (const r of await db.select({ id: events.id, title: events.title }).from(events).where(inArray(events.id, eventIds))) titles.set(r.id, r.title)
  }
  return titles
}

/** Recent campaigns with their progress, plus what the composer needs. */
export const getCampaignsFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context }: any) => {
    assertSuperAdmin(context?.user)
    await settleStaleCampaigns()
    const rows = await db
      .select({
        id: campaigns.id, name: campaigns.name, channels: campaigns.channels, audiences: campaigns.audiences,
        electionIds: campaigns.electionIds, eventIds: campaigns.eventIds,
        smsMessage: campaigns.smsMessage, emailSubject: campaigns.emailSubject, status: campaigns.status,
        recipients: campaigns.recipients, sent: campaigns.sent, failed: campaigns.failed, skipped: campaigns.skipped,
        createdAt: campaigns.createdAt, completedAt: campaigns.completedAt,
        // Outer columns spelled out: Drizzle writes ${campaigns.id} as a bare
        // "id", which inside the subquery would mean r.id.
        smsCount: sql<number>`(select count(*)::int from campaign_recipients r where r.campaign_id = "campaigns"."id" and r.channel = 'sms')`,
        emailCount: sql<number>`(select count(*)::int from campaign_recipients r where r.campaign_id = "campaigns"."id" and r.channel = 'email')`,
      })
      .from(campaigns)
      .orderBy(desc(campaigns.createdAt))
      .limit(50)
    // Deleted elections / events keep their place as "(deleted)".
    const titles = await targetTitles([...new Set(rows.flatMap((r) => r.electionIds))], [...new Set(rows.flatMap((r) => r.eventIds))])
    const named = (ids: string[]) => ids.map((id) => titles.get(id) ?? '(deleted)')
    return {
      campaigns: rows.map((r) => ({
        ...r,
        electionTitles: named(r.electionIds),
        eventTitles: named(r.eventIds),
        createdAt: r.createdAt.toISOString(),
        completedAt: r.completedAt?.toISOString() ?? null,
      })),
      smsAvailable: smsAvailable(),
      emailAvailable: emailAvailable(),
      siteHost: shortHost(siteBaseUrl()),
      sender: campaignSender(),
    }
  })

/** How many phones / emails each audience reaches (opted-out ones excluded). */
export const getCampaignAudienceFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context }: any) => {
    assertSuperAdmin(context?.user)
    return audienceSizes()
  })

/** Elections and events a campaign can be narrowed to, newest first. */
export const getCampaignTargetsFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context }: any) => {
    assertSuperAdmin(context?.user)
    const [electionRows, eventRows] = await Promise.all([
      db
        .select({
          id: elections.id, title: elections.title, startAt: elections.startAt, createdAt: elections.createdAt,
          voters: sql<number>`(select count(*)::int from voters v where v.election_id = "elections"."id")`,
        })
        .from(elections)
        .orderBy(desc(elections.createdAt)),
      db
        .select({
          id: events.id, title: events.title, startAt: events.startAt, createdAt: events.createdAt,
          nominees: sql<number>`(select count(*)::int from contestants c join categories g on g.id = c.category_id where g.event_id = "events"."id")`,
        })
        .from(events)
        .orderBy(desc(events.createdAt)),
    ])
    const when = (r: { startAt: Date | null; createdAt: Date }) => (r.startAt ?? r.createdAt).toISOString()
    return {
      elections: electionRows.map((r) => ({ id: r.id, title: r.title, date: when(r), count: r.voters })),
      events: eventRows.map((r) => ({ id: r.id, title: r.title, date: when(r), count: r.nominees })),
    }
  })

/** The exact recipient count for a selection (after merging audiences). */
export const quoteCampaignFn = createServerFn({ method: 'POST' })
  .middleware([authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user)
    const channels = asChannels(data?.channels)
    const audiences = asAudiences(data?.audiences)
    const a = await campaignAddresses(audiences, channels, campaignTargets(audiences, data))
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

    const addresses = await campaignAddresses(draft.audiences, draft.channels, draft)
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
          electionIds: draft.electionIds,
          eventIds: draft.eventIds,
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
      elections: draft.electionIds.length,
      events: draft.eventIds.length,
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
        from: campaignSender(),
        replyTo: campaignSender().address,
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
