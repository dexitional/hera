import { and, asc, count, eq, inArray, isNotNull, min, sql } from 'drizzle-orm'
import { db } from '../../db'
import {
  categories, contestants, eventTransactions, platformSettings, smsAccounts, smsBundles, smsContactGroups, smsContacts,
  smsCreditLedger,
} from '../../db/schema'
import { normalizePhone } from '#/lib/phone'
import { AUTO_GROUP_NAMES, type ContactSource } from '#/lib/bulk-sms'
import { takePortion, type AudiencePortion } from '#/lib/campaigns'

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

/** Phones that paid for votes in the event, each once, by first payment (oldest first). */
async function voterPhones(eventId: string): Promise<string[]> {
  const first = min(eventTransactions.createdAt)
  const rows = await db
    .select({ phone: eventTransactions.payPhone, first })
    .from(eventTransactions)
    .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
    .innerJoin(categories, eq(contestants.categoryId, categories.id))
    .where(and(eq(categories.eventId, eventId), eq(eventTransactions.payStatus, true)))
    .groupBy(eventTransactions.payPhone)
    .orderBy(asc(first), asc(eventTransactions.payPhone))
  return uniquePhones(rows.map((r) => r.phone))
}

/** The event's nominees' own phones, oldest nominee first. */
async function nomineePhones(eventId: string): Promise<string[]> {
  const rows = await db
    .select({ phone: contestants.phone })
    .from(contestants)
    .innerJoin(categories, eq(contestants.categoryId, categories.id))
    .where(and(eq(categories.eventId, eventId), isNotNull(contestants.phone)))
    .orderBy(asc(contestants.createdAt), asc(contestants.id))
  return uniquePhones(rows.map((r) => r.phone))
}

type GroupRef = { id: string; source: string }

/**
 * Each group's phones, oldest first (contacts by when they were added, event
 * voters by first payment, nominees by when they were added), each once per
 * group. The order makes a portion ("batch 2", "the second 10%") the same
 * people every time.
 */
export async function phonesByGroup(eventId: string, groups: GroupRef[]): Promise<Record<string, string[]>> {
  const out: Record<string, string[]> = {}
  const listIds = groups.filter((g) => g.source === 'list').map((g) => g.id)
  if (listIds.length) {
    const rows = await db.select({ groupId: smsContacts.groupId, phone: smsContacts.phone }).from(smsContacts)
      .where(inArray(smsContacts.groupId, listIds)).orderBy(asc(smsContacts.createdAt), asc(smsContacts.id))
    const byGroup = new Map<string, string[]>()
    for (const r of rows) byGroup.set(r.groupId, [...(byGroup.get(r.groupId) ?? []), r.phone])
    for (const id of listIds) out[id] = uniquePhones(byGroup.get(id) ?? [])
  }
  const [voters, nominees] = await Promise.all([
    groups.some((g) => g.source === 'voters') ? voterPhones(eventId) : Promise.resolve([]),
    groups.some((g) => g.source === 'nominees') ? nomineePhones(eventId) : Promise.resolve([]),
  ])
  for (const g of groups) {
    if (g.source === 'voters') out[g.id] = voters
    else if (g.source === 'nominees') out[g.id] = nominees
  }
  return out
}

/**
 * Every phone the message goes to, once each: each group cut to its portion
 * first (a group without one is sent whole). `people` is each group's size
 * before the portion.
 */
export async function phonesForGroups(eventId: string, groups: GroupRef[], portions: Record<string, AudiencePortion> = {}): Promise<{ phones: string[]; people: Record<string, number> }> {
  const byGroup = await phonesByGroup(eventId, groups)
  const all = new Set<string>()
  const people: Record<string, number> = {}
  for (const g of groups) {
    const list = byGroup[g.id] ?? []
    people[g.id] = list.length
    for (const p of takePortion(list, portions[g.id])) all.add(p)
  }
  return { phones: [...all], people }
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
