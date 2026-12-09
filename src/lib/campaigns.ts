import { smsLength, MAX_SMS_SEGMENTS } from './bulk-sms'
import { toPlainSms } from './sms-text'

// Marketing campaigns (super admin): who they can go to, on which channel,
// and the opt-out footers every campaign message carries. Shared by the
// composer and the server.

export const CAMPAIGN_CHANNELS = ['sms', 'email'] as const
export type CampaignChannel = (typeof CAMPAIGN_CHANNELS)[number]

export const CAMPAIGN_AUDIENCES = ['users', 'election_voters', 'event_voters', 'nominees'] as const
export type CampaignAudience = (typeof CAMPAIGN_AUDIENCES)[number]

export const AUDIENCE_LABELS: Record<CampaignAudience, { label: string; hint: string }> = {
  users: { label: 'Signed-up users', hint: 'Everyone with a Heravote account (organisers and admins)' },
  election_voters: { label: 'Election voters', hint: 'Voters registered in any election' },
  event_voters: { label: 'Event voters', hint: 'People who paid to vote in an event (phone only)' },
  nominees: { label: 'Event nominees', hint: 'Nominees with a phone number (phone only)' },
}

/** Which channels each audience can be reached on. */
export const AUDIENCE_CHANNELS: Record<CampaignAudience, CampaignChannel[]> = {
  users: ['sms', 'email'],
  election_voters: ['sms', 'email'],
  event_voters: ['sms'],
  nominees: ['sms'],
}

/** Most recipients (per channel) one campaign can go to. */
export const MAX_CAMPAIGN_RECIPIENTS = 100_000

export const asChannels = (v: unknown): CampaignChannel[] =>
  Array.isArray(v) ? CAMPAIGN_CHANNELS.filter((c) => v.includes(c)) : []
export const asAudiences = (v: unknown): CampaignAudience[] =>
  Array.isArray(v) ? CAMPAIGN_AUDIENCES.filter((a) => v.includes(a)) : []

/** Appended to every campaign SMS: where to opt out. */
export const smsOptOutFooter = (siteHost: string) => `\nSTOP: ${siteHost}/stop`

/** The SMS exactly as it is sent: plain text plus the opt-out footer. */
export const campaignSmsText = (message: string, siteHost: string) => toPlainSms(message) + smsOptOutFooter(siteHost)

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
}

/** The reason a campaign can't be sent as it is, or null. */
export function campaignProblem(d: CampaignDraft, siteHost: string): string | null {
  if (!d.name.trim()) return 'Give the campaign a name (only admins see it).'
  if (!d.channels.length) return 'Choose SMS, email or both.'
  if (!d.audiences.length) return 'Choose who to send to.'
  const reachable = d.audiences.some((a) => AUDIENCE_CHANNELS[a].some((c) => d.channels.includes(c)))
  if (!reachable) return 'Those people can only be reached by SMS. Tick SMS too.'
  if (d.channels.includes('sms')) {
    if (!d.smsMessage.trim()) return 'Write the SMS message.'
    const pages = smsLength(campaignSmsText(d.smsMessage, siteHost)).segments
    if (pages > MAX_SMS_SEGMENTS) return `The SMS is ${pages} pages long with the opt-out line. Keep it to ${MAX_SMS_SEGMENTS} pages or fewer.`
  }
  if (d.channels.includes('email')) {
    if (!d.emailSubject.trim()) return 'Write the email subject.'
    if (d.emailSubject.trim().length > 150) return 'Keep the email subject under 150 characters.'
    if (!d.emailBody.trim()) return 'Write the email message.'
    if (d.emailBody.length > 20_000) return 'The email message is too long (20,000 characters at most).'
  }
  return null
}

/** Lower-cased email, or null when it doesn't look like one. */
export function normalizeEmail(v: unknown): string | null {
  const e = String(v ?? '').trim().toLowerCase()
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) ? e : null
}
