// Shared by the activity log screens, exports and the server-side recorder.

export const ACTIVITY_CATEGORIES = ['auth', 'account', 'users', 'events', 'nominees', 'elections', 'finance', 'content', 'settings'] as const
export type ActivityCategory = (typeof ACTIVITY_CATEGORIES)[number]

export const ACTIVITY_CATEGORY_LABELS: Record<ActivityCategory, string> = {
  auth: 'Sign-in',
  account: 'Account',
  users: 'User management',
  events: 'Events',
  nominees: 'Nominee portal',
  elections: 'Elections',
  finance: 'Payments & payouts',
  content: 'Content',
  settings: 'Platform settings',
}

export const asActivityCategory = (v: unknown): ActivityCategory | undefined =>
  (ACTIVITY_CATEGORIES as readonly string[]).includes(String(v)) ? (v as ActivityCategory) : undefined

/** One row as the screens, the export and the print view receive it. */
export type ActivityRow = {
  id: string
  createdAt: Date | string
  userId: string | null
  actorName: string | null
  actorEmail: string | null
  action: string
  category: string
  summary: string
  targetType: string | null
  targetId: string | null
  targetLabel: string | null
  ipAddress: string | null
  userAgent: string | null
}

export const categoryLabel = (c: string) => {
  const known = asActivityCategory(c)
  return known ? ACTIVITY_CATEGORY_LABELS[known] : c
}

/** Who did it, for one cell: their name, or "Not signed in". */
export const actorLabel = (r: Pick<ActivityRow, 'actorName' | 'actorEmail'>) => r.actorName || r.actorEmail || 'Not signed in'

/** Filters shared by the list, the export and the print view. */
export type ActivityFilters = {
  userId?: string
  category?: ActivityCategory
  search?: string
  /** yyyy-mm-dd, inclusive, Ghana time (GMT). */
  from?: string
  to?: string
}

const DAY = /^\d{4}-\d{2}-\d{2}$/

/** Cleans filters coming from a URL or a client call. */
export function normalizeActivityFilters(raw: any): ActivityFilters {
  const out: ActivityFilters = {}
  const userId = String(raw?.userId ?? '').trim()
  if (userId && userId.length <= 64) out.userId = userId
  const category = asActivityCategory(raw?.category)
  if (category) out.category = category
  const search = String(raw?.search ?? '').trim().slice(0, 100)
  if (search) out.search = search
  for (const k of ['from', 'to'] as const) {
    const v = String(raw?.[k] ?? '')
    if (DAY.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))) out[k] = v
  }
  if (out.from && out.to && out.from > out.to) [out.from, out.to] = [out.to, out.from]
  return out
}

/** Start (inclusive) and end (exclusive) instants of the date range. */
export function activityRange(f: ActivityFilters): { start?: Date; end?: Date } {
  return {
    start: f.from ? new Date(`${f.from}T00:00:00Z`) : undefined,
    end: f.to ? new Date(Date.parse(`${f.to}T00:00:00Z`) + 86_400_000) : undefined,
  }
}

/** "Chrome on macOS" from a user-agent string; '' when unknown. */
export function describeDevice(ua: string | null | undefined): string {
  if (!ua) return ''
  const browser =
    /Edg\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
    : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS/.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : /node|undici|curl|axios|python|okhttp/i.test(ua) ? 'Script'
    : ''
  const os =
    /iPhone|iPad|iPod/.test(ua) ? 'iOS'
    : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows'
    : /Mac OS X|Macintosh/.test(ua) ? 'macOS'
    : /CrOS/.test(ua) ? 'ChromeOS'
    : /Linux/.test(ua) ? 'Linux'
    : ''
  if (browser && os) return `${browser} on ${os}`
  return browser || os || 'Other'
}

/** Download name, e.g. "activity-kofi-mensah-2026-12-04.xlsx". */
export function activityFilename(scope: string | null, at: Date): string {
  const slug = (scope ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40)
  return `activity-${slug ? `${slug}-` : ''}${at.toISOString().slice(0, 10)}.xlsx`
}

/** One line describing the filters, for export and print headers. */
export function describeActivityFilters(f: ActivityFilters, userLabel?: string | null): string {
  const parts = [
    userLabel ? `User: ${userLabel}` : 'All users',
    f.category ? ACTIVITY_CATEGORY_LABELS[f.category] : 'All activity',
    f.from && f.to ? `${f.from} to ${f.to}` : f.from ? `From ${f.from}` : f.to ? `Up to ${f.to}` : 'All dates',
    f.search ? `matching "${f.search}"` : null,
  ]
  return parts.filter(Boolean).join(' · ')
}
