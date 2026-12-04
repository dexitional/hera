import { describe, expect, it } from 'vitest'
import { columnFor, mapColumns, stageNominees } from './nominee-import'

const categories = [
  { id: 'c1', name: 'Artist of the Year', code: 'AOY' },
  { id: 'c2', name: 'Best Dancer', code: 'BD' },
]

describe('columns', () => {
  it('matches forgiving header names and ignores unknown ones', () => {
    expect(columnFor(' Nominee Name ')).toBe('name')
    expect(columnFor('Phone_Number')).toBe('phone')
    expect(columnFor('Category Code')).toBe('category')
    expect(columnFor('Notes')).toBeNull()
    expect(mapColumns([{ 'Full Name': ' Ama ', Notes: 'x', Code: 1004 }])).toEqual([{ name: 'Ama', code: '1004' }])
  })
})

describe('stageNominees for a Dinner / Awards event', () => {
  const opts = { withCategories: true, categories, defaultCategoryId: null, takenCodes: new Set(['1001']) }

  it('accepts good rows, matching categories by name or code', () => {
    const [a, b] = stageNominees(
      [
        { name: 'Ama Mensah', tagline: 'Singer', category: 'artist of the year', phone: '+233 24 123 4567', order: '2' },
        { name: 'Kofi', category: 'BD', code: 'a3243' },
      ],
      opts,
    )
    expect(a).toEqual({ row: 2, name: 'Ama Mensah', tagline: 'Singer', code: null, categoryId: 'c1', categoryName: 'Artist of the Year', phone: '0241234567', order: 2, errors: [] })
    expect(b).toMatchObject({ row: 3, code: 'A3243', categoryId: 'c2', errors: [] })
  })

  it('reports every problem on its row and skips blank lines', () => {
    const staged = stageNominees(
      [
        { name: '', category: 'Nope', phone: '123', order: 'x', code: '1001' },
        {},
        { name: 'B', category: 'BD', code: '2000' },
        { name: 'C', category: 'BD', code: '2000' },
        { name: 'D' },
      ],
      opts,
    )
    expect(staged.map((s) => s.row)).toEqual([2, 4, 5, 6])
    expect(staged[0].errors).toEqual([
      'Name is missing.',
      'Code 1001 is already used by another nominee.',
      'No category called "Nope" in this event.',
      'Phone "123" is not a valid number.',
      'Order "x" must be a whole number.',
    ])
    expect(staged[1].errors).toEqual([])
    expect(staged[2].errors).toEqual(['Code 2000 is also on row 4.'])
    expect(staged[3].errors).toEqual(['Category is missing.'])
  })
})

describe('stageNominees for a pageant / reality show', () => {
  it('ignores the category column and uses the hidden category', () => {
    const [a] = stageNominees([{ name: 'Esi', category: 'whatever' }], { withCategories: false, categories: [], defaultCategoryId: 'hidden', takenCodes: new Set() })
    expect(a).toMatchObject({ categoryId: 'hidden', categoryName: null, errors: [] })
  })
})
