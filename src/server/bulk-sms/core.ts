import { and, asc, count, eq, inArray, isNotNull, sql } from 'drizzle-orm'
import { db } from '../../db'
import {
  categories, contestants, eventTransactions, platformSettings, smsAccounts, smsBundles, smsContactGroups, smsContacts,
  smsCreditLedger,
} from '../../db/schema'
import { normalizePhone } from '#/lib/phone'
import { AUTO_GROUP_NAMES, type ContactSource } from '#/lib/bulk-sms'

// Bulk SMS server helpers: credit accounts and their ledger, contact groups
// and the phones behind them, and the platform's payment instructions.
//
// Kept out of the createServerFn modules for the client-bundle stripping
// reason documented in paystack-credit.ts.

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]
type Db = typeof db | Tx

export type AccountOwner = { userId: string } | { contestantId: string }

const ownerWhere = (o: AccountOwner) =>
  'userId' in o ? eq(smsAccounts.userId, o.userId) : eq(smsAccounts.contestantId, o.contestantId)

/** The owner's SMS account, created (empty) the first time it's needed. */
export async function accountFor(owner: AccountOwner, q: Db = db): Promise<{ id: string; balance: number }> {
  const [row] = await q.select({ id: smsAccounts.id, balance: smsAccounts.balance }).from(smsAccounts).where(ownerWhere(owner))
  if (row) return row
  await q.insert(smsAccounts).values('userId' in owner ? { userId: owner.userId } : { contestantId: owner.contestantId }).onConflictDoNothing()
  const [made] = await q.select({ id: smsAccounts.id, balance: smsAccounts.balance }).from(smsAccounts).where(ownerWhere(owner))
  return made
}

/** The owner's balance without creating an account (0 when there is none). */
export async function balanceOf(owner: AccountOwner): Promise<number> {
  const [row] = await db.select({ balance: smsAccounts.balance }).from(smsAccounts).where(ownerWhere(owner))
  return row?.balance ?? 0
}

export type LedgerEntry = {
  kind: 'purchase' | 'adjustment' | 'send' | 'refund'
  requestId?: string | null
  bundleId?: string | null
  broadcastId?: string | null
  amountPaid?: number | null
  note?: string | null
  createdBy?: string | null
}

/**
 * Adds `change` credits (negative to take them) and writes the ledger row,
 * inside the caller's transaction. Returns the new balance, or null when the
 * account doesn't have enough credits (nothing is changed then).
 */
export async function changeBalance(tx: Tx, accountId: string, change: number, entry: LedgerEntry): Promise<number | null> {
  const [row] = await tx
    .update(smsAccounts)
    .set({ balance: sql`${smsAccounts.balance} + ${change}`, updatedAt: new Date() })
    .where(and(eq(smsAccounts.id, accountId), sql`${smsAccounts.balance} + ${change} >= 0`))
    .returning({ balance: smsAccounts.balance })
  if (!row) return null
  await tx.insert(smsCreditLedger).values({
    accountId,
    change,
    balanceAfter: row.balance,
    kind: entry.kind,
    requestId: entry.requestId ?? null,
    bundleId: entry.bundleId ?? null,
    broadcastId: entry.broadcastId ?? null,
    amountPaid: entry.amountPaid ?? null,
    note: entry.note?.slice(0, 300) ?? null,
    createdBy: entry.createdBy ?? null,
  })
  return row.balance
}

export const activeBundles = () =>
  db
    .select({ id: smsBundles.id, name: smsBundles.name, credits: smsBundles.credits, price: smsBundles.price })
    .from(smsBundles)
    .where(eq(smsBundles.active, true))
    .orderBy(asc(smsBundles.sortOrder), asc(smsBundles.price))

// ---------------------------------------------------------------------------
// Payment instructions (platform setting)
// ---------------------------------------------------------------------------

const BILLING_KEY = 'sms_billing'
export type SmsBillingSettings = { instructions: string }

export async function loadSmsBilling(): Promise<SmsBillingSettings> {
  const [row] = await db.select({ value: platformSettings.value }).from(platformSettings).where(eq(platformSettings.key, BILLING_KEY))
  const v = row?.value as Partial<SmsBillingSettings> | undefined
  return { instructions: typeof v?.instructions === 'string' ? v.instructions : '' }
}

