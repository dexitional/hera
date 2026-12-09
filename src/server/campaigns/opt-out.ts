import { createHmac, timingSafeEqual } from 'node:crypto'
import { db } from '../../db'
import { marketingOptOuts } from '../../db/schema'
import type { CampaignChannel } from '#/lib/campaigns'

// Opting out of marketing campaigns. Email links carry a signed token so one
// click unsubscribes that address (and nobody can forge links for others);
// SMS points to /stop, where the person types their number. Server only.

const secret = () => {
  const s = process.env.BETTER_AUTH_SECRET
  if (!s) throw new Error('BETTER_AUTH_SECRET is not set.')
  return s
}

const sign = (payload: string) => createHmac('sha256', secret()).update(`campaign-opt-out:${payload}`).digest('base64url').slice(0, 32)

/** Token for an unsubscribe link: base64url(channel:address).signature */
export function optOutToken(channel: CampaignChannel, address: string): string {
  const payload = Buffer.from(`${channel}:${address}`, 'utf8').toString('base64url')
  return `${payload}.${sign(payload)}`
}

/** The channel and address a token was made for, or null if it was tampered with. */
export function readOptOutToken(token: unknown): { channel: CampaignChannel; address: string } | null {
  const [payload, sig] = String(token ?? '').split('.')
  if (!payload || !sig) return null
  const expected = sign(payload)
  const a = Buffer.from(sig)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  const decoded = Buffer.from(payload, 'base64url').toString('utf8')
  const i = decoded.indexOf(':')
  const channel = decoded.slice(0, i)
  const address = decoded.slice(i + 1)
  if ((channel !== 'sms' && channel !== 'email') || !address) return null
  return { channel, address }
}

export const unsubscribeUrl = (baseUrl: string, channel: CampaignChannel, address: string) =>
  `${baseUrl.replace(/\/+$/, '')}/unsubscribe?t=${encodeURIComponent(optOutToken(channel, address))}`

/** Records an opt-out (idempotent). */
export async function optOut(channel: CampaignChannel, address: string): Promise<void> {
  await db.insert(marketingOptOuts).values({ channel, address }).onConflictDoNothing()
}
