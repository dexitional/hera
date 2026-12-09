import { eq, or } from 'drizzle-orm'
import { db } from '../db'
import { categories, contestants, events, eventTransactions } from '../db/schema'
import { maskPhone, normalizePhone, toSmsRecipient } from '#/lib/phone'
import { creditCardVote } from './paystack-credit'
import { webVoterContact } from './paystack-payer'
import { clientInfo, recordActivity } from './activity-log'
import { fastRedis } from './redis-fast'
import { heldReasonText, txState } from '#/lib/transaction-state'

// "Verify my vote": a voter enters their payment reference. If the vote is
// recorded we say so; if not, we ask Paystack about the payment and, when it
// went through, record the vote now (the same idempotent crediting the
// webhook and the checkout use) and text the voter an SMS receipt. This is
// the recovery path for a payment whose webhook and browser confirmation
// both got lost.
//
// Kept out of the createServerFn modules for the client-bundle stripping
// reason documented in paystack-credit.ts.

export type VoteDetails = {
  reference: string
  votes: number
  amount: number
  nominee: string
  category: string | null
  event: string
  at: string
  phone: string // masked
}

export type VoteCheck =
  | ({ status: 'recorded' } & VoteDetails)
  | ({ status: 'credited'; smsSentTo: string | null } & VoteDetails)
  | ({ status: 'refunded'; reason: string | null } & VoteDetails)
  // Money received, votes not counted (voting had closed / wrong amount).
  | ({ status: 'held'; reason: string } & VoteDetails)
  | { status: 'not_paid'; reference: string; paystackStatus: string }
  | { status: 'not_found'; reference: string }
  | { status: 'cannot_credit'; reference: string; reason: string }

/** A payment reference as typed or pasted: trimmed, no spaces; null when it can't be one. */
export function cleanReference(input: unknown): string | null {
  const s = String(input ?? '').trim().replace(/\s+/g, '')
  return /^[A-Za-z0-9._=-]{6,100}$/.test(s) ? s : null
}

const LOOKUPS_PER_WINDOW = 12
const WINDOW_SECONDS = 10 * 60

/** True while this IP may look up another reference (12 per 10 minutes). Fails open if Redis is down. */
export async function allowLookup(ip: string): Promise<boolean> {
  try {
    const key = `voteverify:${ip}`
    const n = await fastRedis.incr(key)
    if (n === 1) await fastRedis.expire(key, WINDOW_SECONDS)
    return n <= LOOKUPS_PER_WINDOW
  } catch {
    return true
  }
}

async function recordedVote(reference: string) {
  const [row] = await db
    .select({
      payRef: eventTransactions.payRef,
      votes: eventTransactions.votes,
      amount: eventTransactions.payAmount,
      payStatus: eventTransactions.payStatus,
      refundedAt: eventTransactions.refundedAt,
      refundReason: eventTransactions.refundReason,
      heldReason: eventTransactions.heldReason,
      payPhone: eventTransactions.payPhone,
      createdAt: eventTransactions.createdAt,
      nominee: contestants.name,
      category: categories.name,
      categoryIsDefault: categories.isDefault,
      event: events.title,
    })
    .from(eventTransactions)
    .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
    .innerJoin(categories, eq(contestants.categoryId, categories.id))
    .innerJoin(events, eq(categories.eventId, events.id))
    // The checkout reference, or Paystack's numeric transaction id.
    .where(or(eq(eventTransactions.payRef, reference), eq(eventTransactions.transRef, reference)))
  return row ?? null
}

const details = (r: NonNullable<Awaited<ReturnType<typeof recordedVote>>>): VoteDetails => ({
  reference: r.payRef ?? '',
  votes: r.votes,
  amount: Number(r.amount ?? 0),
  nominee: r.nominee,
  category: r.categoryIsDefault ? null : r.category,
  event: r.event,
  at: r.createdAt.toISOString(),
  phone: normalizePhone(r.payPhone) ? maskPhone(normalizePhone(r.payPhone)) : '',
})

/** What a recorded row means for the voter (see lib/transaction-state.ts). */
function fromRow(r: NonNullable<Awaited<ReturnType<typeof recordedVote>>>): VoteCheck {
  const state = txState(r)
  if (state === 'refunded') return { status: 'refunded', reason: r.refundReason, ...details(r) }
  if (state === 'held') return { status: 'held', reason: heldReasonText(r.heldReason), ...details(r) }
  return { status: 'recorded', ...details(r) }
}

