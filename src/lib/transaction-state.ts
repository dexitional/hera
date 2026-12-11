// Where a vote payment (event_transactions row) stands. The row stores flags
// (pay_status, refunded_at, held_reason); this is the one place that turns
// them into a state, so the transaction list, the export, "verify my vote"
// and the admin edit all agree.
//
//   paid      counted: its votes and revenue show everywhere
//   pending   recorded by hand, not counted yet
//   held      money received but not counted (voting had closed, the
//             nominee's category was turned off, or the amount didn't
//             match): needs an admin to count it or refund it
//   refunded  refunded or charged back through Paystack: never counted again

export const HELD_REASONS = ['event_closed', 'amount_mismatch', 'category_off'] as const
export type HeldReason = (typeof HELD_REASONS)[number]

export const HELD_REASON_TEXT: Record<HeldReason, string> = {
  event_closed: 'Paid after voting closed',
  amount_mismatch: "Amount paid doesn't match the votes",
  category_off: 'Paid after its category was turned off',
}

export const TX_STATES = ['paid', 'pending', 'held', 'refunded'] as const
export type TxState = (typeof TX_STATES)[number]

export const TX_STATE_LABEL: Record<TxState, string> = { paid: 'Paid', pending: 'Pending', held: 'Held', refunded: 'Refunded' }

type TxFlags = { payStatus: boolean; refundedAt?: Date | string | null; heldReason?: string | null }

export function txState(t: TxFlags): TxState {
  if (t.refundedAt) return 'refunded'
  if (t.payStatus) return 'paid'
  if (t.heldReason) return 'held'
  return 'pending'
}

export const heldReasonText = (reason: string | null | undefined) =>
  (HELD_REASONS as readonly string[]).includes(reason ?? '') ? HELD_REASON_TEXT[reason as HeldReason] : 'Not counted'

/** Why an admin edit can't set this payment's paid flag, or null when it can. */
export function txEditProblem(current: TxFlags, nextPayStatus: boolean): string | null {
  if (current.refundedAt && nextPayStatus) {
    return 'This payment was refunded through Paystack, so it can’t be counted again. Record a new transaction if the voter paid again.'
  }
  return null
}
