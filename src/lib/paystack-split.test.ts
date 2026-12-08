import { describe, expect, it } from 'vitest'
import { paystackSplit } from './paystack-split'

describe('paystackSplit', () => {
  it('sends settlement to the subaccount, which bears the fees', () => {
    expect(paystackSplit(' ACCT_pc6402hhgu6lyk8 ')).toEqual({ subaccount: 'ACCT_pc6402hhgu6lyk8', bearer: 'subaccount' })
  })
  it('adds nothing when unset or malformed', () => {
    expect(paystackSplit(undefined)).toEqual({})
    expect(paystackSplit('')).toEqual({})
    expect(paystackSplit('pc6402hhgu6lyk8')).toEqual({})
    expect(paystackSplit('ACCT_x"; drop')).toEqual({})
  })
})
