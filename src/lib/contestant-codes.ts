// Nominee codes are 4-digit numbers handed out in sequence: 1000, 1001, ...
// Codes are unique across the whole platform (voters dial them by USSD), so
// the sequence is global. Once 9999 is used, numbers left free by deleted
// nominees are reused, lowest first. Codes from before this scheme (5 digits,
// or with a letter) keep working and never clash with 4-digit ones.

export const CODE_MIN = 1000
export const CODE_MAX = 9999

export const isSequentialCode = (code: string) => /^[1-9]\d{3}$/.test(code)

/**
 * The next `count` free codes after the highest 4-digit code in use, then the
 * free gaps from 1000 up. `used` is every code already taken (other codes are
 * ignored). Throws when the 9,000 codes run out.
 */
export function allocateCodes(used: Iterable<string>, count: number): string[] {
  const taken = new Set<number>()
  let max = CODE_MIN - 1
  for (const code of used) {
    if (!isSequentialCode(code)) continue
    const n = Number(code)
    taken.add(n)
    if (n > max) max = n
  }
  const out: string[] = []
  const take = (n: number) => {
    if (!taken.has(n)) { taken.add(n); out.push(String(n)) }
  }
  for (let n = max + 1; n <= CODE_MAX && out.length < count; n++) take(n)
  for (let n = CODE_MIN; n <= max && out.length < count; n++) take(n)
  if (out.length < count) throw new Error('All 9,000 four-digit nominee codes are in use. Remove unused nominees first.')
  return out
}

/** A code typed by an admin (e.g. in an import sheet), in stored form, or null if blank. */
export function normalizeNomineeCode(raw: unknown): string | null {
  const code = String(raw ?? '').trim().toUpperCase()
  return code || null
}

/** Admin-supplied codes: 4 or 5 letters/digits, as the edit form allows. */
export const isValidNomineeCode = (code: string) => /^[A-Z0-9]{4,5}$/.test(code)
