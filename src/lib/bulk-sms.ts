import { USSD_SHORTCODE, ussdDialFor } from './utils'

// Bulk SMS shared by the organiser's and nominees' screens and the server:
// how many SMS pages a message is, what it costs, and the ready-made
// messages (templates) filled in with the event's details.
//
// 1 credit = one SMS page to one phone.

/** Longest message we send: 4 pages. */
export const MAX_SMS_SEGMENTS = 4
/** Most phones one message can go to. */
export const MAX_SMS_RECIPIENTS = 50_000
/** Most numbers added to a group at once (paste or file). */
export const MAX_CONTACTS_PER_IMPORT = 20_000

export const CONTACT_SOURCES = ['list', 'voters', 'nominees'] as const
export type ContactSource = (typeof CONTACT_SOURCES)[number]
export const CONTACT_SOURCE_LABELS: Record<ContactSource, string> = {
  list: 'Contact list',
  voters: 'Event voters',
  nominees: 'Event nominees',
}
export const AUTO_GROUP_NAMES: Record<Exclude<ContactSource, 'list'>, string> = {
  voters: 'Event voters',
  nominees: 'Event nominees',
}

// GSM 03.38: the characters a plain SMS page can carry. Anything else
// (emoji, curly quotes, most accents) makes the message "Unicode", which fits
// far fewer characters per page.
const GSM_BASIC = new Set(
  '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !"#¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà',
)
// These count as two characters (an escape plus the character).
const GSM_EXTENDED = new Set('^{}\\[~]|€\f')

export type SmsLength = {
  encoding: 'GSM' | 'Unicode'
  /** Characters as the network counts them. */
  characters: number
  segments: number
  /** Characters left before another page starts. */
  remaining: number
  /** Characters that forced Unicode, e.g. ["😊", "’"] (up to 5). */
  unicodeChars: string[]
}

/** How long a message is in SMS terms. An empty message is 0 pages. */
export function smsLength(text: string): SmsLength {
  const chars = [...text]
  const unicodeChars = [...new Set(chars.filter((c) => !GSM_BASIC.has(c) && !GSM_EXTENDED.has(c)))].slice(0, 5)
  if (unicodeChars.length) {
    // UCS-2: characters outside the basic plane (most emoji) take two units.
    const units = chars.reduce((n, c) => n + (c.codePointAt(0)! > 0xffff ? 2 : 1), 0)
    const segments = units === 0 ? 0 : units <= 70 ? 1 : Math.ceil(units / 67)
    const capacity = segments <= 1 ? 70 : segments * 67
    return { encoding: 'Unicode', characters: units, segments, remaining: capacity - units, unicodeChars }
  }
  const units = chars.reduce((n, c) => n + (GSM_EXTENDED.has(c) ? 2 : 1), 0)
  const segments = units === 0 ? 0 : units <= 160 ? 1 : Math.ceil(units / 153)
  const capacity = segments <= 1 ? 160 : segments * 153
  return { encoding: 'GSM', characters: units, segments, remaining: capacity - units, unicodeChars: [] }
}

/** Swaps the usual Unicode look-alikes for plain characters, so a message costs fewer pages. */
export function toPlainSms(text: string): string {
  return text
    .replace(/[‘’‚‛′]/g, "'")
    .replace(/[“”„‟″]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/…/g, '...')
    .replace(/[  ]/g, ' ')
}

/** Credits a message costs: pages × phones. */
export const smsCredits = (segments: number, recipients: number) => Math.max(0, segments) * Math.max(0, recipients)

/** The reason a message can't be sent as it is, or null. */
export function smsMessageProblem(text: string): string | null {
  const t = text.trim()
  if (!t) return 'Write a message first.'
  const { segments } = smsLength(t)
  if (segments > MAX_SMS_SEGMENTS) return `That message is ${segments} SMS pages long. Keep it to ${MAX_SMS_SEGMENTS} pages or fewer.`
  return null
}

export const formatCredits = (n: number) => `${n.toLocaleString('en-GH')} SMS credit${n === 1 ? '' : 's'}`

// ---------------------------------------------------------------------------
// Templates
// ---------------------------------------------------------------------------

