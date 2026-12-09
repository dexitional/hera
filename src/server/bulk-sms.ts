import { createServerFn } from '@tanstack/react-start'
import XLSX from 'xlsx-js-style'
import { and, asc, count, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm'
import { db } from '../db'
import {
  categories, contestants, events, smsAccounts, smsBroadcasts, smsBundles, smsContactGroups, smsContacts, smsCreditLedger,
  smsCreditRequests, user,
} from '../db/schema'
import { authMiddleware } from '#/middleware/authMiddleware'
import { arcjetMiddleware } from '#/middleware/arcjetMiddleware'
import { normalizePhone } from '#/lib/phone'
import { contactsFromRows, formatCredits, MAX_CONTACTS_PER_IMPORT, parseContactText, type ParsedContacts } from '#/lib/bulk-sms'
import { assertEventAccess, assertSuperAdmin } from './access-control'
import { requireNominee } from './nominee-access'
import { inEvent, recordNomineeActivity } from './nominee-activity'
import { smsAvailable } from './sms-gateway'
import {
  accountFor, activeBundles, balanceOf, changeBalance, ensureAutoGroups, groupSizes, loadSmsBilling, saveSmsBilling,
} from './bulk-sms/core'
import { groupPortions, pickGroups, quote, sendBroadcast } from './bulk-sms/send'
import { settleStaleBroadcasts } from './jobs/bulk-sms'

// Bulk SMS: the super admin sells bundles and credits accounts; organisers
// keep contact groups and text them; nominees text the groups the organiser
// approved for them (names and sizes only, never the numbers).

const MAX_NOTE = 300
const cleanText = (v: unknown, max: number) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, max)

const BROADCAST_COLUMNS = {
  id: smsBroadcasts.id,
  senderType: smsBroadcasts.senderType,
  groupNames: smsBroadcasts.groupNames,
  portions: smsBroadcasts.portions,
  message: smsBroadcasts.message,
  segments: smsBroadcasts.segments,
  recipients: smsBroadcasts.recipients,
  creditsCharged: smsBroadcasts.creditsCharged,
  creditsRefunded: smsBroadcasts.creditsRefunded,
  status: smsBroadcasts.status,
  sent: smsBroadcasts.sent,
  failed: smsBroadcasts.failed,
  createdAt: smsBroadcasts.createdAt,
  completedAt: smsBroadcasts.completedAt,
}

const REQUEST_COLUMNS = {
  id: smsCreditRequests.id,
  bundleName: smsCreditRequests.bundleName,
  credits: smsCreditRequests.credits,
  price: smsCreditRequests.price,
  note: smsCreditRequests.note,
  status: smsCreditRequests.status,
  adminNote: smsCreditRequests.adminNote,
  createdAt: smsCreditRequests.createdAt,
  handledAt: smsCreditRequests.handledAt,
}

async function recentRequests(accountId: string) {
  return db.select(REQUEST_COLUMNS).from(smsCreditRequests).where(eq(smsCreditRequests.accountId, accountId)).orderBy(desc(smsCreditRequests.createdAt)).limit(10)
}

async function createRequest(accountId: string, bundleId: unknown, note: unknown, extra: { eventId?: string | null; requestedBy?: string | null }) {
  const [bundle] = typeof bundleId === 'string'
    ? await db.select().from(smsBundles).where(and(eq(smsBundles.id, bundleId), eq(smsBundles.active, true)))
    : []
  if (!bundle) throw new Error('That bundle is no longer offered. Refresh the page and pick another.')
  const [pending] = await db.select({ n: count() }).from(smsCreditRequests).where(and(eq(smsCreditRequests.accountId, accountId), eq(smsCreditRequests.status, 'pending')))
  if (Number(pending?.n) >= 3) throw new Error('You already have 3 requests waiting. Please wait for the platform admin to handle them, or cancel one.')
  const [row] = await db
    .insert(smsCreditRequests)
    .values({
      accountId,
      eventId: extra.eventId ?? null,
      bundleId: bundle.id,
      bundleName: bundle.name,
      credits: bundle.credits,
      price: bundle.price,
      note: cleanText(note, MAX_NOTE) || null,
      requestedBy: extra.requestedBy ?? null,
    })
    .returning({ id: smsCreditRequests.id })
  return { id: row.id, bundleName: bundle.name, credits: bundle.credits, price: bundle.price }
}

