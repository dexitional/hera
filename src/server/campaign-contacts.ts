import { createServerFn } from '@tanstack/react-start'
import { and, asc, count, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm'
import * as XLSX from 'xlsx'
import { authMiddleware } from '#/middleware/authMiddleware'
import { arcjetMiddleware } from '#/middleware/arcjetMiddleware'
import { db } from '../db'
import { campaignContactGroups, campaignContacts } from '../db/schema'
import { assertSuperAdmin } from './access-control'
import { asIds } from '#/lib/campaigns'
import {
  cleanGroupName, contactsFromSheet, MAX_CONTACT_FILE_BYTES, MAX_CONTACTS_PER_UPLOAD,
} from '#/lib/campaign-contacts'

// Campaign contact groups (super admin): people uploaded from Excel or CSV,
// reachable by a campaign as the "Contact groups" audience. Opt-outs still
// apply when a campaign is sent.

/** Every group with how many phones and emails it holds, newest first. */
export const getContactGroupsFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context }: any) => {
    assertSuperAdmin(context?.user)
    const rows = await db
      .select({
        id: campaignContactGroups.id, name: campaignContactGroups.name,
        createdAt: campaignContactGroups.createdAt, updatedAt: campaignContactGroups.updatedAt,
        // Outer column spelled out (see campaigns.ts).
        contacts: sql<number>`(select count(*)::int from campaign_contacts c where c.group_id = "campaign_contact_groups"."id")`,
        phones: sql<number>`(select count(c.phone)::int from campaign_contacts c where c.group_id = "campaign_contact_groups"."id")`,
        emails: sql<number>`(select count(c.email)::int from campaign_contacts c where c.group_id = "campaign_contact_groups"."id")`,
      })
      .from(campaignContactGroups)
      .orderBy(desc(campaignContactGroups.createdAt))
    return rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() }))
  })

async function readSheet(file: File): Promise<Record<string, unknown>[]> {
  if (!/\.(xlsx|xls|csv)$/i.test(file.name)) throw new Error('Upload an Excel (.xlsx, .xls) or CSV file.')
  if (file.size > MAX_CONTACT_FILE_BYTES) throw new Error('That file is over 10 MB. Split it into smaller files.')
  try {
    const book = XLSX.read(Buffer.from(await file.arrayBuffer()), { type: 'buffer' })
    const first = book.Sheets[book.SheetNames[0]]
    return first ? XLSX.utils.sheet_to_json<Record<string, unknown>>(first, { defval: '', raw: false }) : []
  } catch {
    throw new Error("We couldn't read that file. Save it as .xlsx or .csv and try again.")
  }
}

/**
 * FormData: `file` (.xlsx, .xls, .csv) and either `groupId` (add to that
 * group) or `name` (create a new group). A new group is only created when
 * the file has at least one usable contact.
 */
export const importContactsFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin = assertSuperAdmin(context?.user)
    if (!(data instanceof FormData)) throw new Error('Choose an Excel or CSV file.')
    const file = data.get('file')
    if (!(file instanceof File) || file.size === 0) throw new Error('Choose an Excel or CSV file.')
    const [groupId] = asIds([data.get('groupId')])
    const newName = cleanGroupName(data.get('name'))
    if (!groupId && !newName) throw new Error('Give the group a name.')

    const parsed = contactsFromSheet(await readSheet(file))
    if (!parsed.contacts.length) {
      throw new Error(parsed.invalid
        ? `No phone numbers or emails we could use (${parsed.invalid.toLocaleString()} row${parsed.invalid === 1 ? '' : 's'} checked). Put them in columns headed Phone and Email.`
        : 'That file has no rows. Put contacts in columns headed Name, Phone and Email.')
    }
    if (parsed.contacts.length > MAX_CONTACTS_PER_UPLOAD) {
      throw new Error(`That's ${parsed.contacts.length.toLocaleString()} contacts; upload at most ${MAX_CONTACTS_PER_UPLOAD.toLocaleString()} at a time.`)
    }

    return db.transaction(async (tx) => {
      let group: { id: string; name: string }
      if (groupId) {
        const [g] = await tx.select({ id: campaignContactGroups.id, name: campaignContactGroups.name }).from(campaignContactGroups)
          .where(eq(campaignContactGroups.id, groupId)).for('update')
        if (!g) throw new Error('That contact group no longer exists.')
        group = g
      } else {
        const [g] = await tx.insert(campaignContactGroups).values({ name: newName!, createdBy: admin.id })
          .returning({ id: campaignContactGroups.id, name: campaignContactGroups.name })
        group = g
      }

      // A phone or email already in the group isn't added again; the rest of
      // that row still is (e.g. a new email for a known phone).
      const known = { phones: new Set<string>(), emails: new Set<string>() }
      if (groupId) {
        const phones = parsed.contacts.map((c) => c.phone).filter((p): p is string => !!p)
        const emails = parsed.contacts.map((c) => c.email).filter((e): e is string => !!e)
        for (let i = 0; i < phones.length; i += 5000) {
          for (const r of await tx.select({ a: campaignContacts.phone }).from(campaignContacts)
            .where(and(eq(campaignContacts.groupId, group.id), inArray(campaignContacts.phone, phones.slice(i, i + 5000))))) known.phones.add(r.a!)
        }
        for (let i = 0; i < emails.length; i += 5000) {
          for (const r of await tx.select({ a: campaignContacts.email }).from(campaignContacts)
            .where(and(eq(campaignContacts.groupId, group.id), inArray(campaignContacts.email, emails.slice(i, i + 5000))))) known.emails.add(r.a!)
        }
      }
      const fresh = parsed.contacts
        .map((c) => ({ ...c, phone: c.phone && !known.phones.has(c.phone) ? c.phone : null, email: c.email && !known.emails.has(c.email) ? c.email : null }))
        .filter((c) => c.phone || c.email)

      let added = 0
      for (let i = 0; i < fresh.length; i += 2000) {
        const inserted = await tx.insert(campaignContacts)
          .values(fresh.slice(i, i + 2000).map((c) => ({ groupId: group.id, ...c })))
          .onConflictDoNothing()
          .returning({ id: campaignContacts.id })
        added += inserted.length
      }
      await tx.update(campaignContactGroups).set({ updatedAt: new Date() }).where(eq(campaignContactGroups.id, group.id))
      return {
        groupId: group.id,
        groupName: group.name,
        created: !groupId,
        added,
        alreadyInGroup: parsed.contacts.length - added,
        duplicates: parsed.duplicates,
        invalid: parsed.invalid,
      }
    })
  })

