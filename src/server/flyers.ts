import { createServerFn } from '@tanstack/react-start'
import { and, asc, count, desc, eq, gte, inArray, isNull, or } from 'drizzle-orm'
import { db } from '../db'
import { categories, contestants, eventFlyerKits, eventFlyers, events, flyerInspirations, user } from '../db/schema'
import { arcjetMiddleware } from '#/middleware/arcjetMiddleware'
import { authMiddleware } from '#/middleware/authMiddleware'
import {
  MAX_ORGANIZERS, MAX_SPONSORS, asFlyerEngine, asFlyerFormat, asFlyerKind, asInspirationKind, countdownLabel,
} from '#/lib/flyers'
import { assertEventAccess, isSuperAdmin } from './access-control'
import { processImageUpload } from './image-upload'
import { ENV_HELP, claudeAvailable, engineAvailable, engineStatus, flyerDailyLimit } from './flyer-ai/config'
import { AI_FLYER_PREFIX, INSPIRATION_PREFIX, deleteStudioObject } from './flyer-ai/storage'
import { enqueueFlyer, failStaleFlyers } from './jobs/flyer-generate'

// AI Flyer Studio (admin page: /admin/events/$eventId/flyers).
//
// Step 1: generate template candidates; the admin approves and locks one.
// Step 2: nominee and countdown flyers are made from the locked template.

const startOfTodayGmt = () => {
  const d = new Date()
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()))
}

async function eventOwnerId(eventId: string): Promise<string> {
  const [ev] = await db.select({ adminId: events.adminId }).from(events).where(eq(events.id, eventId))
  return ev?.adminId ?? ''
}

/** Platform library + the caller's own + the event owner's own. */
function visibleInspirations(userId: string, ownerId: string) {
  return or(isNull(flyerInspirations.ownerId), inArray(flyerInspirations.ownerId, [...new Set([userId, ownerId].filter(Boolean))]))
}

/** The event's approved, locked template (a finished template flyer), if any. */
async function lockedTemplate(eventId: string) {
  const [row] = await db
    .select({
      id: eventFlyers.id, imageUrl: eventFlyers.imageUrl, format: eventFlyers.format, engine: eventFlyers.engine,
      exactStrip: eventFlyers.exactStrip, lockedAt: eventFlyerKits.templateLockedAt, lockedBy: user.name,
    })
    .from(eventFlyerKits)
    .innerJoin(eventFlyers, eq(eventFlyerKits.templateFlyerId, eventFlyers.id))
    .leftJoin(user, eq(eventFlyerKits.templateLockedBy, user.id))
    .where(eq(eventFlyerKits.eventId, eventId))
  return row ?? null
}

async function usedToday(eventId: string) {
  const [row] = await db.select({ n: count() }).from(eventFlyers).where(and(eq(eventFlyers.eventId, eventId), gte(eventFlyers.createdAt, startOfTodayGmt())))
  return row?.n ?? 0
}

export const getFlyerStudioFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context, data: eventId }: any) => {
    const admin = context?.user
    await assertEventAccess(admin, eventId)
    const [[event], [kit], nominees] = await Promise.all([
      db.select({ id: events.id, title: events.title, imageUrl: events.imageUrl, startAt: events.startAt, endAt: events.endAt, eventType: events.eventType, adminId: events.adminId })
        .from(events).where(eq(events.id, eventId)),
      db.select().from(eventFlyerKits).where(eq(eventFlyerKits.eventId, eventId)),
      db.select({ id: contestants.id, name: contestants.name, code: contestants.code, imageUrl: contestants.imageUrl, flyerUrl: contestants.flyerUrl, category: categories.name, hiddenCategory: categories.isDefault })
        .from(contestants).innerJoin(categories, eq(contestants.categoryId, categories.id))
        .where(eq(categories.eventId, eventId))
        .orderBy(asc(categories.name), asc(contestants.order), asc(contestants.name)),
    ])
    const inspirations = await db
      .select({ id: flyerInspirations.id, title: flyerInspirations.title, kind: flyerInspirations.kind, imageUrl: flyerInspirations.imageUrl, ownerId: flyerInspirations.ownerId })
      .from(flyerInspirations)
      .where(visibleInspirations(admin.id, event.adminId))
      .orderBy(desc(flyerInspirations.createdAt))
    const isSuper = isSuperAdmin(admin)
    return {
      event,
      kit: {
        logoUrl: kit?.logoUrl ?? null,
        theme: kit?.theme ?? '',
        colors: kit?.colors ?? '',
        sponsors: kit?.sponsors ?? [],
        organizers: kit?.organizers ?? [],
      },
      nominees: nominees.map(({ hiddenCategory, ...n }) => ({ ...n, category: hiddenCategory ? null : n.category })),
      inspirations: inspirations.map((i) => ({
        ...i,
        library: i.ownerId === null,
        // Who can delete it: its owner, or a super admin (the only ones who manage the library).
        canDelete: isSuper || (i.ownerId !== null && i.ownerId === admin.id),
      })),
      engines: engineStatus(),
      claude: claudeAvailable(),
      // Env var names are only shown to super admins (they set up the server).
      setupHelp: isSuper ? ENV_HELP : null,
      isSuper,
      usage: { today: await usedToday(eventId), limit: isSuper ? null : flyerDailyLimit() },
      template: await lockedTemplate(eventId),
    }
  })

