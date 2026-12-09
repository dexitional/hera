import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// The settings read hits the database: make it fail so defaults (Arkesel) are used.
vi.mock('../db', () => ({ db: { select: () => { throw new Error('no db in tests') } } }))

describe('sendSmsMessage sends plain text', () => {
  const env = { ...process.env }
  beforeEach(() => {
    Object.assign(process.env, { SMS_API_URL: 'https://sms.test', SMS_API_KEY: 'k', SMS_SENDER_ID: 'Heravote', SMS_PROVIDER: 'arkesel' })
    vi.spyOn(console, 'error').mockImplementation(() => {})
  })
  afterEach(() => { process.env = { ...env }; vi.restoreAllMocks(); vi.unstubAllGlobals() })

  it('converts emoji, curly quotes and cedi signs before posting', async () => {
    const posted: any[] = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: any) => {
      posted.push(JSON.parse(init.body))
      return new Response(JSON.stringify({ status: 'success' }), { status: 200, headers: { 'content-type': 'application/json' } })
    }))
    const { sendSmsMessage } = await import('./sms-gateway')
    const res = await sendSmsMessage('0241234567', 'Ama’s night 🎉 – vote GH₵1 “now”')
    expect(res.ok).toBe(true)
    expect(posted[0].message).toBe('Ama\'s night - vote GHS 1 "now"')
  })
})
