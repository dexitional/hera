import { describe, expect, it } from 'vitest'
import { howToVoteMessage, parseDialShortcut } from './router'
import { USSD_SCREEN_LIMIT } from '#/lib/momo-networks'

describe('parseDialShortcut', () => {
  it('reads the options after the platform shortcode', () => {
    expect(parseDialShortcut('*928*330#')).toEqual([])
    expect(parseDialShortcut('*928*330*1#')).toEqual(['1'])
    expect(parseDialShortcut('*928*330*1*23445#')).toEqual(['1', '23445'])
    expect(parseDialShortcut(' *928*330*1*3243# ')).toEqual(['1', '3243'])
  })
  it('accepts gateways that send only the extra part', () => {
    expect(parseDialShortcut('1*23445')).toEqual(['1', '23445'])
    expect(parseDialShortcut('')).toEqual([])
  })
})

import { ussdDialFor } from '#/lib/utils'

describe('ussdDialFor', () => {
  it('dials digit codes in full and letter codes by their last 4 digits', () => {
    expect(ussdDialFor('23445')).toBe('*928*330*1*23445#')
    expect(ussdDialFor('a3243')).toBe('*928*330*1*3243#')
  })
  it('round-trips through the USSD parser', () => {
    expect(parseDialShortcut(ussdDialFor('23445'))).toEqual(['1', '23445'])
    expect(parseDialShortcut(ussdDialFor('A3243'))).toEqual(['1', '3243'])
  })
  it('dials 4-digit codes in full', () => {
    expect(ussdDialFor('1004')).toBe('*928*330*1*1004#')
    expect(parseDialShortcut(ussdDialFor('1004'))).toEqual(['1', '1004'])
  })
})

describe('howToVoteMessage', () => {
  it('gives MTN voters the *170# approvals path', () => {
    const msg = howToVoteMessage('233241234567')
    expect(msg).toContain('Approve MTN MoMo prompt')
    expect(msg).toContain('*170# > 6 My Wallet > 3 My Approvals')
  })
  it('mentions the Paystack SMS code on every network', () => {
    for (const phone of ['0241234567', '0501234567', '0271234567']) {
      expect(howToVoteMessage(phone)).toContain('3. Enter SMS code if sent')
    }
  })
  it('names each network\'s wallet', () => {
    expect(howToVoteMessage('0501234567')).toContain('Approve Telecel Cash prompt')
    expect(howToVoteMessage('0271234567')).toContain('Approve AT Money prompt')
  })
  it('fits one USSD screen on every network', () => {
    for (const phone of ['0241234567', '0501234567', '0271234567']) {
      expect(howToVoteMessage(phone).length).toBeLessThanOrEqual(USSD_SCREEN_LIMIT)
    }
  })
})