export type SmsTemplate = { id: string; label: string; hint: string; text: string }

export type EventTemplateContext = {
  eventTitle: string
  eventUrl: string
  endAt: string | null
  isActive: boolean
  /** Today, for countdowns (tests pass a fixed date). */
  now?: Date
}

export type NomineeTemplateContext = EventTemplateContext & {
  nomineeName: string
  nomineeCode: string
  /** null for events without categories. */
  category: string | null
  nomineeUrl: string
}

const DAY_MS = 86_400_000
const dateFmt = (iso: string) =>
  new Date(iso).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Africa/Accra' })
const timeFmt = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Accra' })

/** Whole days until voting closes (GMT calendar days), or null with no end date or once it has passed. */
export function daysLeft(endAt: string | null, now = new Date()): number | null {
  if (!endAt) return null
  const end = Date.parse(endAt)
  if (!Number.isFinite(end) || end <= now.getTime()) return null
  const startOfDay = (t: number) => Math.floor(t / DAY_MS)
  return startOfDay(end) - startOfDay(now.getTime())
}

const closesPhrase = (c: EventTemplateContext) => {
  const d = daysLeft(c.endAt, c.now)
  if (d === null) return 'soon'
  if (d === 0) return `today at ${timeFmt(c.endAt!)}`
  if (d === 1) return `tomorrow at ${timeFmt(c.endAt!)}`
  return `on ${dateFmt(c.endAt!)}`
}

/** Messages an organiser sends to the public, voters or a contact list. */
export function organiserTemplates(c: EventTemplateContext): SmsTemplate[] {
  const d = daysLeft(c.endAt, c.now)
  const list: SmsTemplate[] = [
    {
      id: 'voting-open',
      label: 'Voting is open',
      hint: 'Announce that voting has started',
      text: `Voting for ${c.eventTitle} is open! Dial ${USSD_SHORTCODE} or vote at ${c.eventUrl}`,
    },
    {
      id: 'reminder',
      label: 'Reminder',
      hint: 'A friendly nudge while voting is on',
      text: `Reminder: ${c.eventTitle} voting closes ${closesPhrase(c)}. Dial ${USSD_SHORTCODE} or vote at ${c.eventUrl}`,
    },
  ]
  if (d !== null && d >= 2) {
    list.push({
      id: 'countdown',
      label: `${d} days to go`,
      hint: 'Countdown to the close of voting',
      text: `Only ${d} days left to vote in ${c.eventTitle}! Dial ${USSD_SHORTCODE} or vote at ${c.eventUrl}`,
    })
  }
  list.push(
    {
      id: 'last-call',
      label: 'Last call',
      hint: 'The final hours of voting',
      text: `LAST CALL: ${c.eventTitle} voting closes ${closesPhrase(c)}. Dial ${USSD_SHORTCODE} now or vote at ${c.eventUrl}`,
    },
    {
      id: 'thank-you',
      label: 'Thank you',
      hint: 'After voting closes',
      text: `Thank you for voting in ${c.eventTitle}! Results will be announced soon. Stay tuned.`,
    },
  )
  return list
}

/** Messages an organiser sends to the event's nominees. */
export function nomineeGroupTemplates(c: EventTemplateContext & { portalUrl: string }): SmsTemplate[] {
  return [
    {
      id: 'nominee-kit',
      label: 'Share your kit',
      hint: 'Remind nominees to campaign',
      text: `Hello nominee! Voting for ${c.eventTitle} is live. Sign in to your portal at ${c.portalUrl} for your poster, QR code and captions, and share them with your supporters.`,
    },
    {
      id: 'nominee-deadline',
      label: 'Closing soon',
      hint: 'Tell nominees when voting closes',
      text: `Hello nominee! Voting for ${c.eventTitle} closes ${closesPhrase(c)}. Make a final push with your supporters. Good luck!`,
    },
  ]
}