export const getEventFlyersFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context, data: eventId }: any) => {
    await assertEventAccess(context?.user, eventId)
    await failStaleFlyers(eventId)
    return await db
      .select({
        id: eventFlyers.id, kind: eventFlyers.kind, format: eventFlyers.format, engine: eventFlyers.engine, model: eventFlyers.model,
        status: eventFlyers.status, error: eventFlyers.error, imageUrl: eventFlyers.imageUrl, proof: eventFlyers.proof,
        prompt: eventFlyers.prompt, notes: eventFlyers.notes, exactStrip: eventFlyers.exactStrip,
        countdownLabel: eventFlyers.countdownLabel, countdownTarget: eventFlyers.countdownTarget,
        contestantId: eventFlyers.contestantId, nomineeName: contestants.name, nomineeCode: contestants.code, nomineeFlyerUrl: contestants.flyerUrl,
        inspirationId: eventFlyers.inspirationId, templateId: eventFlyers.templateId, createdAt: eventFlyers.createdAt, completedAt: eventFlyers.completedAt,
      })
      .from(eventFlyers)
      .leftJoin(contestants, eq(eventFlyers.contestantId, contestants.id))
      .where(eq(eventFlyers.eventId, eventId))
      .orderBy(desc(eventFlyers.createdAt))
      .limit(60)
  })

// --- Brand kit -----------------------------------------------------------------

type KitEntry = { name: string; logoUrl?: string | null; file?: string }

async function readBrandList(data: FormData, field: string, max: number, label: string) {
  let raw: unknown
  try {
    raw = JSON.parse(String(data.get(field) ?? '[]'))
  } catch {
    throw new Error(`The ${label} list couldn't be read. Reload the page and try again.`)
  }
  const list = (Array.isArray(raw) ? raw : []) as KitEntry[]
  if (list.length > max) throw new Error(`Add at most ${max} ${label}.`)
  const out: { name: string; logoUrl: string | null }[] = []
  for (const entry of list) {
    const name = String(entry?.name ?? '').trim().slice(0, 80)
    const file = entry?.file ? (data.get(entry.file) as File | null) : null
    const uploaded = await processImageUpload(file, { folder: 'flyer-kits', maxWidth: 800, maxHeight: 800, quality: 90 })
    // Only keep a URL the page got from us, never one typed in.
    const kept = typeof entry?.logoUrl === 'string' && entry.logoUrl.startsWith(`${process.env.R2_PUBLIC_DOMAIN}/`) ? entry.logoUrl : null
    const logoUrl = uploaded ?? kept
    if (!name && !logoUrl) continue
    out.push({ name, logoUrl })
  }
  return out
}

export const saveFlyerKitFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    if (!(data instanceof FormData)) throw new Error('Invalid form submission.')
    const eventId = String(data.get('eventId') ?? '')
    await assertEventAccess(context?.user, eventId)
    const [current] = await db.select({ logoUrl: eventFlyerKits.logoUrl }).from(eventFlyerKits).where(eq(eventFlyerKits.eventId, eventId))
    const sponsors = await readBrandList(data, 'sponsors', MAX_SPONSORS, 'sponsors')
    const organizers = await readBrandList(data, 'organizers', MAX_ORGANIZERS, 'organisers')
    const newLogo = await processImageUpload(data.get('logo') as File | null, { folder: 'flyer-kits', maxWidth: 1000, maxHeight: 1000, quality: 90 })
    const logoUrl = newLogo ?? (data.get('removeLogo') === 'true' ? null : current?.logoUrl ?? null)
    const values = {
      eventId,
      logoUrl,
      theme: String(data.get('theme') ?? '').trim().slice(0, 140) || null,
      colors: String(data.get('colors') ?? '').trim().slice(0, 120) || null,
      sponsors,
      organizers,
      updatedBy: context.user.id,
      updatedAt: new Date(),
    }
    const [saved] = await db.insert(eventFlyerKits).values(values).onConflictDoUpdate({ target: eventFlyerKits.eventId, set: values }).returning()
    return saved
  })

// --- Inspiration library ---------------------------------------------------------

