import { describe, expect, it } from 'vitest'
import { heldReasonText, txEditProblem, txState } from './transaction-state'

describe('transaction state', () => {
  it('turns the flags into one state', () => {
    expect(txState({ payStatus: true })).toBe('paid')
    expect(txState({ payStatus: false })).toBe('pending')
    expect(txState({ payStatus: false, heldReason: 'event_closed' })).toBe('held')
    expect(txState({ payStatus: false, refundedAt: new Date() })).toBe('refunded')
    // A refund wins over everything else, even a held payment.
    expect(txState({ payStatus: false, heldReason: 'amount_mismatch', refundedAt: '2026-12-09T10:00:00Z' })).toBe('refunded')
  })

  it('never lets a refunded payment be counted again', () => {
    expect(txEditProblem({ payStatus: false, refundedAt: new Date() }, true)).toMatch(/refunded/)
    expect(txEditProblem({ payStatus: false, refundedAt: new Date() }, false)).toBeNull()
    expect(txEditProblem({ payStatus: false, heldReason: 'event_closed' }, true)).toBeNull()
    expect(txEditProblem({ payStatus: true }, false)).toBeNull()
  })

  it('explains why a payment is held', () => {
    expect(heldReasonText('event_closed')).toBe('Paid after voting closed')
    expect(heldReasonText('category_off')).toBe('Paid after its category was turned off')
    expect(heldReasonText('nonsense')).toBe('Not counted')
  })
})