/** Messages a nominee sends to the groups the organiser approved. */
export function nomineeTemplates(c: NomineeTemplateContext): SmsTemplate[] {
  const what = c.category ? `${c.category} at ${c.eventTitle}` : c.eventTitle
  const dial = ussdDialFor(c.nomineeCode)
  return [
    {
      id: 'vote-for-me',
      label: 'Vote for me',
      hint: 'Introduce yourself and ask for votes',
      text: `Hi! I'm ${c.nomineeName}, nominee for ${what}. Vote for me: dial ${dial} or ${c.nomineeUrl} (code ${c.nomineeCode}). Thank you!`,
    },
    {
      id: 'reminder',
      label: 'Reminder',
      hint: 'Keep the votes coming',
      text: `Don't forget to vote for ${c.nomineeName} in ${what}! Voting closes ${closesPhrase(c)}. Dial ${dial} or visit ${c.nomineeUrl}`,
    },
    {
      id: 'final-push',
      label: 'Final push',
      hint: 'The last hours of voting',
      text: `Final push! Voting for ${c.eventTitle} closes ${closesPhrase(c)} and every vote counts. Vote ${c.nomineeName}: dial ${dial} or ${c.nomineeUrl}`,
    },
    {
      id: 'thank-you',
      label: 'Thank you',
      hint: 'Thank your supporters',
      text: `Thank you so much for supporting me in ${c.eventTitle}! Your votes mean everything. - ${c.nomineeName}`,
    },
  ]
}

// ---------------------------------------------------------------------------
// Contacts from a paste or a spreadsheet
// ---------------------------------------------------------------------------

export type ParsedContacts = { contacts: { phone: string; name: string | null }[]; invalid: number; duplicates: number }

const cleanName = (v: unknown) => {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)
  return s || null
}

function collect(entries: { phone: unknown; name: unknown }[], normalize: (v: unknown) => string | null): ParsedContacts {
  const seen = new Map<string, string | null>()
  let invalid = 0
  let duplicates = 0
  for (const e of entries) {
    const phone = normalize(e.phone)
    if (!phone) { invalid++; continue }
    if (seen.has(phone)) { duplicates++; continue }
    seen.set(phone, cleanName(e.name))
  }
  return { contacts: [...seen].map(([phone, name]) => ({ phone, name })), invalid, duplicates }
}

/**
 * Numbers pasted one per line, or separated by commas/semicolons. A line may
 * carry a name too: "Ama Mensah, 0241234567" or "0241234567 Ama Mensah".
 */
export function parseContactText(text: string, normalize: (v: unknown) => string | null): ParsedContacts {
  const entries: { phone: unknown; name: unknown }[] = []
  // A phone number: optional +, then digits with spaces, dashes or brackets.
  const PHONE_RUN = /\+?\d[\d\s().-]{6,}\d/g
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed) continue
    const runs = trimmed.match(PHONE_RUN) ?? []
    if (runs.length === 0) { entries.push({ phone: trimmed, name: null }); continue }
    if (runs.length > 1) {
      // Several numbers on one line ("024..., 020..."): no names.
      for (const r of runs) entries.push({ phone: r, name: null })
      continue
    }
    const run = String(runs[0])
    const name = trimmed.replace(run, ' ').replace(/^[\s,;:|\t-]+|[\s,;:|\t-]+$/g, '').trim()
    entries.push({ phone: run, name: name || null })
  }
  return collect(entries, normalize)
}

/** Spreadsheet rows (header -> value): the phone and name columns are found by their headers. */
export function contactsFromRows(rows: Record<string, unknown>[], normalize: (v: unknown) => string | null): ParsedContacts {
  if (!rows.length) return { contacts: [], invalid: 0, duplicates: 0 }
  const headers = Object.keys(rows[0])
  const find = (re: RegExp) => headers.find((h) => re.test(h.trim()))
  const phoneCol =
    find(/phone|mobile|msisdn|number|contact|tel/i) ??
    // No telling header: the column where most values are phone numbers.
    headers.map((h) => [h, rows.slice(0, 50).filter((r) => normalize(r[h])).length] as const).sort((a, b) => b[1] - a[1])[0]?.[0]
  const nameCol = find(/name/i)
  return collect(rows.map((r) => ({ phone: phoneCol ? r[phoneCol] : null, name: nameCol ? r[nameCol] : null })), normalize)
}
