import { eq } from 'drizzle-orm'
import { db } from '../db'
import {
  activityLogs, blogPosts, candidates, categories, contestants, elections, events, positions, user, voters,
} from '../db/schema'
import type { ActivityCategory } from '#/lib/activity'
import { describeCall, labelFromCall, SERVER_FN_ACTIVITIES, targetIdFor, type TargetType } from './activity-catalog'

// Writes the activity log. Server only. Logging must never break the action
// it records, so every write swallows (and reports) its own errors.

// `id` is a platform account; nominees in their portal have none, only a name.
export type Actor = { id?: string | null; name?: string | null; email?: string | null } | null | undefined

export type ActivityEntry = {
  actor: Actor
  action: string
  category: ActivityCategory
  summary: string
  target?: { type: string; id?: string | null; label?: string | null }
  meta?: Record<string, unknown>
  ipAddress?: string | null
  userAgent?: string | null
}

/** Client IP and user agent from request headers (first proxy hop wins). */
export function clientInfo(headers: Headers | null | undefined): { ipAddress: string | null; userAgent: string | null } {
  if (!headers) return { ipAddress: null, userAgent: null }
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim()
  const ip = headers.get('cf-connecting-ip') || forwarded || headers.get('x-real-ip') || null
  return { ipAddress: ip ? ip.slice(0, 64) : null, userAgent: headers.get('user-agent')?.slice(0, 400) ?? null }
}

const clip = (v: string | null | undefined, n: number) => (v == null ? null : String(v).slice(0, n))

export async function recordActivity(e: ActivityEntry): Promise<void> {
  try {
    await db.insert(activityLogs).values({
      userId: e.actor?.id ?? null,
      actorName: clip(e.actor?.name, 200),
      actorEmail: clip(e.actor?.email, 320),
      action: e.action,
      category: e.category,
      summary: clip(e.summary, 500)!,
      targetType: e.target?.type ?? null,
      targetId: clip(e.target?.id, 64),
      targetLabel: clip(e.target?.label, 200),
      meta: e.meta && Object.keys(e.meta).length ? e.meta : null,
      ipAddress: clip(e.ipAddress, 64),
      userAgent: clip(e.userAgent, 400),
    })
  } catch (err) {
    console.error('[ACTIVITY] could not record', e.action, err)
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The current name of a target, or undefined when unknown or gone. */
export async function lookupTargetLabel(type: TargetType | string, id: string | undefined): Promise<string | undefined> {
  if (!id) return undefined
  try {
    if (type === 'user') {
      const [u] = await db.select({ name: user.name, email: user.email }).from(user).where(eq(user.id, id))
      return u ? `${u.name} (${u.email})` : undefined
    }
    if (!UUID.test(id)) return undefined // every other table is keyed by uuid
    const one = async (q: Promise<{ v: string }[]>) => (await q)[0]?.v
    switch (type) {
      case 'event': return await one(db.select({ v: events.title }).from(events).where(eq(events.id, id)))
      case 'category': return await one(db.select({ v: categories.name }).from(categories).where(eq(categories.id, id)))
      case 'nominee': return await one(db.select({ v: contestants.name }).from(contestants).where(eq(contestants.id, id)))
      case 'election': return await one(db.select({ v: elections.title }).from(elections).where(eq(elections.id, id)))
      case 'position': return await one(db.select({ v: positions.title }).from(positions).where(eq(positions.id, id)))
      case 'candidate': return await one(db.select({ v: candidates.name }).from(candidates).where(eq(candidates.id, id)))
      case 'voter': return await one(db.select({ v: voters.name }).from(voters).where(eq(voters.id, id)))
      case 'post': return await one(db.select({ v: blogPosts.title }).from(blogPosts).where(eq(blogPosts.id, id)))
      default: return undefined
    }
  } catch {
    return undefined
  }
}

/**
 * Called by authMiddleware around an admin server function. Returns null for
 * functions that aren't logged. The name is looked up before the call (so a
 * deleted thing is still named) and the row is written only if it succeeds.
 */
export async function beginServerFnActivity(name: string | undefined, data: any) {
  const entry = name ? SERVER_FN_ACTIVITIES[name] : undefined
  if (!entry) return null
  const before = entry.created ? undefined : targetIdFor(entry, data)
  const known = labelFromCall(data, undefined) ?? (entry.target ? await lookupTargetLabel(entry.target, before) : undefined)

  return async (actor: Actor, result: any, headers: Headers | null | undefined, impersonatedBy?: string | null) => {
    try {
      const id = targetIdFor(entry, data, result)
      const label = known ?? labelFromCall(data, result) ?? (entry.target && id && id !== before ? await lookupTargetLabel(entry.target, id) : undefined)
      await recordActivity({
        actor,
        action: entry.action,
        category: entry.category,
        summary: describeCall(entry, data, result, label),
        target: entry.target ? { type: entry.target, id, label } : undefined,
        // A super admin signed in as this user did it.
        meta: { ...entry.meta?.(data, result), ...(impersonatedBy ? { impersonatedBy } : {}) },
        ...clientInfo(headers),
      })
    } catch (err) {
      console.error('[ACTIVITY] could not describe', name, err)
    }
  }
}