async function cancelRequest(accountId: string, id: unknown) {
  if (typeof id !== 'string') throw new Error("We couldn't find that request.")
  const [row] = await db
    .update(smsCreditRequests)
    .set({ status: 'cancelled', handledAt: new Date() })
    .where(and(eq(smsCreditRequests.id, id), eq(smsCreditRequests.accountId, accountId), eq(smsCreditRequests.status, 'pending')))
    .returning({ id: smsCreditRequests.id, bundleName: smsCreditRequests.bundleName })
  if (!row) throw new Error('That request has already been handled.')
  return row
}

// ---------------------------------------------------------------------------
// Organisers
// ---------------------------------------------------------------------------

/** The event, its owner's SMS account (organisers' credits are per account, used across their events). */
async function organiserContext(admin: any, eventId: unknown) {
  await assertEventAccess(admin, eventId)
  const [event] = await db
    .select({ id: events.id, title: events.title, endAt: events.endAt, isActive: events.isActive, ownerId: events.adminId, ownerName: user.name })
    .from(events)
    .leftJoin(user, eq(events.adminId, user.id))
    .where(eq(events.id, eventId as string))
  if (!event?.ownerId) throw new Error("This event has no organiser account to bill SMS to.")
  const account = await accountFor({ userId: event.ownerId })
  return { event, account }
}

export const getEventSmsFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context, data: eventId }: any) => {
    const admin = context?.user
    const { event, account } = await organiserContext(admin, eventId)
    await Promise.all([ensureAutoGroups(event.id), settleStaleBroadcasts({ eventId: event.id })])
    const [groups, bundles, billing, requests, broadcasts] = await Promise.all([
      db.select({ id: smsContactGroups.id, name: smsContactGroups.name, source: smsContactGroups.source, nomineesCanSend: smsContactGroups.nomineesCanSend, createdAt: smsContactGroups.createdAt })
        .from(smsContactGroups).where(eq(smsContactGroups.eventId, event.id)).orderBy(asc(smsContactGroups.createdAt)),
      activeBundles(),
      loadSmsBilling(),
      recentRequests(account.id),
      db.select({ ...BROADCAST_COLUMNS, senderName: sql<string | null>`coalesce(${user.name}, ${contestants.name})` })
        .from(smsBroadcasts)
        .leftJoin(user, eq(smsBroadcasts.userId, user.id))
        .leftJoin(contestants, eq(smsBroadcasts.contestantId, contestants.id))
        .where(eq(smsBroadcasts.eventId, event.id))
        .orderBy(desc(smsBroadcasts.createdAt))
        .limit(30),
    ])
    const sizes = await groupSizes(event.id, groups)
    // Auto groups first (voters, then nominees), then lists.
    const order = (s: string) => (s === 'voters' ? 0 : s === 'nominees' ? 1 : 2)
    return {
      event: { id: event.id, title: event.title, endAt: event.endAt?.toISOString() ?? null, isActive: event.isActive },
      account: { balance: account.balance, ownerName: event.ownerName, isOwner: event.ownerId === admin?.id },
      groups: groups.sort((a, b) => order(a.source) - order(b.source)).map((g) => ({ ...g, size: sizes[g.id] ?? 0 })),
      bundles,
      instructions: billing.instructions,
      requests,
      broadcasts,
      smsReady: smsAvailable(),
    }
  })

export const requestSmsBundleFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const { event, account } = await organiserContext(context?.user, data?.eventId)
    return createRequest(account.id, data?.bundleId, data?.note, { eventId: event.id, requestedBy: context.user.id })
  })

export const cancelSmsRequestFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const { account } = await organiserContext(context?.user, data?.eventId)
    return cancelRequest(account.id, data?.id)
  })

async function assertGroupAccess(admin: any, groupId: unknown) {
  if (typeof groupId !== 'string') throw new Error("We couldn't find that group.")
  const [g] = await db.select().from(smsContactGroups).where(eq(smsContactGroups.id, groupId))
  if (!g) throw new Error("We couldn't find that group. It may have been removed.")
  await assertEventAccess(admin, g.eventId)
  return g
}