export const addFlyerInspirationFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    if (!(data instanceof FormData)) throw new Error('Invalid form submission.')
    const admin = context?.user
    await assertEventAccess(admin, data.get('eventId'))
    const title = String(data.get('title') ?? '').trim().slice(0, 80)
    if (!title) throw new Error('Give the inspiration a short name.')
    const toLibrary = data.get('library') === 'true'
    if (toLibrary && !isSuperAdmin(admin)) throw new Error('Only super admins can add to the shared library.')
    const imageUrl = await processImageUpload(data.get('image') as File | null, { folder: INSPIRATION_PREFIX.slice(0, -1), maxWidth: 1600, maxHeight: 1600, quality: 88 })
    if (!imageUrl) throw new Error('Choose an image of the design you like.')
    const [row] = await db.insert(flyerInspirations).values({
      title,
      kind: asInspirationKind(data.get('kind')),
      imageUrl,
      ownerId: toLibrary ? null : admin.id,
      createdBy: admin.id,
    }).returning()
    return row
  })

export const deleteFlyerInspirationFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin = context?.user
    const id = String(data?.id ?? '')
    const [row] = await db.select().from(flyerInspirations).where(eq(flyerInspirations.id, id))
    if (!row) throw new Error("We couldn't find that inspiration. It may have been removed.")
    const allowed = isSuperAdmin(admin) || (row.ownerId !== null && row.ownerId === admin?.id)
    if (!allowed) throw new Error(row.ownerId === null ? 'Only super admins can remove designs from the shared library.' : "You can only remove inspirations you added.")
    await db.delete(flyerInspirations).where(eq(flyerInspirations.id, id))
    await deleteStudioObject(row.imageUrl, INSPIRATION_PREFIX)
    return { ok: true, title: row.title }
  })

// --- Generating ------------------------------------------------------------------

type GenerateInput = {
  eventId: string; kind: string; format: string; engine: string
  contestantId?: string | null; inspirationId?: string | null; exactStrip?: boolean
  notes?: string | null; countdownTarget?: string | null; countdownLabel?: string | null
}

async function queueFlyer(admin: any, input: GenerateInput) {
  const eventId = String(input?.eventId ?? '')
  await assertEventAccess(admin, eventId)
  const kind = asFlyerKind(input.kind)
  const format = asFlyerFormat(input.format)
  const engine = asFlyerEngine(input.engine)
  if (!kind || !format || !engine) throw new Error('Choose the flyer type, size and AI.')
  if (!engineAvailable(engine)) throw new Error("That AI isn't switched on. Pick another one.")
  if (!isSuperAdmin(admin) && (await usedToday(eventId)) >= flyerDailyLimit()) {
    throw new Error(`This event has used today's ${flyerDailyLimit()} AI flyers. More can be made tomorrow.`)
  }

  // Templates are designed while none is locked; flyers need the locked one.
  const template = await lockedTemplate(eventId)
  if (kind === 'template' && template) throw new Error('This event already has a locked template. Unlock it to design a new one.')
  if (kind !== 'template' && !template) throw new Error('Approve and lock an event template first. Every flyer is made from it.')

  let contestantId: string | null = null
  let nomineeName: string | null = null
  let target: Date | null = null
  let label: string | null = null
  if (kind === 'nominee') {
    const [n] = await db.select({ id: contestants.id, name: contestants.name }).from(contestants)
      .innerJoin(categories, eq(contestants.categoryId, categories.id))
      .where(and(eq(contestants.id, String(input.contestantId ?? '')), eq(categories.eventId, eventId)))
    if (!n) throw new Error('Choose the nominee this flyer is for.')
    contestantId = n.id
    nomineeName = n.name
  } else if (kind === 'countdown') {
    target = input.countdownTarget ? new Date(input.countdownTarget) : null
    if (!target || Number.isNaN(target.getTime())) throw new Error('Choose the date this flyer counts down to.')
    label = String(input.countdownLabel ?? '').trim().slice(0, 40) || countdownLabel(target)
    if (!label) throw new Error('That date has already passed. Choose a date in the future.')
  }

  // The inspiration shapes the template; flyers follow the template instead.
  let inspirationId: string | null = null
  if (kind === 'template' && input.inspirationId) {
    const [insp] = await db.select({ id: flyerInspirations.id }).from(flyerInspirations)
      .where(and(eq(flyerInspirations.id, String(input.inspirationId)), visibleInspirations(admin.id, await eventOwnerId(eventId))))
    if (!insp) throw new Error("That inspiration isn't available any more. Choose another.")
    inspirationId = insp.id
  }

  const [row] = await db.insert(eventFlyers).values({
    eventId, kind, format, engine, contestantId, inspirationId,
    templateId: template?.id ?? null,
    countdownTarget: target, countdownLabel: label,
    // Flyers keep the template's choice, so they match it.
    exactStrip: template ? template.exactStrip : input.exactStrip !== false,
    notes: String(input.notes ?? '').trim().slice(0, 600) || null,
    createdBy: admin.id,
  }).returning({ id: eventFlyers.id })
  try {
    await enqueueFlyer(row.id)
  } catch (err: any) {
    console.error('[FLYERS] could not queue', row.id, err?.message)
    await db.update(eventFlyers).set({ status: 'failed', error: "The flyer queue isn't reachable right now. Try again shortly." }).where(eq(eventFlyers.id, row.id))
    throw new Error("The flyer queue isn't reachable right now. Try again shortly.")
  }
  return { id: row.id, kind, engine, nomineeName, countdownLabel: label }
}

