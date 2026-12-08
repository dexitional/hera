// What nominees share from their portal, and how it reads in the activity
// log. Shared by the portal (which reports a share) and the server (which
// checks the report and writes the log entry).

export const NOMINEE_SHARE_ITEMS = {
  page: 'voting page',
  poster: 'campaign poster',
  flyer: 'campaign flyer',
  video: 'intro video',
  qr: 'QR code',
  caption: 'caption',
  ussd: 'USSD code',
} as const
export type NomineeShareItem = keyof typeof NOMINEE_SHARE_ITEMS

export const NOMINEE_SHARE_CHANNELS = {
  whatsapp: 'WhatsApp',
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  x: 'X',
  telegram: 'Telegram',
  linkedin: 'LinkedIn',
  sms: 'SMS',
  email: 'email',
  native: "the phone's share menu",
  copy: 'copy',
  download: 'download',
} as const
export type NomineeShareChannel = keyof typeof NOMINEE_SHARE_CHANNELS

export const asShareItem = (v: unknown): NomineeShareItem | undefined =>
  typeof v === 'string' && Object.hasOwn(NOMINEE_SHARE_ITEMS, v) ? (v as NomineeShareItem) : undefined

export const asShareChannel = (v: unknown): NomineeShareChannel | undefined =>
  typeof v === 'string' && Object.hasOwn(NOMINEE_SHARE_CHANNELS, v) ? (v as NomineeShareChannel) : undefined

/** A short name for what was shared, e.g. a caption's "Final push"; anything else is dropped. */
export function cleanShareDetail(v: unknown): string | undefined {
  const s = typeof v === 'string' ? v.trim().replace(/\s+/g, ' ') : ''
  return s && s.length <= 40 && /^[\p{L}\p{N} &'’.,!-]+$/u.test(s) ? s : undefined
}

/**
 * The log line for a share, e.g. "Shared their voting page on WhatsApp",
 * "Downloaded their campaign poster", "Copied their voting page link".
 */
export function describeNomineeShare(item: NomineeShareItem, channel: NomineeShareChannel, detail?: string): string {
  const what = item === 'caption' && detail ? `the "${detail}" caption` : `their ${NOMINEE_SHARE_ITEMS[item]}`
  switch (channel) {
    case 'download': return `Downloaded ${what}`
    case 'copy':
      return item === 'page' || item === 'video' ? `Copied ${what} link`
        : `Copied ${what}`
    default: return `Shared ${what} ${channel === 'native' ? 'from' : channel === 'email' ? 'by' : 'on'} ${NOMINEE_SHARE_CHANNELS[channel]}`
  }
}

/** "Updated their profile: name, photo and flyer". */
export function describeProfileChanges(changes: string[], firstTime: boolean): string {
  if (firstTime) return 'Completed their nominee profile and activated portal access'
  const list = changes.length === 1 ? changes[0] : `${changes.slice(0, -1).join(', ')} and ${changes[changes.length - 1]}`
  return `Updated their profile: ${list}`
}