export const createSmsGroupFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    await assertEventAccess(context?.user, data?.eventId)
    const groupName = cleanText(data?.groupName, 60)
    if (!groupName) throw new Error('Give the group a name, e.g. "Campus reps".')
    const [row] = await db.insert(smsContactGroups).values({ eventId: data.eventId, name: groupName, source: 'list', createdBy: context.user.id }).returning({ id: smsContactGroups.id })
    return { id: row.id, groupName }
  })

export const renameSmsGroupFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const g = await assertGroupAccess(context?.user, data?.id)
    const groupName = cleanText(data?.groupName, 60)
    if (!groupName) throw new Error('Give the group a name.')
    await db.update(smsContactGroups).set({ name: groupName, updatedAt: new Date() }).where(eq(smsContactGroups.id, g.id))
    return { id: g.id, groupName, previous: g.name }
  })

export const deleteSmsGroupFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const g = await assertGroupAccess(context?.user, data?.id)
    if (g.source !== 'list') throw new Error("The automatic groups can't be deleted. Turn off nominee access instead if you don't want them used.")
    await db.delete(smsContactGroups).where(eq(smsContactGroups.id, g.id))
    return { id: g.id, groupName: g.name }
  })

export const setSmsGroupNomineeAccessFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const g = await assertGroupAccess(context?.user, data?.id)
    const allowed = data?.allowed === true
    await db.update(smsContactGroups).set({ nomineesCanSend: allowed, updatedAt: new Date() }).where(eq(smsContactGroups.id, g.id))
    return { id: g.id, groupName: g.name, allowed }
  })

/** FormData: groupId, and `text` (pasted numbers) and/or `file` (.csv, .xlsx, .xls). */
export const addSmsContactsFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    if (!(data instanceof FormData)) throw new Error('Paste some numbers or choose a file.')
    const g = await assertGroupAccess(context?.user, data.get('groupId'))
    if (g.source !== 'list') throw new Error('Numbers in the automatic groups come from the event itself and can’t be added by hand.')

    const parts: ParsedContacts[] = []
    const text = data.get('text')
    if (typeof text === 'string' && text.trim()) parts.push(parseContactText(text, normalizePhone))
    const file = data.get('file')
    if (file instanceof File && file.size > 0) {
      if (!/\.(xlsx|xls|csv|txt)$/i.test(file.name)) throw new Error('Upload an Excel (.xlsx, .xls), CSV or text file.')
      if (file.size > 5 * 1024 * 1024) throw new Error('That file is over 5 MB. Split it into smaller files.')
      if (/\.txt$/i.test(file.name)) parts.push(parseContactText(await file.text(), normalizePhone))
      else {
        let rows: Record<string, unknown>[] = []
        try {
          const book = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: 'buffer' })
          const first = book.Sheets[book.SheetNames[0]]
          rows = first ? XLSX.utils.sheet_to_json(first, { defval: '', raw: false }) : []
        } catch {
          throw new Error("We couldn't read that file. Save it as .xlsx or .csv and try again.")
        }
        parts.push(contactsFromRows(rows, normalizePhone))
      }
    }
    if (!parts.length) throw new Error('Paste some numbers or choose a file.')

    const merged = new Map<string, string | null>()
    let invalid = 0
    let duplicates = 0
    for (const p of parts) {
      invalid += p.invalid
      duplicates += p.duplicates
      for (const c of p.contacts) {
        if (merged.has(c.phone)) duplicates++
        else merged.set(c.phone, c.name)
      }
    }
    if (merged.size > MAX_CONTACTS_PER_IMPORT) throw new Error(`That's ${merged.size.toLocaleString()} numbers; add at most ${MAX_CONTACTS_PER_IMPORT.toLocaleString()} at a time.`)

    let added = 0
    const entries = [...merged]
    for (let i = 0; i < entries.length; i += 2000) {
      const inserted = await db
        .insert(smsContacts)
        .values(entries.slice(i, i + 2000).map(([phone, name]) => ({ groupId: g.id, phone, name })))
        .onConflictDoNothing()
        .returning({ id: smsContacts.id })
      added += inserted.length
    }
    await db.update(smsContactGroups).set({ updatedAt: new Date() }).where(eq(smsContactGroups.id, g.id))
    return { groupId: g.id, groupName: g.name, added, alreadyInGroup: merged.size - added, duplicates, invalid }
  })

