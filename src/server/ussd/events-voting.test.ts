import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const nominee = {
  contestant: { id: 'c1', code: '23445', name: 'Ama Mensah' },
  category: { id: 'cat1', name: 'Best Dancer' },
  event: { id: 'e1', title: 'Campus Awards', unitPrice: 1, isActive: true },
}

// Every query in the module ends in .where(...) and is awaited there.
vi.mock('../../db', () => {
  const chain: any = {}
  for (const m of ['select', 'from', 'innerJoin', 'orderBy', 'limit']) chain[m] = () => chain
  chain.where = () => Promise.resolve([nominee])
  return { db: chain }
})
vi.mock('../../middleware/idempotency', () => ({
  guardTransaction: vi.fn(async () => ({ isAllowed: true })),
  releaseTransactionLock: vi.fn(async () => {}),
}))
vi.mock('../paystack-momo', () => ({ initiateMomoCharge: vi.fn(), submitMomoOtp: vi.fn() }))
// In-memory stand-in for the phone-keyed pending-code store (Redis in the app).
const pendingStore = new Map<string, any>()
vi.mock('./session-store', () => ({
  getPendingOtp: vi.fn(async (phone: string) => pendingStore.get(phone) ?? null),
  setPendingOtp: vi.fn(async (phone: string, p: any) => { pendingStore.set(phone, p) }),
  updatePendingOtp: vi.fn(async (phone: string, p: any) => { if (pendingStore.has(phone)) pendingStore.set(phone, p) }),
  clearPendingOtp: vi.fn(async (phone: string) => { pendingStore.delete(phone) }),
}))

import { initiateMomoCharge, submitMomoOtp } from '../paystack-momo'
import { handleEventsVotingStep, logOtpAge, resumePendingOtp } from './events-voting'
import { releaseTransactionLock } from '../../middleware/idempotency'
import { USSD_SCREEN_LIMIT } from '../../lib/momo-networks'

const charge = vi.mocked(initiateMomoCharge)
const submitOtp = vi.mocked(submitMomoOtp)
const phoneNumber = '233201234567'
const confirm = () =>
  handleEventsVotingStep({ state: { step: 'awaiting_confirm', code: '23445', voteCount: 5 }, latestInput: '1', phoneNumber })
const otpState = { step: 'awaiting_otp' as const, reference: 'ref_1', voteCount: 5, totalAmount: 5, attempts: 0, nomineeName: 'Ama Mensah' }
const { step: _s, ...pendingOf } = otpState

beforeEach(() => {
  charge.mockReset()
  submitOtp.mockReset()
  pendingStore.clear()
  vi.mocked(releaseTransactionLock).mockClear()
})

