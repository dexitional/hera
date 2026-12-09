// Heravote keeps and shows every time in UTC (GMT+0, which is also Ghana
// time), whatever the server's or the viewer's own timezone is. Use these for
// <input type="datetime-local"> values and anything a person types as a time:
// the browser would otherwise read them in the viewer's local timezone and the
// server in its own.

export const TIME_ZONE = 'UTC'
/** Shown next to times and time inputs. */
export const TIME_ZONE_LABEL = 'GMT'

/**
 * A date from what a form sent: a datetime-local value ("2026-12-10T10:00",
 * read as UTC), a date ("2026-12-10", UTC midnight), a full ISO string with
 * its own offset, or a Date. Null when empty or not a date.
 */
export function parseUtc(v: unknown): Date | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v
  const s = String(v ?? '').trim()
  if (!s) return null
  let iso = s
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) iso = `${s}T00:00:00Z`
  else if (/^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) iso = `${s.replace(' ', 'T')}Z`
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Value for <input type="datetime-local">: the UTC time, "YYYY-MM-DDTHH:mm". */
export function toUtcInput(v: unknown): string {
  const d = parseUtc(v)
  return d ? d.toISOString().slice(0, 16) : ''
}

/** "YYYY-MM-DD" of a date in UTC (for grouping by day). */
export const utcDay = (v: unknown) => parseUtc(v)?.toISOString().slice(0, 10) ?? ''

/** "10 Dec 2026, 10:00 GMT": a time for exports, emails and messages. */
export function formatUtc(v: unknown, opts: { time?: boolean } = {}): string {
  const d = parseUtc(v)
  if (!d) return ''
  const s = d.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', ...(opts.time === false ? {} : { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), timeZone: TIME_ZONE })
  return opts.time === false ? s : `${s} ${TIME_ZONE_LABEL}`
}