const CONTACTS_PAGE = 50

export const getSmsGroupContactsFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context, data }: any) => {
    const g = await assertGroupAccess(context?.user, data?.groupId)
    if (g.source !== 'list') return { contacts: [], total: 0, page: 1, pages: 1 }
    const page = Math.max(1, Number(data?.page) || 1)
    const search = cleanText(data?.search, 40)
    const where = and(
      eq(smsContacts.groupId, g.id),
      search ? or(ilike(smsContacts.phone, `%${search.replace(/[\\%_]/g, '')}%`), ilike(smsContacts.name, `%${search.replace(/[\\%_]/g, '')}%`)) : undefined,
    )
    const [rows, [{ total }]] = await Promise.all([
      db.select({ id: smsContacts.id, phone: smsContacts.phone, name: smsContacts.name }).from(smsContacts).where(where)
        .orderBy(asc(smsContacts.createdAt), asc(smsContacts.id)).limit(CONTACTS_PAGE).offset((page - 1) * CONTACTS_PAGE),
      db.select({ total: count() }).from(smsContacts).where(where),
    ])
    return { contacts: rows, total: Number(total), page, pages: Math.max(1, Math.ceil(Number(total) / CONTACTS_PAGE)) }
  })

export const removeSmsContactFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const g = await assertGroupAccess(context?.user, data?.groupId)
    const ids = (Array.isArray(data?.ids) ? data.ids : [data?.id]).filter((v: unknown): v is string => typeof v === 'string').slice(0, 500)
    if (!ids.length) throw new Error('Choose a number to remove.')
    const removed = await db.delete(smsContacts).where(and(eq(smsContacts.groupId, g.id), inArray(smsContacts.id, ids))).returning({ id: smsContacts.id })
    return { groupId: g.id, groupName: g.name, removed: removed.length }
  })

export const quoteEventSmsFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context, data }: any) => {
    await assertEventAccess(context?.user, data?.eventId)
    const groups = await pickGroups(data.eventId, data?.groupIds, false)
    const { phones: _phones, ...q } = await quote(data.eventId, groups, String(data?.message ?? ''), groupPortions(data?.portions, groups))
    return q
  })

export const sendEventSmsFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const { event, account } = await organiserContext(context?.user, data?.eventId)
    const groups = await pickGroups(event.id, data?.groupIds, false)
    const sent = await sendBroadcast(event.id, { type: 'organiser', userId: context.user.id, accountId: account.id }, groups, String(data?.message ?? ''), groupPortions(data?.portions, groups))
    return { ...sent, eventTitle: event.title, groupNames: groups.map((g) => g.name) }
  })

// ---------------------------------------------------------------------------
// Nominees (portal session)
// ---------------------------------------------------------------------------

async function nomineeGroups(eventId: string) {
  return db
    .select({ id: smsContactGroups.id, name: smsContactGroups.name, source: smsContactGroups.source })
    .from(smsContactGroups)
    .where(and(eq(smsContactGroups.eventId, eventId), eq(smsContactGroups.nomineesCanSend, true)))
    .orderBy(asc(smsContactGroups.createdAt))
}

export const getNomineeSmsFn = createServerFn({ method: 'GET' }).handler(async () => {
  const n = await requireNominee()
  await settleStaleBroadcasts({ contestantId: n.contestant.id })
  const [[event], groups, bundles, billing, balance, account] = await Promise.all([
    db.select({ endAt: events.endAt, isActive: events.isActive }).from(events).where(eq(events.id, n.event.id)),
    nomineeGroups(n.event.id),
    activeBundles(),
    loadSmsBilling(),
    balanceOf({ contestantId: n.contestant.id }),
    db.select({ id: smsAccounts.id }).from(smsAccounts).where(eq(smsAccounts.contestantId, n.contestant.id)),
  ])
  const [sizes, requests, broadcasts] = await Promise.all([
    groupSizes(n.event.id, groups),
    account[0] ? recentRequests(account[0].id) : Promise.resolve([]),
    db.select(BROADCAST_COLUMNS).from(smsBroadcasts)
      .where(and(eq(smsBroadcasts.contestantId, n.contestant.id), eq(smsBroadcasts.eventId, n.event.id)))
      .orderBy(desc(smsBroadcasts.createdAt)).limit(20),
  ])
  return {
    nominee: { name: n.contestant.name, code: n.contestant.code, category: n.category.isDefault ? null : n.category.name },
    event: { title: n.event.title, endAt: event?.endAt?.toISOString() ?? null, isActive: event?.isActive ?? false },
    balance,
    groups: groups.map((g) => ({ id: g.id, name: g.name, source: g.source, size: sizes[g.id] ?? 0 })),
    bundles,
    instructions: billing.instructions,
    requests,
    broadcasts,
    smsReady: smsAvailable(),
  }
})

export const requestNomineeSmsBundleFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware])
  .handler(async ({ data }: any) => {
    const n = await requireNominee()
    const account = await accountFor({ contestantId: n.contestant.id })
    const r = await createRequest(account.id, data?.bundleId, data?.note, { eventId: n.event.id })
    await recordNomineeActivity(n, 'nominee.sms_request', inEvent(`Asked to buy the "${r.bundleName}" SMS bundle (${formatCredits(r.credits)})`, n), { requestId: r.id })
    return r
  })

export const cancelNomineeSmsRequestFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware])
  .handler(async ({ data }: any) => {
    const n = await requireNominee()
    const account = await accountFor({ contestantId: n.contestant.id })
    return cancelRequest(account.id, data?.id)
  })

export const quoteNomineeSmsFn = createServerFn({ method: 'GET' }).handler(async ({ data }: any) => {
  const n = await requireNominee()
  const groups = await pickGroups(n.event.id, data?.groupIds, true)
  // A nominee always gets a copy of their own message.
  const { phones: _phones, ...q } = await quote(n.event.id, groups, String(data?.message ?? ''), groupPortions(data?.portions, groups), n.contestant.phone)
  return q
})

export const sendNomineeSmsFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware])
  .handler(async ({ data }: any) => {
    const n = await requireNominee()
    const groups = await pickGroups(n.event.id, data?.groupIds, true)
    const account = await accountFor({ contestantId: n.contestant.id })
    // A nominee always gets a copy of their own message (counted and charged like any phone).
    const sent = await sendBroadcast(n.event.id, { type: 'nominee', contestantId: n.contestant.id, accountId: account.id }, groups, String(data?.message ?? ''), groupPortions(data?.portions, groups), n.contestant.phone)
    await recordNomineeActivity(
      n,
      'nominee.sms_send',
      inEvent(`Sent an SMS to ${sent.recipients.toLocaleString()} phone${sent.recipients === 1 ? '' : 's'} (${groups.map((g) => g.name).join(', ')}${sent.portions ? `, part of ${sent.portions === 1 ? 'one group' : `${sent.portions} groups`}` : ''}), using ${formatCredits(sent.credits)}`, n),
      { broadcastId: sent.id, credits: sent.credits },
    )
    return sent
  })

// ---------------------------------------------------------------------------
// Super admin
// ---------------------------------------------------------------------------

/** Who an account belongs to, for the super admin's lists. */
const holderColumns = {
  accountId: smsAccounts.id,
  balance: smsAccounts.balance,
  userId: smsAccounts.userId,
  userName: user.name,
  userEmail: user.email,
  contestantId: smsAccounts.contestantId,
  nomineeName: contestants.name,
  nomineeCode: contestants.code,
}

