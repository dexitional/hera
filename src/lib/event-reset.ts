// What a super admin can reset on an event, and how the parts depend on each
// other: removing categories removes their nominees, and removing nominees
// removes their votes and payment records (the database cascades). The event
// itself, its settings and its payout ledger are never touched.

export const RESET_PARTS = ['transactions', 'nominees', 'categories', 'chat'] as const
export type ResetPart = (typeof RESET_PARTS)[number]
export type ResetSelection = Record<ResetPart, boolean>

export const RESET_LABELS: Record<ResetPart, string> = {
  transactions: 'Votes & payment records',
  nominees: 'Nominees',
  categories: 'Categories',
  chat: 'Nominee group chat',
}

/** The selection with its implied parts switched on (categories -> nominees -> transactions). */
export function withImpliedParts(sel: Partial<ResetSelection>): ResetSelection {
  const categories = Boolean(sel.categories)
  const nominees = categories || Boolean(sel.nominees)
  const transactions = nominees || Boolean(sel.transactions)
  return { categories, nominees, transactions, chat: Boolean(sel.chat) }
}

/** Parts the admin can't untick because a bigger part needs them. */
export function lockedParts(sel: ResetSelection): Set<ResetPart> {
  const locked = new Set<ResetPart>()
  if (sel.categories) locked.add('nominees')
  if (sel.nominees) locked.add('transactions')
  return locked
}

export const nothingSelected = (sel: ResetSelection) => !RESET_PARTS.some((p) => sel[p])

/** The typed confirmation must match the event title (case and spacing forgiven). */
export const confirmsTitle = (typed: unknown, title: string) =>
  String(typed ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === title.trim().replace(/\s+/g, ' ').toLowerCase()
