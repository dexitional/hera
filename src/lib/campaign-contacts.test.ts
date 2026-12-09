import { describe, expect, it } from 'vitest'
import { cleanGroupName, contactsFromSheet } from './campaign-contacts'

describe('contactsFromSheet', () => {
  it('finds name, phone and email columns by header and normalises them', () => {
    const r = contactsFromSheet([
      { 'Full Name': ' Ama  Mensah ', 'Mobile No.': '+233 24 123 4567', 'E-mail': ' AMA@Example.com ' },
      { 'Full Name': 'Kofi', 'Mobile No.': '020-123-4567', 'E-mail': '' },
      { 'Full Name': 'Esi', 'Mobile No.': '', 'E-mail': 'esi@example.com' },
    ])
    expect(r.columns).toEqual({ name: 'Full Name', phone: 'Mobile No.', email: 'E-mail' })
    expect(r.contacts).toEqual([
      { name: 'Ama Mensah', phone: '0241234567', email: 'ama@example.com' },
      { name: 'Kofi', phone: '0201234567', email: null },
      { name: 'Esi', phone: null, email: 'esi@example.com' },
    ])
    expect(r.invalid).toBe(0)
  })

  it('works without telling headers, by what the values look like', () => {
    const r = contactsFromSheet([
      { A: 'Ama', B: '0241234567', C: 'ama@example.com' },
      { A: 'Kofi', B: '0201234567', C: 'kofi@example.com' },
    ])
    expect(r.columns).toMatchObject({ phone: 'B', email: 'C' })
    expect(r.contacts.map((c) => c.phone)).toEqual(['0241234567', '0201234567'])
  })

  it('counts rows with no usable phone or email as invalid, but not blank rows', () => {
    const r = contactsFromSheet([
      { Name: 'Bad', Phone: '12', Email: 'not-an-email' },
      { Name: '', Phone: '', Email: '' },
      { Name: 'Good', Phone: '0241234567', Email: '' },
    ])
    expect(r.contacts).toHaveLength(1)
    expect(r.invalid).toBe(1)
  })

  it('keeps each phone and each email once', () => {
    const r = contactsFromSheet([
      { Name: 'A', Phone: '0241234567', Email: 'a@x.com' },
      { Name: 'A again', Phone: '233241234567', Email: 'A@X.com' },
      { Name: 'B', Phone: '0241234567', Email: 'b@x.com' },
    ])
    expect(r.duplicates).toBe(1)
    // The third row's phone is taken already; its new email is kept.
    expect(r.contacts).toEqual([
      { name: 'A', phone: '0241234567', email: 'a@x.com' },
      { name: 'B', phone: null, email: 'b@x.com' },
    ])
  })

  it('handles an empty sheet', () => {
    expect(contactsFromSheet([])).toEqual({ contacts: [], invalid: 0, duplicates: 0, columns: {} })
  })
})

describe('cleanGroupName', () => {
  it('trims and caps the name', () => {
    expect(cleanGroupName('  Church   members ')).toBe('Church members')
    expect(cleanGroupName('   ')).toBeNull()
    expect(cleanGroupName('x'.repeat(200))?.length).toBe(80)
  })
})