export const getSmsAdminFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context }: any) => {
    assertSuperAdmin(context?.user)
    const [bundles, billing, requests, ledger, [totals]] = await Promise.all([
      db.select().from(smsBundles).orderBy(asc(smsBundles.sortOrder), asc(smsBundles.price)),
      loadSmsBilling(),
      db.select({ ...REQUEST_COLUMNS, ...holderColumns, eventTitle: events.title })
        .from(smsCreditRequests)
        .innerJoin(smsAccounts, eq(smsCreditRequests.accountId, smsAccounts.id))
        .leftJoin(user, eq(smsAccounts.userId, user.id))
        .leftJoin(contestants, eq(smsAccounts.contestantId, contestants.id))
        .leftJoin(events, eq(smsCreditRequests.eventId, events.id))
        .orderBy(sql`${smsCreditRequests.status} = 'pending' desc`, desc(smsCreditRequests.createdAt))
        .limit(60),
      db.select({ id: smsCreditLedger.id, change: smsCreditLedger.change, balanceAfter: smsCreditLedger.balanceAfter, kind: smsCreditLedger.kind, amountPaid: smsCreditLedger.amountPaid, note: smsCreditLedger.note, createdAt: smsCreditLedger.createdAt, ...holderColumns })
        .from(smsCreditLedger)
        .innerJoin(smsAccounts, eq(smsCreditLedger.accountId, smsAccounts.id))
        .leftJoin(user, eq(smsAccounts.userId, user.id))
        .leftJoin(contestants, eq(smsAccounts.contestantId, contestants.id))
        .where(inArray(smsCreditLedger.kind, ['purchase', 'adjustment']))
        .orderBy(desc(smsCreditLedger.createdAt))
        .limit(40),
      db.select({
        sold: sql<number>`coalesce(sum(${smsCreditLedger.change}) filter (where ${smsCreditLedger.kind} = 'purchase'), 0)::int`,
        paid: sql<number>`coalesce(sum(${smsCreditLedger.amountPaid}) filter (where ${smsCreditLedger.kind} = 'purchase'), 0)::float`,
        used: sql<number>`coalesce(-sum(${smsCreditLedger.change}) filter (where ${smsCreditLedger.kind} in ('send', 'refund')), 0)::int`,
      }).from(smsCreditLedger),
    ])
    return { bundles, instructions: billing.instructions, requests, ledger, totals, smsReady: smsAvailable() }
  })

export const saveSmsBundleFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user)
    const name = cleanText(data?.name, 60)
    const credits = Math.floor(Number(data?.credits))
    const price = Math.round(Number(data?.price) * 100) / 100
    if (!name) throw new Error('Give the bundle a name, e.g. "Starter".')
    if (!Number.isFinite(credits) || credits < 1 || credits > 10_000_000) throw new Error('Enter how many SMS credits the bundle gives (at least 1).')
    if (!Number.isFinite(price) || price < 0 || price > 10_000_000) throw new Error('Enter the price in GH₵.')
    const values = { name, credits, price, active: data?.active !== false, sortOrder: Math.floor(Number(data?.sortOrder) || 0), updatedAt: new Date() }
    if (typeof data?.id === 'string' && data.id) {
      const [row] = await db.update(smsBundles).set(values).where(eq(smsBundles.id, data.id)).returning({ id: smsBundles.id })
      if (!row) throw new Error('That bundle was removed. Refresh the page.')
      return { id: row.id, name, credits, price }
    }
    const [row] = await db.insert(smsBundles).values(values).returning({ id: smsBundles.id })
    return { id: row.id, name, credits, price }
  })

export const deleteSmsBundleFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user)
    if (typeof data?.id !== 'string') throw new Error("We couldn't find that bundle.")
    const [row] = await db.delete(smsBundles).where(eq(smsBundles.id, data.id)).returning({ id: smsBundles.id, name: smsBundles.name })
    if (!row) throw new Error('That bundle was already removed.')
    return row
  })

export const saveSmsBillingFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin = assertSuperAdmin(context?.user)
    return saveSmsBilling({ instructions: String(data?.instructions ?? '') }, admin.id)
  })

/** Organisers (by name or email) and nominees (by name or voting code) to credit. */
export const searchSmsHoldersFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user)
    const q = cleanText(data?.q, 60).replace(/[\\%_]/g, '')
    if (q.length < 2) return { organisers: [], nominees: [] }
    const p = `%${q}%`
    const [organisers, nominees] = await Promise.all([
      db.select({ id: user.id, name: user.name, email: user.email, balance: smsAccounts.balance })
        .from(user).leftJoin(smsAccounts, eq(smsAccounts.userId, user.id))
        .where(or(ilike(user.name, p), ilike(user.email, p)))
        .limit(8),
      db.select({ id: contestants.id, name: contestants.name, code: contestants.code, eventTitle: events.title, balance: smsAccounts.balance })
        .from(contestants)
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .innerJoin(events, eq(categories.eventId, events.id))
        .leftJoin(smsAccounts, eq(smsAccounts.contestantId, contestants.id))
        .where(or(ilike(contestants.name, p), ilike(contestants.code, p)))
        .limit(8),
    ])
    return {
      organisers: organisers.map((o) => ({ ...o, balance: o.balance ?? 0 })),
      nominees: nominees.map((n) => ({ ...n, balance: n.balance ?? 0 })),
    }
  })

