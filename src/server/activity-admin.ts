import { createServerFn } from '@tanstack/react-start'
import { and, count, desc, eq, gte, ilike, lt, max, or, sql, type SQL } from 'drizzle-orm'
import XLSX from 'xlsx-js-style'
import { db } from '../db'
import { activityLogs, session, user } from '../db/schema'
import { arcjetMiddleware } from '#/middleware/arcjetMiddleware'
import { authMiddleware } from '#/middleware/authMiddleware'
import { activityFilename, activityRange, describeActivityFilters, normalizeActivityFilters, type ActivityFilters } from '#/lib/activity'
import { buildActivityWorkbook } from './activity-export'

// Super admins: read, export and print the activity log (all users, or one).

const MAX_EXPORT_ROWS = 20_000
const MAX_PRINT_ROWS = 2_000

function assertSuperAdmin(context: any) {
  const admin: any = context?.user
  if (!admin || admin.role !== 'super') throw new Error('Forbidden: super admin access required.')
  return admin
}

const columns = {
  id: activityLogs.id,
  createdAt: activityLogs.createdAt,
  userId: activityLogs.userId,
  actorName: activityLogs.actorName,
  actorEmail: activityLogs.actorEmail,
  action: activityLogs.action,
  category: activityLogs.category,
  summary: activityLogs.summary,
  targetType: activityLogs.targetType,
  targetId: activityLogs.targetId,
  targetLabel: activityLogs.targetLabel,
  ipAddress: activityLogs.ipAddress,
  userAgent: activityLogs.userAgent,
}

// A user's activity: what they did, what was done to their account, and
// events transferred to or from them.
const aboutUser = (userId: string) =>
  or(
    eq(activityLogs.userId, userId),
    and(eq(activityLogs.targetType, 'user'), eq(activityLogs.targetId, userId)),
    and(eq(activityLogs.action, 'event.transfer'), or(sql`${activityLogs.meta}->>'toUserId' = ${userId}`, sql`${activityLogs.meta}->>'fromUserId' = ${userId}`)),
  )!

function whereFor(f: ActivityFilters): SQL | undefined {
  const conds: SQL[] = []
  if (f.userId) conds.push(aboutUser(f.userId))
  if (f.category) conds.push(eq(activityLogs.category, f.category))
  const { start, end } = activityRange(f)
  if (start) conds.push(gte(activityLogs.createdAt, start))
  if (end) conds.push(lt(activityLogs.createdAt, end))
  if (f.search) {
    const p = `%${f.search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`
    conds.push(or(
      ilike(activityLogs.summary, p), ilike(activityLogs.actorName, p), ilike(activityLogs.actorEmail, p),
      ilike(activityLogs.targetLabel, p), ilike(activityLogs.ipAddress, p),
    )!)
  }
  return conds.length ? and(...conds) : undefined
}

async function userLabel(userId: string | undefined) {
  if (!userId) return null
  const [u] = await db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, userId))
  return u ? `${u.name} (${u.email})` : null
}

export const getActivityLogFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context)
    const filters = normalizeActivityFilters(data)
    const page = Math.max(Number(data?.page) || 1, 1)
    const pageSize = Math.min(Math.max(Number(data?.pageSize) || 25, 1), 100)
    const where = whereFor(filters)
    const [rows, [{ total }]] = await Promise.all([
      db.select(columns).from(activityLogs).where(where)
        .orderBy(desc(activityLogs.createdAt), desc(activityLogs.id))
        .limit(pageSize).offset((page - 1) * pageSize),
      db.select({ total: count() }).from(activityLogs).where(where),
    ])
    return {
      rows,
      pagination: { totalCount: total, totalPages: Math.max(Math.ceil(total / pageSize), 1), currentPage: page, pageSize },
    }
  })

/** Rows for the printable log (newest first, capped). */
export const getActivityPrintFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin = assertSuperAdmin(context)
    const filters = normalizeActivityFilters(data)
    const where = whereFor(filters)
    const [rows, [{ total }], label] = await Promise.all([
      db.select(columns).from(activityLogs).where(where).orderBy(desc(activityLogs.createdAt), desc(activityLogs.id)).limit(MAX_PRINT_ROWS),
      db.select({ total: count() }).from(activityLogs).where(where),
      userLabel(filters.userId),
    ])
    return {
      rows,
      total,
      limit: MAX_PRINT_ROWS,
      userLabel: label,
      filters: describeActivityFilters(filters, label),
      generatedAt: new Date(),
      generatedBy: `${admin.name} (${admin.email})`,
    }
  })

// POST so the export itself is recorded (see activity-catalog.ts).
export const exportActivityLogFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin = assertSuperAdmin(context)
    const filters = normalizeActivityFilters(data)
    const where = whereFor(filters)
    const [[{ total }], label] = await Promise.all([db.select({ total: count() }).from(activityLogs).where(where), userLabel(filters.userId)])
    if (total > MAX_EXPORT_ROWS) {
      throw new Error(`That's ${total.toLocaleString()} entries, more than one export can hold (${MAX_EXPORT_ROWS.toLocaleString()}). Narrow the dates or category, then export again.`)
    }
    const rows = await db.select(columns).from(activityLogs).where(where).orderBy(desc(activityLogs.createdAt), desc(activityLogs.id))
    const exportedAt = new Date()
    const workbook = buildActivityWorkbook(rows, {
      title: label ? `Activity log: ${label}` : 'Heravote activity log',
      filters: describeActivityFilters(filters, label),
      exportedAt,
      exportedBy: `${admin.name} (${admin.email})`,
    })
    return {
      filename: activityFilename(label ? label.replace(/\s*\(.*\)$/, '') : 'all-users', exportedAt),
      base64Data: XLSX.write(workbook, { type: 'base64', bookType: 'xlsx', compression: true }) as string,
      rowCount: rows.length,
    }
  })

/** When an account was created, last signed in, last did something, and how many devices are signed in. */
export const getUserAccountInsightsFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data: userId }: any) => {
    assertSuperAdmin(context)
    const id = String(userId ?? '')
    const since = new Date(Date.now() - 30 * 86_400_000)
    const [[account], [signIn], [last], [recent], [sessions]] = await Promise.all([
      db.select({ createdAt: user.createdAt, updatedAt: user.updatedAt }).from(user).where(eq(user.id, id)),
      db.select({ at: max(activityLogs.createdAt) }).from(activityLogs).where(and(eq(activityLogs.userId, id), eq(activityLogs.action, 'auth.sign_in'))),
      db.select({ at: max(activityLogs.createdAt) }).from(activityLogs).where(eq(activityLogs.userId, id)),
      db.select({
        signIns: sql<number>`count(*) filter (where ${activityLogs.action} = 'auth.sign_in' and ${activityLogs.userId} = ${id})::int`,
        failed: sql<number>`count(*) filter (where ${activityLogs.action} = 'auth.sign_in_failed')::int`,
        actions: sql<number>`count(*) filter (where ${activityLogs.userId} = ${id})::int`,
      }).from(activityLogs).where(and(aboutUser(id), gte(activityLogs.createdAt, since))),
      db.select({ active: count() }).from(session).where(and(eq(session.userId, id), sql`${session.expiresAt} > now()`)),
    ])
    if (!account) throw new Error("We couldn't find that account. It may have been deleted.")
    return {
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
      lastSignInAt: signIn?.at ?? null,
      lastActivityAt: last?.at ?? null,
      signIns30d: recent?.signIns ?? 0,
      failedSignIns30d: recent?.failed ?? 0,
      actions30d: recent?.actions ?? 0,
      activeSessions: sessions?.active ?? 0,
    }
  })