/** Paystack's record of a payment, by reference (or numeric transaction id), or null when Paystack has none. */
async function paystackPayment(reference: string, secretKey: string): Promise<any | null> {
  const get = async (path: string) => {
    // PAYSTACK_API_BASE: only for pointing tests at a stand-in.
    const base = (process.env.PAYSTACK_API_BASE || 'https://api.paystack.co').replace(/\/+$/, '')
    const res = await fetch(`${base}${path}`, { headers: { Authorization: `Bearer ${secretKey}` }, signal: AbortSignal.timeout(15_000) })
    const body: any = await res.json().catch(() => null)
    if (res.ok && body?.status && body.data) return body.data
    if (res.status === 400 || res.status === 404) return null
    throw new Error(`Paystack answered ${res.status}`)
  }
  const byRef = await get(`/transaction/verify/${encodeURIComponent(reference)}`)
  if (byRef) return byRef
  return /^\d+$/.test(reference) ? get(`/transaction/${reference}`) : null
}

/** `headers`: the voter's request, for the activity log's IP and device. */
export async function verifyVoteByReference(reference: string, headers?: Headers | null): Promise<VoteCheck> {
  const existing = await recordedVote(reference)
  if (existing) return fromRow(existing)

  const secretKey = process.env.PAYSTACK_SECRET_KEY
  if (!secretKey || /^sk_test_0+$/.test(secretKey)) throw new Error("Payments aren't set up on this server, so we can't look this up right now.")
  let payment: any
  try {
    payment = await paystackPayment(reference, secretKey)
  } catch (err: any) {
    console.error('[VOTE VERIFY] Paystack lookup failed:', err?.message)
    throw new Error("We couldn't reach the payment provider just now. Please try again in a few minutes.")
  }
  if (!payment) return { status: 'not_found', reference }
  if (payment.status !== 'success') return { status: 'not_paid', reference: payment.reference ?? reference, paystackStatus: String(payment.status ?? 'unknown') }

  const ref: string = payment.reference ?? reference
  // It may have been recorded under its checkout reference while the voter typed the transaction id.
  const again = await recordedVote(ref)
  if (again) return { status: 'recorded', ...details(again) }

  const metadata = typeof payment.metadata === 'object' && payment.metadata ? payment.metadata : {}
  const contestantId = metadata.contestantId
  const votes = Number(metadata.votes)
  if (!contestantId || !(votes > 0)) {
    return { status: 'cannot_credit', reference: ref, reason: "This payment isn't linked to a vote on Heravote. If you paid for a vote, contact support with this reference." }
  }

  const channel = metadata.channel === 'USSD' ? 'USSD' : 'WEB'
  const result = await creditCardVote({
    reference: ref,
    contestantId: String(contestantId),
    votes,
    payPhone: channel === 'USSD' && metadata.phone ? metadata.phone : webVoterContact(payment),
    amountKobo: payment.amount,
    transRef: payment.id ? String(payment.id) : null,
    channel,
  })

  if (result.status === 'already_recorded' || result.status === 'held') {
    const row = await recordedVote(ref)
    if (row) return fromRow(row)
  }
  if (result.status === 'not_found') {
    return { status: 'cannot_credit', reference: ref, reason: 'The payment went through, but the nominee was removed, so the vote couldn\'t be added. Contact the organiser or support with this reference about a refund.' }
  }

  const row = await recordedVote(ref)
  if (!row) throw new Error('Something went wrong while recording your vote. Please try again.')

  // SMS receipt to the voter's phone: the one they gave (or dialled from), else the MoMo wallet.
  const phone = normalizePhone(metadata.phone) ?? normalizePhone(payment.authorization?.mobile_money_number)
  let smsSentTo: string | null = null
  if (phone) {
    try {
      const { smsAvailable, sendSmsMessage } = await import('./sms-gateway')
      if (smsAvailable()) {
        const sent = await sendSmsMessage(toSmsRecipient(phone), voteReceiptSms({ votes: row.votes, nominee: row.nominee, event: row.event, reference: ref }))
        if (sent.ok) smsSentTo = maskPhone(phone)
        else console.error(`[VOTE VERIFY] receipt SMS failed (reference=${ref}):`, sent.error)
      }
    } catch (err: any) {
      console.error(`[VOTE VERIFY] receipt SMS failed (reference=${ref}):`, err?.message)
    }
  }

  await recordActivity({
    actor: null,
    action: 'vote.recovered',
    category: 'events',
    summary: `Recorded a missed vote from its payment reference: ${row.votes} vote${row.votes === 1 ? '' : 's'} for "${row.nominee}" in "${row.event}"`,
    target: { type: 'nominee', id: String(contestantId), label: row.nominee },
    meta: { reference: ref, channel, smsReceipt: Boolean(smsSentTo) },
    ...clientInfo(headers),
  })
  return { status: 'credited', smsSentTo, ...details(row) }
}

/** "Heravote: 5 votes for Ama Mensah in Campus Awards are confirmed. Ref: T123. Thank you for voting!" */
export function voteReceiptSms(r: { votes: number; nominee: string; event: string; reference: string }): string {
  return `Heravote: ${r.votes} vote${r.votes === 1 ? '' : 's'} for ${r.nominee} in ${r.event} ${r.votes === 1 ? 'is' : 'are'} confirmed. Ref: ${r.reference}. Thank you for voting!`
}
