// Campaign contact groups: reading the people in an uploaded spreadsheet.
// Shared by the server (import) and tests.
import { normalizePhone } from './phone'
import { normalizeEmail } from './campaigns'

/** Most contacts one upload can add (a group can grow by several uploads). */
export const MAX_CONTACTS_PER_UPLOAD = 50_000
/** Biggest file accepted. */
export const MAX_CONTACT_FILE_BYTES = 10 * 1024 * 1024

export type CampaignContact = { name: string | null; phone: string | null; email: string | null }
export type ParsedCampaignContacts = { contacts: CampaignContact[]; invalid: number; duplicates: number; columns: { name?: string; phone?: string; email?: string } }

const cleanName = (v: unknown) => {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 120)
  return s || null
}

/** Cleans a group name; null when empty. */
export const cleanGroupName = (v: unknown) => {
  const s = String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)
  return s || null
}

/**
 * Spreadsheet rows (header -> value) to contacts. Columns are found by their
 * headers (Phone / Mobile / Number..., Email / E-mail, Name), or, with no
 * telling header, by what most of their values look like. A row needs a
 * valid phone or email; each phone and each email is kept once.
 */
export function contactsFromSheet(rows: Record<string, unknown>[]): ParsedCampaignContacts {
  if (!rows.length) return { contacts: [], invalid: 0, duplicates: 0, columns: {} }
  const headers = [...new Set(rows.slice(0, 50).flatMap((r) => Object.keys(r)))]
  const byHeader = (re: RegExp, except?: string) => headers.find((h) => h !== except && re.test(h.trim()))
  const byValues = (test: (v: unknown) => unknown, except: (string | undefined)[]) => {
    const best = headers
      .filter((h) => !except.includes(h))
      .map((h) => [h, rows.slice(0, 50).filter((r) => test(r[h])).length] as const)
      .sort((a, b) => b[1] - a[1])[0]
    return best && best[1] > 0 ? best[0] : undefined
  }
  const email = byHeader(/e-?mail/i) ?? byValues(normalizeEmail, [])
  const phone = byHeader(/phone|mobile|msisdn|number|contact|tel|whatsapp/i, email) ?? byValues(normalizePhone, [email])
  const name = headers.find((h) => /^\s*(full\s*)?name\s*$/i.test(h)) ?? byHeader(/name/i, email)

  const phones = new Set<string>()
  const emails = new Set<string>()
  const contacts: CampaignContact[] = []
  let invalid = 0
  let duplicates = 0
  for (const r of rows) {
    let p = phone ? normalizePhone(r[phone]) : null
    let e = email ? normalizeEmail(r[email]) : null
    if (!p && !e) {
      // A blank row isn't a mistake; a row with something else in it is.
      if (Object.values(r).some((v) => String(v ?? '').trim())) invalid++
      continue
    }
    // Each address once: a repeat keeps only what's new in the row.
    if (p && phones.has(p)) p = null
    if (e && emails.has(e)) e = null
    if (!p && !e) { duplicates++; continue }
    if (p) phones.add(p)
    if (e) emails.add(e)
    contacts.push({ name: name ? cleanName(r[name]) : null, phone: p, email: e })
  }
  return { contacts, invalid, duplicates, columns: { name, phone, email } }
}

/** A starter file for admins: the headers the import understands. */
export const CONTACT_TEMPLATE_CSV = 'Name,Phone,Email\nAma Mensah,0241234567,ama@example.com\nKofi Boateng,0201234567,\nEsi Owusu,,esi@example.com\n'