export const generateFlyerFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => queueFlyer(context?.user, data))

/** Same settings as an earlier flyer, as a new flyer. */
export const regenerateFlyerFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const [old] = await db.select().from(eventFlyers).where(eq(eventFlyers.id, String(data?.id ?? '')))
    if (!old) throw new Error("We couldn't find that flyer. It may have been deleted.")
    await assertEventAccess(context?.user, old.eventId)
    return queueFlyer(context?.user, {
      eventId: old.eventId, kind: old.kind, format: old.format,
      engine: data?.engine ?? old.engine,
      contestantId: old.contestantId, inspirationId: old.inspirationId, exactStrip: old.exactStrip, notes: old.notes,
      countdownTarget: old.countdownTarget?.toISOString() ?? null,
      // A countdown is re-labelled for today, unless the admin had typed their own line.
      countdownLabel: old.countdownTarget && old.countdownLabel === countdownLabel(old.countdownTarget, old.createdAt) ? null : old.countdownLabel,
    })
  })

async function flyerFor(admin: any, id: unknown) {
  const [row] = await db.select({ id: eventFlyers.id, eventId: eventFlyers.eventId, imageUrl: eventFlyers.imageUrl, contestantId: eventFlyers.contestantId, kind: eventFlyers.kind, title: events.title })
    .from(eventFlyers).innerJoin(events, eq(eventFlyers.eventId, events.id)).where(eq(eventFlyers.id, String(id ?? '')))
  if (!row) throw new Error("We couldn't find that flyer. It may have been deleted.")
  await assertEventAccess(admin, row.eventId)
  return row
}

export const deleteFlyerFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const row = await flyerFor(context?.user, data?.id)
    if ((await lockedTemplate(row.eventId))?.id === row.id) throw new Error('This is the locked event template. Unlock it before deleting it.')
    await db.delete(eventFlyers).where(eq(eventFlyers.id, row.id))
    // Keep the file if a nominee's page still shows it as their flyer.
    const [inUse] = row.imageUrl ? await db.select({ id: contestants.id }).from(contestants).where(eq(contestants.flyerUrl, row.imageUrl)).limit(1) : []
    if (!inUse) await deleteStudioObject(row.imageUrl, AI_FLYER_PREFIX)
    return { ok: true, eventTitle: row.title, keptForNominee: Boolean(inUse) }
  })

/** Shows the flyer on the nominee's public page (their campaign flyer). */
export const setNomineeFlyerFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const row = await flyerFor(context?.user, data?.id)
    if (row.kind !== 'nominee' || !row.contestantId || !row.imageUrl) throw new Error('Only a finished nominee flyer can be used on a nominee page.')
    const [n] = await db.update(contestants).set({ flyerUrl: row.imageUrl }).where(eq(contestants.id, row.contestantId)).returning({ id: contestants.id, name: contestants.name })
    if (!n) throw new Error('That nominee was removed.')
    return { ok: true, contestantId: n.id, nomineeName: n.name, eventTitle: row.title }
  })

// --- Template approval ------------------------------------------------------------

/** Approves a finished template candidate and locks it as the event's base design. */
export const lockFlyerTemplateFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const row = await flyerFor(context?.user, data?.id)
    if (row.kind !== 'template' || !row.imageUrl) throw new Error('Only a finished template can be approved.')
    if (await lockedTemplate(row.eventId)) throw new Error('This event already has a locked template. Unlock it first.')
    const values = { eventId: row.eventId, templateFlyerId: row.id, templateLockedAt: new Date(), templateLockedBy: context.user.id }
    await db.insert(eventFlyerKits).values(values).onConflictDoUpdate({ target: eventFlyerKits.eventId, set: values })
    return { ok: true, eventId: row.eventId, eventTitle: row.title }
  })

/** Unlocks the template so a new one can be designed. Flyers already made are kept. */
export const unlockFlyerTemplateFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const eventId = String(data?.eventId ?? '')
    await assertEventAccess(context?.user, eventId)
    const current = await lockedTemplate(eventId)
    if (!current) return { ok: true, changed: false }
    await db.update(eventFlyerKits).set({ templateFlyerId: null, templateLockedAt: null, templateLockedBy: null }).where(eq(eventFlyerKits.eventId, eventId))
    return { ok: true, changed: true }
  })
