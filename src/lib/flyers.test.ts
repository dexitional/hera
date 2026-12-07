import { describe, expect, it } from 'vitest'
import { asFlyerEngine, asFlyerFormat, asFlyerKind, asInspirationKind, countdownLabel, daysUntil, nomineeVoting, siteHost } from './flyers'

describe('flyer helpers', () => {
  it('counts whole GMT calendar days, not 24-hour blocks', () => {
    const now = new Date('2026-12-07T23:30:00Z')
    expect(daysUntil(new Date('2026-12-08T00:10:00Z'), now)).toBe(1)
    expect(daysUntil(new Date('2026-12-12T18:00:00Z'), now)).toBe(5)
    expect(daysUntil(new Date('2026-12-07T01:00:00Z'), now)).toBe(0)
  })

  it('writes the countdown line, and nothing once the date has passed', () => {
    const now = new Date('2026-12-07T10:00:00Z')
    expect(countdownLabel(new Date('2026-12-12T20:00:00Z'), now)).toBe('5 DAYS TO GO')
    expect(countdownLabel(new Date('2026-12-08T20:00:00Z'), now)).toBe('1 DAY TO GO')
    expect(countdownLabel(new Date('2026-12-07T20:00:00Z'), now)).toBe("IT'S TODAY")
    expect(countdownLabel(new Date('2026-12-06T20:00:00Z'), now)).toBeNull()
  })

  it('prints a clean host', () => {
    expect(siteHost('https://www.heravote.com/')).toBe('heravote.com')
    expect(siteHost('http://localhost:3000')).toBe('localhost:3000')
    expect(siteHost('vote.example.org')).toBe('vote.example.org')
    expect(siteHost('')).toBe('heravote.com')
  })

  it('gives the exact voting details for a nominee', () => {
    expect(nomineeVoting(' g0716 ', 'heravote.com')).toEqual({
      code: 'G0716', shortcode: '*928*330#', dial: '*928*330*1*0716#', url: 'heravote.com/nominee/G0716',
    })
    expect(nomineeVoting('3445', 'heravote.com').dial).toBe('*928*330*1*3445#')
  })

  it('only accepts known values', () => {
    expect(asFlyerKind('nominee')).toBe('nominee')
    expect(asFlyerKind('poster')).toBeNull()
    expect(asFlyerFormat('story')).toBe('story')
    expect(asFlyerFormat('banner')).toBeNull()
    expect(asFlyerEngine('gemini')).toBe('gemini')
    expect(asFlyerEngine('midjourney')).toBeNull()
    expect(asInspirationKind('countdown')).toBe('countdown')
    expect(asInspirationKind('x')).toBe('any')
  })
})
