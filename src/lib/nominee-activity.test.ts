import { describe, expect, it } from 'vitest'
import { asShareChannel, asShareItem, cleanShareDetail, describeNomineeShare, describeProfileChanges } from './nominee-activity'

describe('describeNomineeShare', () => {
  it('reads naturally for each kind of share', () => {
    expect(describeNomineeShare('page', 'whatsapp')).toBe('Shared their voting page on WhatsApp')
    expect(describeNomineeShare('poster', 'download')).toBe('Downloaded their campaign poster')
    expect(describeNomineeShare('page', 'copy')).toBe('Copied their voting page link')
    expect(describeNomineeShare('video', 'copy')).toBe('Copied their intro video link')
    expect(describeNomineeShare('ussd', 'copy')).toBe('Copied their USSD code')
    expect(describeNomineeShare('flyer', 'native')).toBe("Shared their campaign flyer from the phone's share menu")
    expect(describeNomineeShare('page', 'email')).toBe('Shared their voting page by email')
    expect(describeNomineeShare('caption', 'whatsapp', 'Final push')).toBe('Shared the "Final push" caption on WhatsApp')
    expect(describeNomineeShare('caption', 'copy', 'Short & sweet')).toBe('Copied the "Short & sweet" caption')
  })
})

describe('share report checks', () => {
  it('accepts only known items and channels', () => {
    expect(asShareItem('poster')).toBe('poster')
    expect(asShareItem('toString')).toBeUndefined()
    expect(asShareItem('passwords')).toBeUndefined()
    expect(asShareChannel('x')).toBe('x')
    expect(asShareChannel('__proto__')).toBeUndefined()
    expect(asShareChannel(5)).toBeUndefined()
  })

  it('keeps short caption names and drops anything else', () => {
    expect(cleanShareDetail('  Final   push ')).toBe('Final push')
    expect(cleanShareDetail('Short & sweet')).toBe('Short & sweet')
    expect(cleanShareDetail('<img src=x onerror=alert(1)>')).toBeUndefined()
    expect(cleanShareDetail('a'.repeat(41))).toBeUndefined()
    expect(cleanShareDetail(null)).toBeUndefined()
  })
})

describe('describeProfileChanges', () => {
  it('lists what changed', () => {
    expect(describeProfileChanges(['name'], false)).toBe('Updated their profile: name')
    expect(describeProfileChanges(['name', 'new photo', 'removed flyer'], false)).toBe('Updated their profile: name, new photo and removed flyer')
  })

  it('says when the nominee completed their profile for the first time', () => {
    expect(describeProfileChanges(['tagline'], true)).toBe('Completed their nominee profile and activated portal access')
  })
})
