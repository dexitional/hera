// Routes a payment's settlement to a Paystack subaccount (set with
// VITE_PAYSTACK_SUBACCOUNT; the code is not secret and is read in the browser
// and on the server). Paystack's fees come out of the subaccount's share, so
// the main account is never charged fees on money it doesn't keep.
// Subaccount codes belong to one mode: a live code is refused with test keys.
export type PaystackSplit = { subaccount?: string; bearer?: 'subaccount' }

export function paystackSplit(code: string | undefined | null): PaystackSplit {
  const value = (code ?? '').trim()
  return /^ACCT_[A-Za-z0-9]+$/.test(value) ? { subaccount: value, bearer: 'subaccount' } : {}
}
