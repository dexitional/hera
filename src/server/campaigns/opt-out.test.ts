import { beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('../../db', () => ({ db: {} }))

describe('opt-out tokens', () => {
  beforeAll(() => { process.env.BETTER_AUTH_SECRET = 'test-secret-for-opt-out-tokens' })

  it('round-trips the channel and address', async () => {
    const { optOutToken, readOptOutToken, unsubscribeUrl } = await import('./opt-out')
    const t = optOutToken('email', 'ama@example.com')
    expect(readOptOutToken(t)).toEqual({ channel: 'email', address: 'ama@example.com' })
    expect(unsubscribeUrl('https://x.test/', 'email', 'ama@example.com')).toBe(`https://x.test/unsubscribe?t=${encodeURIComponent(t)}`)
  })

  it('rejects tampered or foreign tokens', async () => {
    const { optOutToken, readOptOutToken } = await import('./opt-out')
    const t = optOutToken('email', 'ama@example.com')
    const forged = Buffer.from('email:kofi@example.com').toString('base64url') + '.' + t.split('.')[1]
    expect(readOptOutToken(forged)).toBeNull()
    expect(readOptOutToken('garbage')).toBeNull()
    expect(readOptOutToken(undefined)).toBeNull()
    const badChannel = Buffer.from('fax:123').toString('base64url')
    expect(readOptOutToken(`${badChannel}.${t.split('.')[1]}`)).toBeNull()
  })
})