/**
 * Credits an account: from a pending request (requestId), or by hand for an
 * organiser (userId) or nominee (contestantId) with a bundle or a number of
 * credits. A negative number corrects a mistake (never below zero).
 */
export const creditSmsFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin = assertSuperAdmin(context?.user)
    const note = cleanText(data?.note, MAX_NOTE) || null
    const amountPaidRaw = data?.amountPaid === '' || data?.amountPaid == null ? null : Number(data.amountPaid)
    if (amountPaidRaw !== null && (!Number.isFinite(amountPaidRaw) || amountPaidRaw < 0)) throw new Error('Enter the amount paid in GH₵, or leave it empty.')

    return db.transaction(async (tx) => {
      let accountId: string
      let credits: number
      let bundleId: string | null = null
      let requestId: string | null = null
      let amountPaid = amountPaidRaw
      let kind: 'purchase' | 'adjustment' = 'purchase'

      if (typeof data?.requestId === 'string') {
        const [r] = await tx
          .update(smsCreditRequests)
          .set({ status: 'credited', handledBy: admin.id, handledAt: new Date(), adminNote: note })
          .where(and(eq(smsCreditRequests.id, data.requestId), eq(smsCreditRequests.status, 'pending')))
          .returning()
        if (!r) throw new Error('That request has already been handled.')
        accountId = r.accountId
        credits = r.credits
        bundleId = r.bundleId
        requestId = r.id
        amountPaid ??= r.price
      } else {
        const owner = typeof data?.userId === 'string' ? { userId: data.userId } : typeof data?.contestantId === 'string' ? { contestantId: data.contestantId } : null
        if (!owner) throw new Error('Choose who to credit.')
        if ('userId' in owner) {
          const [u] = await tx.select({ id: user.id }).from(user).where(eq(user.id, owner.userId))
          if (!u) throw new Error("We couldn't find that account.")
        } else {
          const [c] = await tx.select({ id: contestants.id }).from(contestants).where(eq(contestants.id, owner.contestantId))
          if (!c) throw new Error("We couldn't find that nominee.")
        }
        accountId = (await accountFor(owner, tx)).id
        if (typeof data?.bundleId === 'string' && data.bundleId) {
          const [b] = await tx.select().from(smsBundles).where(eq(smsBundles.id, data.bundleId))
          if (!b) throw new Error('That bundle was removed. Refresh the page.')
          credits = b.credits
          bundleId = b.id
          amountPaid ??= b.price
        } else {
          credits = Math.trunc(Number(data?.credits))
          if (!Number.isFinite(credits) || credits === 0 || Math.abs(credits) > 10_000_000) throw new Error('Enter how many credits to add (or a negative number to take some back).')
          kind = credits > 0 && amountPaid ? 'purchase' : 'adjustment'
        }
      }

      const balance = await changeBalance(tx, accountId, credits, { kind, requestId, bundleId, amountPaid, note, createdBy: admin.id })
      if (balance === null) throw new Error("That would take the balance below zero.")
      const [holder] = await tx
        .select({ userName: user.name, nomineeName: contestants.name })
        .from(smsAccounts)
        .leftJoin(user, eq(smsAccounts.userId, user.id))
        .leftJoin(contestants, eq(smsAccounts.contestantId, contestants.id))
        .where(eq(smsAccounts.id, accountId))
      return { accountId, credits, balance, holderName: holder?.userName ?? holder?.nomineeName ?? 'an account', fromRequest: Boolean(requestId) }
    })
  })

export const declineSmsRequestFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin = assertSuperAdmin(context?.user)
    if (typeof data?.id !== 'string') throw new Error("We couldn't find that request.")
    const [row] = await db
      .update(smsCreditRequests)
      .set({ status: 'declined', handledBy: admin.id, handledAt: new Date(), adminNote: cleanText(data?.reason, MAX_NOTE) || null })
      .where(and(eq(smsCreditRequests.id, data.id), eq(smsCreditRequests.status, 'pending')))
      .returning({ id: smsCreditRequests.id, bundleName: smsCreditRequests.bundleName })
    if (!row) throw new Error('That request has already been handled.')
    return row
  })