export async function saveSmsBilling(next: SmsBillingSettings, userId: string): Promise<SmsBillingSettings> {
  const value = { instructions: next.instructions.trim().slice(0, 1000) }
  await db
    .insert(platformSettings)
    .values({ key: BILLING_KEY, value, updatedBy: userId, updatedAt: new Date() })
    .onConflictDoUpdate({ target: platformSettings.key, set: { value, updatedBy: userId, updatedAt: new Date() } })
  return value
}

// ---------------------------------------------------------------------------
// Contact groups
// ---------------------------------------------------------------------------

/** Makes sure the event has its automatic "Event voters" and "Event nominees" groups. */
export async function ensureAutoGroups(eventId: string): Promise<void> {
  await db
    .insert(smsContactGroups)
    .values((['voters', 'nominees'] as const).map((source) => ({ eventId, source, name: AUTO_GROUP_NAMES[source] })))
    .onConflictDoNothing()
}

/** Distinct, normalised phones; anything that isn't a phone number is dropped. */
export function uniquePhones(raw: Iterable<string | null | undefined>): string[] {
  const out = new Set<string>()
  for (const r of raw) {
    const p = normalizePhone(r)
    if (p) out.add(p)
  }
  return [...out]
}

/** Phones that paid for votes in the event. */
async function voterPhones(eventId: string): Promise<string[]> {
  const rows = await db
    .selectDistinct({ phone: eventTransactions.payPhone })
    .from(eventTransactions)
    .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
    .innerJoin(categories, eq(contestants.categoryId, categories.id))
    .where(and(eq(categories.eventId, eventId), eq(eventTransactions.payStatus, true)))
  return uniquePhones(rows.map((r) => r.phone))
}

/** The event's nominees' own phones. */
async function nomineePhones(eventId: string): Promise<string[]> {
  const rows = await db
    .select({ phone: contestants.phone })
    .from(contestants)
    .innerJoin(categories, eq(contestants.categoryId, categories.id))
    .where(and(eq(categories.eventId, eventId), isNotNull(contestants.phone)))
  return uniquePhones(rows.map((r) => r.phone))
}

type GroupRef = { id: string; source: string }

/** Every phone in the groups, once each. */
export async function phonesForGroups(eventId: string, groups: GroupRef[]): Promise<string[]> {
  const all = new Set<string>()
  const listIds = groups.filter((g) => g.source === 'list').map((g) => g.id)
  if (listIds.length) {
    const rows = await db.select({ phone: smsContacts.phone }).from(smsContacts).where(inArray(smsContacts.groupId, listIds))
    for (const r of rows) all.add(r.phone)
  }
  if (groups.some((g) => g.source === 'voters')) for (const p of await voterPhones(eventId)) all.add(p)
  if (groups.some((g) => g.source === 'nominees')) for (const p of await nomineePhones(eventId)) all.add(p)
  return [...all]
}

/** How many phones each group has, by group id. */
export async function groupSizes(eventId: string, groups: GroupRef[]): Promise<Record<string, number>> {
  const sizes: Record<string, number> = {}
  const listIds = groups.filter((g) => g.source === 'list').map((g) => g.id)
  if (listIds.length) {
    const rows = await db
      .select({ groupId: smsContacts.groupId, n: count() })
      .from(smsContacts)
      .where(inArray(smsContacts.groupId, listIds))
      .groupBy(smsContacts.groupId)
    for (const r of rows) sizes[r.groupId] = Number(r.n)
  }
  const [voters, nominees] = await Promise.all([
    groups.some((g) => g.source === 'voters') ? voterPhones(eventId) : Promise.resolve([]),
    groups.some((g) => g.source === 'nominees') ? nomineePhones(eventId) : Promise.resolve([]),
  ])
  for (const g of groups) {
    if (g.source === 'voters') sizes[g.id] = voters.length
    else if (g.source === 'nominees') sizes[g.id] = nominees.length
    else sizes[g.id] ??= 0
  }
  return sizes
}

export const isAutoSource = (s: string): s is Exclude<ContactSource, 'list'> => s === 'voters' || s === 'nominees'
