import { getRequest } from '@tanstack/react-start/server'
import { clientInfo, recordActivity } from './activity-log'
import { fastRedis } from './redis-fast'

// Activity log entries for what nominees do in their portal: sign-ins,
// profile updates, shares and chat. Nominees have no platform account, so the
// row has no user id: the nominee's name is the actor and the nominee is the
// target. Like every activity write, this never throws.
//
// Kept out of the createServerFn modules for the client-bundle stripping
// reason documented in paystack-credit.ts.

type NomineeRef = {
  contestant: { id: string; name: string; code: string }
  event: { id: string; title: string }
}

export type NomineeActivity =
  | 'nominee.sign_in'
  | 'nominee.sign_in_failed'
  | 'nominee.sign_out'
  | 'nominee.profile_update'
  | 'nominee.share'
  | 'nominee.chat_post'
  | 'nominee.chat_delete'
  | 'nominee.sms_request'
  | 'nominee.sms_send'

const request = () => {
  try {
    return getRequest()
  } catch {
    return null
  }
}

/** Adds the event's name: "Signed in to the nominee portal · Miss Ghana 2026". */
export const inEvent = (text: string, n: NomineeRef) => `${text} · ${n.event.title}`

export async function recordNomineeActivity(
  n: NomineeRef | null,
  action: NomineeActivity,
  summary: string,
  meta: Record<string, unknown> = {},
): Promise<void> {
  await recordActivity({
    actor: n ? { name: n.contestant.name } : null,
    action,
    category: 'nominees',
    summary,
    target: n ? { type: 'nominee', id: n.contestant.id, label: n.contestant.name } : undefined,
    meta: n ? { eventId: n.event.id, eventTitle: n.event.title, nomineeCode: n.contestant.code, ...meta } : meta,
    ...clientInfo(request()?.headers),
  })
}

const SHARE_REPEAT_SECONDS = 30

/**
 * True the first time a nominee reports this share within 30 seconds, so a
 * double tap (or a script) doesn't fill the log. Lets it through if Redis is down.
 */
export async function firstShareReport(contestantId: string, key: string): Promise<boolean> {
  try {
    return (await fastRedis.set(`nomineeshare:${contestantId}:${key}`, '1', 'EX', SHARE_REPEAT_SECONDS, 'NX')) === 'OK'
  } catch {
    return true
  }
}
