import { USSD_SHORTCODE, ussdDialFor } from './utils'

// AI Flyer Studio: shared by the admin page and the server (no secrets here).

// 'template' is the event's base design: candidates are generated, the admin
// approves and locks one, and every nominee/countdown flyer is made from it.
export const FLYER_KINDS = ['template', 'nominee', 'countdown'] as const
export type FlyerKind = (typeof FLYER_KINDS)[number]

export const FLYER_KIND_LABELS: Record<FlyerKind, string> = {
  template: 'Event template',
  nominee: 'Nominee flyer',
  countdown: 'Countdown flyer',
}

/** Placeholders a template shows where each nominee's details go. */
export const TEMPLATE_PLACEHOLDERS = { name: 'NOMINEE NAME', category: 'CATEGORY NAME', code: 'XXXX' } as const

/** Output sizes. The engines draw at their own sizes; we finish at these. */
export const FLYER_FORMATS = {
  post: { label: 'Post', hint: '4:5 · Instagram & Facebook', ratio: '4:5', w: 1440, h: 1800 },
  story: { label: 'Story', hint: '9:16 · WhatsApp & IG stories', ratio: '9:16', w: 1440, h: 2560 },
  square: { label: 'Square', hint: '1:1 · anywhere', ratio: '1:1', w: 1440, h: 1440 },
} as const
export type FlyerFormat = keyof typeof FLYER_FORMATS
export const FLYER_FORMAT_KEYS = Object.keys(FLYER_FORMATS) as FlyerFormat[]

export const FLYER_ENGINES = {
  openai: { label: 'ChatGPT Images', maker: 'OpenAI', blurb: 'Sharp typography and polished layouts.' },
  gemini: { label: 'Nano Banana Pro', maker: 'Google (Gemini, as in Google Flow)', blurb: 'Best at keeping faces true and text accurate.' },
  higgsfield: { label: 'Higgsfield Marketing Studio', maker: 'Higgsfield', blurb: 'Bold, ad-style campaign looks.' },
} as const
export type FlyerEngine = keyof typeof FLYER_ENGINES
export const FLYER_ENGINE_KEYS = Object.keys(FLYER_ENGINES) as FlyerEngine[]

export const FLYER_STATUSES = ['queued', 'designing', 'rendering', 'done', 'failed'] as const
export type FlyerStatus = (typeof FLYER_STATUSES)[number]
/** Claude's read-back of a finished flyer (event_flyers.proof). */
export type FlyerProof = { ok: boolean; checks: { text: string; found: boolean; seen: string }[]; issues: string[] }

export const isFlyerPending = (s: string | null | undefined) => s === 'queued' || s === 'designing' || s === 'rendering'

export const INSPIRATION_KINDS = ['any', 'nominee', 'countdown'] as const
export type InspirationKind = (typeof INSPIRATION_KINDS)[number]
export const INSPIRATION_KIND_LABELS: Record<InspirationKind, string> = {
  any: 'Any flyer',
  nominee: 'Nominee flyers',
  countdown: 'Countdown flyers',
}

/** Limits on what an admin can add to the brand kit. */
export const MAX_SPONSORS = 8
export const MAX_ORGANIZERS = 4

export const asFlyerKind = (v: unknown): FlyerKind | null => (FLYER_KINDS as readonly unknown[]).includes(v) ? (v as FlyerKind) : null
export const asFlyerFormat = (v: unknown): FlyerFormat | null => (FLYER_FORMAT_KEYS as unknown[]).includes(v) ? (v as FlyerFormat) : null
export const asFlyerEngine = (v: unknown): FlyerEngine | null => (FLYER_ENGINE_KEYS as unknown[]).includes(v) ? (v as FlyerEngine) : null
export const asInspirationKind = (v: unknown): InspirationKind => (INSPIRATION_KINDS as readonly unknown[]).includes(v) ? (v as InspirationKind) : 'any'

const DAY = 24 * 60 * 60 * 1000

/** Whole calendar days (GMT, Ghana's time zone) from `now` until `target`. */
export function daysUntil(target: Date, now: Date = new Date()): number {
  const day = (d: Date) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())
  return Math.round((day(target) - day(now)) / DAY)
}

/** The big countdown line: "5 DAYS TO GO", "1 DAY TO GO", "IT'S TODAY". Null once it has passed. */
export function countdownLabel(target: Date, now: Date = new Date()): string | null {
  const days = daysUntil(target, now)
  if (days < 0) return null
  if (days === 0) return "IT'S TODAY"
  return `${days} DAY${days === 1 ? '' : 'S'} TO GO`
}

/** "heravote.com" from "https://heravote.com/" (what we print on flyers). */
export function siteHost(url: string | null | undefined): string {
  const raw = String(url ?? '').trim()
  if (!raw) return 'heravote.com'
  try {
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).host.replace(/^www\./, '')
  } catch {
    return 'heravote.com'
  }
}

/** How to vote for a nominee, exactly as printed on their flyer. */
export function nomineeVoting(code: string, host: string) {
  const c = String(code ?? '').trim().toUpperCase()
  return {
    code: c,
    shortcode: USSD_SHORTCODE,
    dial: ussdDialFor(c),
    url: `${host}/nominee/${c}`,
  }
}
