import { normalizePhone } from './phone'
import { isValidNomineeCode, normalizeNomineeCode } from './contestant-codes'

// Staging nominees from a spreadsheet (Excel or CSV): column matching and
// row checks. Pure, so the server can re-check exactly what the admin saw in
// the preview before anything is saved.
//
// Columns (any order, header names are forgiving):
//   name      required
//   tagline   optional short description
//   code      optional; blank -> the next 4-digit code is given on import
//   category  Dinner / Awards events: the category name or code (required)
//             Pageants and reality shows: ignored
//   phone     optional, the nominee's own number (portal invite)
//   order     optional sort number

export const IMPORT_MAX_ROWS = 1000
export const IMPORT_COLUMNS = ['name', 'tagline', 'code', 'category', 'phone', 'order'] as const
type Column = (typeof IMPORT_COLUMNS)[number]

const HEADER_ALIASES: Record<string, Column> = {
  name: 'name', 'full name': 'name', 'nominee name': 'name', 'contestant name': 'name', nominee: 'name', contestant: 'name',
  tagline: 'tagline', description: 'tagline', bio: 'tagline', 'short description': 'tagline',
  code: 'code', 'nominee code': 'code', 'contestant code': 'code', 'voting code': 'code',
  category: 'category', 'category name': 'category', 'category code': 'category', award: 'category',
  phone: 'phone', 'phone number': 'phone', mobile: 'phone', 'mobile number': 'phone', telephone: 'phone',
  order: 'order', 'sort order': 'order', position: 'order', '#': 'order',
}

/** "Nominee Name " -> "name"; unknown headers -> null (ignored). */
export const columnFor = (header: string): Column | null =>
  HEADER_ALIASES[String(header ?? '').trim().toLowerCase().replace(/[_\s]+/g, ' ')] ?? null

/** Sheet rows (header -> cell) re-keyed by our column names. */
export function mapColumns(rows: Record<string, unknown>[]): Partial<Record<Column, string>>[] {
  return rows.map((row) => {
    const out: Partial<Record<Column, string>> = {}
    for (const [header, value] of Object.entries(row)) {
      const col = columnFor(header)
      if (col && out[col] === undefined) out[col] = String(value ?? '').trim()
    }
    return out
  })
}

export type ImportCategory = { id: string; name: string; code: string }

export type StagedNominee = {
  /** Spreadsheet row number (the header is row 1). */
  row: number
  name: string
  tagline: string
  code: string | null
  categoryId: string | null
  categoryName: string | null
  phone: string | null
  order: number | null
  errors: string[]
}

/**
 * Checks every row. `takenCodes` are codes already used by other nominees on
 * the platform; a pageant or reality show passes its hidden category as
 * `defaultCategoryId`.
 */
export function stageNominees(
  rows: Partial<Record<Column, string>>[],
  opts: { withCategories: boolean; categories: ImportCategory[]; defaultCategoryId: string | null; takenCodes: Set<string> },
): StagedNominee[] {
  const byKey = new Map<string, ImportCategory>()
  for (const c of opts.categories) {
    byKey.set(c.name.trim().toLowerCase(), c)
    byKey.set(c.code.trim().toLowerCase(), c)
  }
  const seenCodes = new Map<string, number>()
  const staged: StagedNominee[] = []

  rows.forEach((r, i) => {
    const values = IMPORT_COLUMNS.map((c) => r[c] ?? '')
    if (values.every((v) => !v)) return // blank line
    const row = i + 2
    const errors: string[] = []

    const name = (r.name ?? '').replace(/\s+/g, ' ').trim()
    if (!name) errors.push('Name is missing.')
    else if (name.length > 120) errors.push('Name is longer than 120 characters.')

    const tagline = (r.tagline ?? '').trim()
    if (tagline.length > 200) errors.push('Tagline is longer than 200 characters.')

    const code = normalizeNomineeCode(r.code)
    if (code) {
      if (!isValidNomineeCode(code)) errors.push(`Code "${code}" must be 4 or 5 letters or digits (or leave it blank).`)
      else if (opts.takenCodes.has(code)) errors.push(`Code ${code} is already used by another nominee.`)
      else if (seenCodes.has(code)) errors.push(`Code ${code} is also on row ${seenCodes.get(code)}.`)
      else seenCodes.set(code, row)
    }

    let categoryId: string | null = opts.defaultCategoryId
    let categoryName: string | null = null
    if (opts.withCategories) {
      const key = (r.category ?? '').trim().toLowerCase()
      const match = key ? byKey.get(key) : undefined
      if (!key) errors.push('Category is missing.')
      else if (!match) errors.push(`No category called "${r.category}" in this event.`)
      categoryId = match?.id ?? null
      categoryName = match?.name ?? null
    }

    let phone: string | null = null
    if (r.phone) {
      phone = normalizePhone(r.phone)
      if (!phone) errors.push(`Phone "${r.phone}" is not a valid number.`)
    }

    let order: number | null = null
    if (r.order) {
      const n = Number(r.order)
      if (!Number.isInteger(n) || n < 0 || n > 100000) errors.push(`Order "${r.order}" must be a whole number.`)
      else order = n
    }

    staged.push({ row, name, tagline, code, categoryId, categoryName, phone, order, errors })
  })
  return staged
}