describe('USSD mobile money charge', () => {
  it('keeps the session open for the Paystack SMS code instead of ending it', async () => {
    charge.mockResolvedValue({ reference: 'ref_1', status: 'send_otp', displayText: 'Please enter OTP' })
    const step = await confirm()
    expect(step.continueSession).toBe(true)
    expect(step.message).toMatch(/Enter it to get your Telecel Cash prompt for GHS 5\.00/)
    expect(step.nextState).toEqual({ ...otpState, sentAt: expect.any(Number) })
  })

  it('submits the code and then tells the voter to approve the prompt', async () => {
    submitOtp.mockResolvedValue({ reference: 'ref_1', status: 'pay_offline', displayText: 'Approve on your phone' })
    const step = await handleEventsVotingStep({ state: otpState, latestInput: ' 123 456 ', phoneNumber })
    expect(submitOtp).toHaveBeenCalledWith('ref_1', '123456')
    expect(step.continueSession).toBe(false)
    expect(step.message).toMatch(/^Approve the Telecel Cash prompt with your PIN to pay GHS 5\.00 for 5 votes/)
    expect(step.message).toMatch(/Dial \*110#/)
  })

  it('treats a pending reply from submit_otp as waiting for approval', async () => {
    submitOtp.mockResolvedValue({ reference: 'ref_1', status: 'pending', displayText: undefined })
    const step = await handleEventsVotingStep({ state: otpState, latestInput: '123456', phoneNumber })
    expect(step.message).toMatch(/^Approve the Telecel Cash prompt/)
  })

  it('allows one retry for a rejected code, then ends the session', async () => {
    submitOtp.mockResolvedValue({ reference: 'ref_1', status: 'send_otp', displayText: 'Invalid OTP' })
    const first = await handleEventsVotingStep({ state: otpState, latestInput: '111111', phoneNumber })
    expect(first.continueSession).toBe(true)
    expect(first.nextState).toEqual({ ...otpState, attempts: 1 })
    const second = await handleEventsVotingStep({ state: first.nextState!, latestInput: '222222', phoneNumber })
    expect(second.continueSession).toBe(false)
    expect(second.message).toMatch(/not accepted/)
  })

  it('asks again for input that is not a code, without calling Paystack', async () => {
    const step = await handleEventsVotingStep({ state: otpState, latestInput: 'abc', phoneNumber })
    expect(submitOtp).not.toHaveBeenCalled()
    expect(step.continueSession).toBe(true)
    expect(step.nextState).toEqual({ ...otpState, attempts: 1 })
  })

  it('shows Paystack’s reason when the code step fails outright', async () => {
    submitOtp.mockResolvedValue({ reference: 'ref_1', status: 'failed', displayText: 'Transaction reference is invalid' })
    const step = await handleEventsVotingStep({ state: otpState, latestInput: '123456', phoneNumber })
    expect(step).toEqual({ message: 'Transaction reference is invalid', continueSession: false })
  })

  it('still ends with the approval message when no code is needed', async () => {
    charge.mockResolvedValue({ reference: 'ref_2', status: 'pay_offline', displayText: 'Approve' })
    const step = await confirm()
    expect(step.continueSession).toBe(false)
    expect(step.message).toMatch(/^Approve the Telecel Cash prompt/)
  })
})

describe('USSD messages per network', () => {
  const nets = [
    { phone: '233241234567', wallet: 'MTN MoMo', hint: /\*170# > 6 My Wallet > 3 My Approvals/ },
    { phone: '233501234567', wallet: 'Telecel Cash', hint: /Dial \*110#/ },
    { phone: '233271234567', wallet: 'AT Money', hint: /Dial \*110#/ },
  ]
  for (const net of nets) {
    it(`tells a ${net.wallet} voter how to approve, within one USSD screen`, async () => {
      charge.mockResolvedValue({ reference: 'ref_3', status: 'pay_offline', displayText: 'Approve' })
      const step = await handleEventsVotingStep({ state: { step: 'awaiting_confirm', code: '23445', voteCount: 1000 }, latestInput: '1', phoneNumber: net.phone })
      expect(step.message).toContain(`Approve the ${net.wallet} prompt with your PIN`)
      expect(step.message).toMatch(net.hint)
      expect(step.message).toContain('1000 votes')
      expect(step.message.length).toBeLessThanOrEqual(USSD_SCREEN_LIMIT)
    })
    it(`names ${net.wallet} on the confirm screen`, async () => {
      const step = await handleEventsVotingStep({ state: { step: 'awaiting_votes', code: '23445' }, latestInput: '1', phoneNumber: net.phone })
      expect(step.message).toBe(`1 vote for Ama Mensah\nTotal: GHS 1.00\nPay with ${net.wallet} on this number.\n\n1. Confirm & Pay\n2. Cancel`)
    })
  }

  it('confirms a cancel ends without charging', async () => {
    const step = await handleEventsVotingStep({ state: { step: 'awaiting_confirm', code: '23445', voteCount: 5 }, latestInput: '2', phoneNumber })
    expect(charge).not.toHaveBeenCalled()
    expect(step).toEqual({ message: 'Vote cancelled. You have not been charged.', continueSession: false })
  })
})

describe('resuming a vote after the session drops', () => {
  it('keeps the charge by phone number when Paystack asks for a code', async () => {
    charge.mockResolvedValue({ reference: 'ref_1', status: 'send_otp', displayText: 'Please enter OTP' })
    const step = await confirm()
    expect(pendingStore.get(phoneNumber)).toEqual({ ...pendingOf, sentAt: expect.any(Number) })
    expect(step.message).toContain('Screen closed? Dial *928*330# again to enter it.')
  })

  it('offers the pending charge on the next dial', async () => {
    pendingStore.set(phoneNumber, pendingOf)
    const step = await resumePendingOtp(phoneNumber)
    expect(step).toEqual({
      message: 'Pending vote: 5 votes for Ama Mensah\nGHS 5.00\n\nEnter the Paystack SMS code:\n0. Cancel & start over',
      continueSession: true,
      nextState: { ...otpState, resumed: true },
    })
  })

  it('offers nothing when no charge is pending', async () => {
    expect(await resumePendingOtp(phoneNumber)).toBeNull()
  })

  it('submits a resumed code against the original charge and clears it', async () => {
    pendingStore.set(phoneNumber, pendingOf)
    const resumed = await resumePendingOtp(phoneNumber)
    submitOtp.mockResolvedValue({ reference: 'ref_1', status: 'pay_offline', displayText: 'Approve' })
    const step = await handleEventsVotingStep({ state: resumed!.nextState!, latestInput: '123456', phoneNumber })
    expect(submitOtp).toHaveBeenCalledWith('ref_1', '123456')
    expect(charge).not.toHaveBeenCalled()
    expect(step.message).toMatch(/^Approve the Telecel Cash prompt/)
    expect(pendingStore.has(phoneNumber)).toBe(false)
  })

  it('counts a wrong code across sessions, then drops the charge and lock', async () => {
    pendingStore.set(phoneNumber, pendingOf)
    submitOtp.mockResolvedValue({ reference: 'ref_1', status: 'send_otp', displayText: 'Invalid OTP' })
    const first = await handleEventsVotingStep({ state: otpState, latestInput: '111111', phoneNumber })
    expect(pendingStore.get(phoneNumber).attempts).toBe(1)
    // Session dropped; the redial resumes with the attempt already counted.
    const resumed = await resumePendingOtp(phoneNumber)
    expect(resumed!.nextState).toEqual({ ...first.nextState, resumed: true })
    const second = await handleEventsVotingStep({ state: resumed!.nextState!, latestInput: '222222', phoneNumber })
    expect(second.continueSession).toBe(false)
    expect(pendingStore.has(phoneNumber)).toBe(false)
    expect(releaseTransactionLock).toHaveBeenCalledWith(phoneNumber)
  })

  it('keeps the charge when Paystack can’t be reached, so the code can be retried', async () => {
    pendingStore.set(phoneNumber, pendingOf)
    submitOtp.mockRejectedValue(new Error('network down'))
    const step = await handleEventsVotingStep({ state: otpState, latestInput: '123456', phoneNumber })
    expect(step.message).toBe('Could not check the code right now. Dial *928*330# again in a minute to enter it.')
    expect(pendingStore.get(phoneNumber)).toEqual(pendingOf)
  })

  it('fits the code and resume screens on one USSD screen', async () => {
    const longName = 'Nana Akosua Boatemaa Owusu-Ansah'
    pendingStore.set(phoneNumber, { ...pendingOf, voteCount: 1000, totalAmount: 1000, nomineeName: longName })
    const resumed = await resumePendingOtp(phoneNumber)
    expect(resumed!.message.length).toBeLessThanOrEqual(USSD_SCREEN_LIMIT)
    charge.mockResolvedValue({ reference: 'ref_9', status: 'send_otp', displayText: '' })
    const ask = await handleEventsVotingStep({ state: { step: 'awaiting_confirm', code: '23445', voteCount: 1000 }, latestInput: '1', phoneNumber })
    expect(ask.message.length).toBeLessThanOrEqual(USSD_SCREEN_LIMIT)
  })
})

describe('code-age logging', () => {
  it('logs how old the code was, the network and the outcome, without the phone', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    submitOtp.mockResolvedValue({ reference: 'ref_1', status: 'send_otp', displayText: 'OTP has expired' })
    const state = { ...otpState, sentAt: Date.now() - 95_000, resumed: true }
    await handleEventsVotingStep({ state, latestInput: '123456', phoneNumber })
    expect(info).toHaveBeenCalledTimes(1)
    const line = String(info.mock.calls[0][0])
    expect(line.startsWith('[ussd-otp-age] ')).toBe(true)
    const entry = JSON.parse(line.slice('[ussd-otp-age] '.length))
    expect(entry).toMatchObject({ network: 'vod', outcome: 'send_otp', attempt: 1, resumed: true, reason: 'OTP has expired', reference: 'ref_1' })
    expect(entry.ageSec).toBeGreaterThanOrEqual(95)
    expect(entry.ageSec).toBeLessThan(100)
    expect(line).not.toContain('201234567')
    info.mockRestore()
  })

  it('logs a null age for codes sent before sentAt existed', () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    logOtpAge({ reference: 'ref_old', attempts: 0 }, 'mtn', 'pay_offline')
    expect(JSON.parse(String(info.mock.calls[0][0]).slice(15))).toMatchObject({ ageSec: null, network: 'mtn', resumed: false })
    info.mockRestore()
  })

  it('logs Paystack being unreachable as an error outcome', async () => {
    const info = vi.spyOn(console, 'info').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    submitOtp.mockRejectedValue(new Error('network down'))
    await handleEventsVotingStep({ state: { ...otpState, sentAt: Date.now() }, latestInput: '123456', phoneNumber })
    expect(String(info.mock.calls[0][0])).toContain('"outcome":"error"')
    vi.restoreAllMocks()
  })
})

describe('slow Paystack responses', () => {
  // A promise the test resolves or rejects when it wants Paystack to answer.
  function deferred<T>() {
    let resolve!: (v: T) => void, reject!: (e: any) => void
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej })
    return { promise, resolve, reject }
  }
  const flush = () => vi.advanceTimersByTimeAsync(0)
  const lock = vi.mocked(releaseTransactionLock)

  beforeEach(() => {
    vi.useFakeTimers()
    vi.spyOn(console, 'info').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('answers the gateway within 5s and saves a late SMS-code request for the redial', async () => {
    const paystack = deferred<any>()
    charge.mockReturnValue(paystack.promise)
    const pendingStep = confirm()
    await vi.advanceTimersByTimeAsync(5000)
    const step = await pendingStep
    expect(step.continueSession).toBe(false)
    expect(step.message).toBe('Your GHS 5.00 payment is being set up.\nApprove the Telecel Cash prompt with your PIN when it pops up.\nGot a Paystack SMS code instead? Dial *928*330# to enter it.')
    expect(pendingStore.has(phoneNumber)).toBe(false)

    paystack.resolve({ reference: 'ref_late', status: 'send_otp', displayText: '' })
    await flush()
    expect(pendingStore.get(phoneNumber)).toMatchObject({ reference: 'ref_late', voteCount: 5, totalAmount: 5, attempts: 0, nomineeName: 'Ama Mensah' })
    const resumed = await resumePendingOtp(phoneNumber)
    expect(resumed!.message).toMatch(/^Pending vote: 5 votes for Ama Mensah/)
    expect(String(vi.mocked(console.info).mock.calls.at(-1)?.[0])).toMatch(/^\[ussd-charge\] .*"outcome":"send_otp","late":true/)
  })

  it('frees the lock when a late charge is declined', async () => {
    const paystack = deferred<any>()
    charge.mockReturnValue(paystack.promise)
    const pendingStep = confirm()
    await vi.advanceTimersByTimeAsync(5000)
    await pendingStep
    expect(lock).not.toHaveBeenCalled()
    paystack.reject(new Error('Declined'))
    await flush()
    expect(lock).toHaveBeenCalledWith(phoneNumber)
    expect(pendingStore.has(phoneNumber)).toBe(false)
  })

  it('keeps the lock when Paystack never answered (a charge may exist)', async () => {
    const paystack = deferred<any>()
    charge.mockReturnValue(paystack.promise)
    const pendingStep = confirm()
    await vi.advanceTimersByTimeAsync(5000)
    await pendingStep
    paystack.reject(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))
    await flush()
    expect(lock).not.toHaveBeenCalled()
  })

  it('does nothing extra when a late charge sends the prompt', async () => {
    const paystack = deferred<any>()
    charge.mockReturnValue(paystack.promise)
    const pendingStep = confirm()
    await vi.advanceTimersByTimeAsync(5000)
    await pendingStep
    paystack.resolve({ reference: 'ref_ok', status: 'pay_offline', displayText: '' })
    await flush()
    expect(pendingStore.has(phoneNumber)).toBe(false)
    expect(lock).not.toHaveBeenCalled()
  })

  it('still replies in the same session when Paystack is quick', async () => {
    charge.mockImplementation(() => new Promise((res) => setTimeout(() => res({ reference: 'ref_fast', status: 'send_otp', displayText: '' }), 4000)))
    const pendingStep = confirm()
    await vi.advanceTimersByTimeAsync(4000)
    const step = await pendingStep
    expect(step.continueSession).toBe(true)
    expect(step.message).toMatch(/^Paystack has sent you a code by SMS/)
  })

  it('answers within 5s when the code submission is slow, and counts a late refusal', async () => {
    pendingStore.set(phoneNumber, pendingOf)
    const paystack = deferred<any>()
    submitOtp.mockReturnValue(paystack.promise)
    const pendingStep = handleEventsVotingStep({ state: otpState, latestInput: '123456', phoneNumber })
    await vi.advanceTimersByTimeAsync(5000)
    const step = await pendingStep
    expect(step.continueSession).toBe(false)
    expect(step.message).toMatch(/^Code sent to Paystack\.\nApprove the Telecel Cash prompt/)
    paystack.resolve({ reference: 'ref_1', status: 'send_otp', displayText: 'Invalid OTP' })
    await flush()
    expect(pendingStore.get(phoneNumber).attempts).toBe(1)
  })

  it('clears the pending code when a late submission is accepted', async () => {
    pendingStore.set(phoneNumber, pendingOf)
    const paystack = deferred<any>()
    submitOtp.mockReturnValue(paystack.promise)
    const pendingStep = handleEventsVotingStep({ state: otpState, latestInput: '123456', phoneNumber })
    await vi.advanceTimersByTimeAsync(5000)
    await pendingStep
    paystack.resolve({ reference: 'ref_1', status: 'pay_offline', displayText: '' })
    await flush()
    expect(pendingStore.has(phoneNumber)).toBe(false)
  })

  it('fits the late replies on one USSD screen on every network', async () => {
    for (const phone of ['233241234567', '233501234567', '233271234567']) {
      charge.mockReturnValue(new Promise(() => {}))
      const p1 = handleEventsVotingStep({ state: { step: 'awaiting_confirm', code: '23445', voteCount: 1000 }, latestInput: '1', phoneNumber: phone })
      await vi.advanceTimersByTimeAsync(5000)
      expect((await p1).message.length).toBeLessThanOrEqual(USSD_SCREEN_LIMIT)
      submitOtp.mockReturnValue(new Promise(() => {}))
      const p2 = handleEventsVotingStep({ state: otpState, latestInput: '123456', phoneNumber: phone })
      await vi.advanceTimersByTimeAsync(5000)
      expect((await p2).message.length).toBeLessThanOrEqual(USSD_SCREEN_LIMIT)
    }
  })
})
