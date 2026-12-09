import { describe, expect, it } from 'vitest'
import { asAudiences, asChannels, asIds, campaignProblem, campaignSmsText, campaignTargets, MAX_CAMPAIGN_TARGETS, normalizeEmail, shortHost } from './campaigns'
import { smsLength } from './bulk-sms'

const draft = { name: 'Promo', channels: ['sms' as const], audiences: ['users' as const], smsMessage: 'Hi', emailSubject: '', emailBody: '' }

describe('campaign rules', () => {
  it('keeps only known channels and audiences', () => {
    expect(asChannels(['email', 'fax', 'sms'])).toEqual(['sms', 'email'])
    expect(asAudiences(['nominees', 'x'])).toEqual(['nominees'])
    expect(asChannels('sms')).toEqual([])
  })

  it('adds a plain-text opt-out line to every SMS', () => {
    const t = campaignSmsText('Vote “now” 🎉', 'heravote.com')
    expect(t).toBe('Vote "now"\nSTOP: heravote.com/stop')
    expect(smsLength(t).encoding).toBe('GSM')
  })

  it('explains what is missing', () => {
    expect(campaignProblem({ ...draft, name: ' ' }, 'h.com')).toMatch(/name/)
    expect(campaignProblem({ ...draft, channels: [] }, 'h.com')).toMatch(/SMS, email or both/)
    expect(campaignProblem({ ...draft, audiences: [] }, 'h.com')).toMatch(/who to send/)
    expect(campaignProblem({ ...draft, channels: ['email'], audiences: ['nominees'] }, 'h.com')).toMatch(/only be reached by SMS/)
    expect(campaignProblem({ ...draft, smsMessage: '' }, 'h.com')).toMatch(/SMS message/)
    expect(campaignProblem({ ...draft, smsMessage: 'x'.repeat(700) }, 'h.com')).toMatch(/pages long/)
    expect(campaignProblem({ ...draft, channels: ['email'], emailSubject: 'S' }, 'h.com')).toMatch(/email message/)
    expect(campaignProblem(draft, 'h.com')).toBeNull()
    expect(campaignProblem({ ...draft, channels: ['sms', 'email'], emailSubject: 'S', emailBody: 'Body' }, 'h.com')).toBeNull()
  })

  it('normalises emails and hosts', () => {
    expect(normalizeEmail('  Ama@Example.COM ')).toBe('ama@example.com')
    expect(normalizeEmail('not-an-email')).toBeNull()
    expect(shortHost('https://www.heravote.com/')).toBe('heravote.com')
    expect(shortHost('http://localhost:3200')).toBe('localhost:3200')
  })

  it('narrows only the audiences that can be narrowed', () => {
    const a = '0190a1b2-0000-7000-8000-000000000001'
    const b = '0190A1B2-0000-7000-8000-000000000002'
    expect(asIds([a, a, b, 'x', null, "1' or 1=1"])).toEqual([a, b.toLowerCase()])
    expect(asIds('nope')).toEqual([])
    const raw = { electionIds: [a], eventIds: [b] }
    expect(campaignTargets(['users'], raw)).toEqual({ electionIds: [], eventIds: [], contactGroupIds: [] })
    expect(campaignTargets(['election_voters'], raw)).toEqual({ electionIds: [a], eventIds: [], contactGroupIds: [] })
    expect(campaignTargets(['nominees'], raw)).toEqual({ electionIds: [], eventIds: [b.toLowerCase()], contactGroupIds: [] })
    expect(campaignTargets(['event_voters', 'election_voters'], raw)).toEqual({ electionIds: [a], eventIds: [b.toLowerCase()], contactGroupIds: [] })
  })

  it('caps how many elections or events one campaign targets', () => {
    const many = Array.from({ length: MAX_CAMPAIGN_TARGETS + 1 }, (_, i) => `0190a1b2-0000-7000-8000-${String(i).padStart(12, '0')}`)
    expect(campaignProblem({ ...draft, audiences: ['election_voters'], electionIds: many }, 'h.com')).toMatch(/elections or fewer/)
    expect(campaignProblem({ ...draft, audiences: ['nominees'], eventIds: many.slice(1) }, 'h.com')).toBeNull()
  })
})

describe('reusing a sent campaign', () => {
  it('drops the opt-out line from a sent SMS', async () => {
    const { withoutOptOut, campaignSmsText } = await import('./campaigns')
    expect(withoutOptOut(campaignSmsText('Hello\nthere', 'heravote.com'))).toBe('Hello\nthere')
    expect(withoutOptOut('No footer')).toBe('No footer')
  })
  it('rebuilds the composer message and spots a separate SMS', async () => {
    const { reusableMessage, campaignSmsText } = await import('./campaigns')
    const { richTextToPlain } = await import('./rich-text')
    const html = '<h2>Big news</h2><p>Vote on <strong>Heravote</strong></p>'
    // SMS was the message's plain text: no separate SMS
    expect(reusableMessage({ emailBody: html, smsMessage: campaignSmsText(richTextToPlain(html), 'h.com') })).toEqual({ message: html, smsOwn: null })
    // A different, shorter SMS is kept as the separate SMS
    expect(reusableMessage({ emailBody: html, smsMessage: campaignSmsText('Short one', 'h.com') })).toEqual({ message: html, smsOwn: 'Short one' })
    // SMS only: its words become the message, one paragraph per line
    const r = reusableMessage({ emailBody: null, smsMessage: campaignSmsText('Line 1\nLine <2> & more', 'h.com') })
    expect(r).toEqual({ message: '<p>Line 1</p><p>Line &lt;2&gt; &amp; more</p>', smsOwn: null })
    expect(richTextToPlain(r.message)).toBe('Line 1\nLine <2> & more')
    // Email only, older plain-text body
    expect(reusableMessage({ emailBody: 'Hi\n\nBye', smsMessage: null })).toEqual({ message: '<p>Hi</p><p></p><p>Bye</p>', smsOwn: null })
  })
})