export const renameContactGroupFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user)
    const [id] = asIds([data?.groupId])
    const name = cleanGroupName(data?.name)
    if (!id) throw new Error('That contact group no longer exists.')
    if (!name) throw new Error('Give the group a name.')
    const [g] = await db.update(campaignContactGroups).set({ name, updatedAt: new Date() }).where(eq(campaignContactGroups.id, id))
      .returning({ id: campaignContactGroups.id, name: campaignContactGroups.name })
    if (!g) throw new Error('That contact group no longer exists.')
    return { groupId: g.id, groupName: g.name }
  })

export const deleteContactGroupFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user)
    const [id] = asIds([data?.groupId])
    if (!id) throw new Error('That contact group no longer exists.')
    const [{ n }] = await db.select({ n: count() }).from(campaignContacts).where(eq(campaignContacts.groupId, id))
    const [g] = await db.delete(campaignContactGroups).where(eq(campaignContactGroups.id, id))
      .returning({ id: campaignContactGroups.id, name: campaignContactGroups.name })
    if (!g) throw new Error('That contact group no longer exists.')
    return { groupId: g.id, groupName: g.name, contacts: Number(n) }
  })

const PAGE = 50

/** One page of a group's contacts, optionally filtered by name, phone or email. */
export const getGroupContactsFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user)
    const [id] = asIds([data?.groupId])
    if (!id) return { contacts: [], total: 0, page: 1, pages: 1 }
    const page = Math.max(1, Math.floor(Number(data?.page) || 1))
    const term = String(data?.search ?? '').trim().slice(0, 60).replace(/[\\%_]/g, '')
    const where = and(
      eq(campaignContacts.groupId, id),
      term ? or(ilike(campaignContacts.name, `%${term}%`), ilike(campaignContacts.phone, `%${term}%`), ilike(campaignContacts.email, `%${term}%`)) : undefined,
    )
    const [rows, [{ total }]] = await Promise.all([
      db.select({ id: campaignContacts.id, name: campaignContacts.name, phone: campaignContacts.phone, email: campaignContacts.email })
        .from(campaignContacts).where(where)
        .orderBy(asc(campaignContacts.createdAt), asc(campaignContacts.id)).limit(PAGE).offset((page - 1) * PAGE),
      db.select({ total: count() }).from(campaignContacts).where(where),
    ])
    return { contacts: rows, total: Number(total), page, pages: Math.max(1, Math.ceil(Number(total) / PAGE)) }
  })

export const removeGroupContactFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user)
    const [groupId] = asIds([data?.groupId])
    const [id] = asIds([data?.id])
    if (!groupId || !id) throw new Error('That contact is already gone.')
    const [g] = await db.select({ name: campaignContactGroups.name }).from(campaignContactGroups).where(eq(campaignContactGroups.id, groupId))
    const removed = await db.delete(campaignContacts).where(and(eq(campaignContacts.id, id), eq(campaignContacts.groupId, groupId)))
      .returning({ id: campaignContacts.id })
    if (!removed.length) throw new Error('That contact is already gone.')
    await db.update(campaignContactGroups).set({ updatedAt: new Date() }).where(eq(campaignContactGroups.id, groupId))
    return { groupId, groupName: g?.name ?? '', removed: removed.length }
  })
