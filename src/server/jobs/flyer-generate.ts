import { Queue, Worker, type Job } from 'bullmq'
import { and, eq, inArray, lt } from 'drizzle-orm'
import { db } from '../../db'
import { categories, contestants, eventFlyerKits, eventFlyers, events, flyerInspirations } from '../../db/schema'
import { asFlyerEngine, asFlyerFormat, asFlyerKind, siteHost } from '../../lib/flyers'
import { buildFlyerBrief } from '../flyer-ai/brief'
import { directFlyer, proofreadFlyer } from '../flyer-ai/claude'
import { finishFlyer } from '../flyer-ai/compose'
import { claudeAvailable, engineAvailable } from '../flyer-ai/config'
import { FlyerEngineError, renderFlyer } from '../flyer-ai/engines'
import { AI_FLYER_PREFIX, deleteStudioObject, uploadFlyerImage } from '../flyer-ai/storage'
import { connection } from './connection'

// AI flyer generation on a BullMQ queue: an image model can take a minute or
// more, so the admin's request only queues the flyer and the page polls.
//
//   queued -> designing (Claude writes the brief) -> rendering -> done | failed
//
// Nominee and countdown flyers are made from the event's locked template
// (row.templateId), loaded here as the first reference image.
//
// Jobs are not retried automatically (each attempt costs money); the admin
// can press Regenerate. Higgsfield gets the flyer id as its Idempotency-Key,
// so a job re-run after a crash doesn't pay for the same image twice.

type FlyerJob = { flyerId: string }

const QUEUE_NAME = 'heravote-flyers'
const CONCURRENCY = 3
/** A flyer still pending after this long is treated as failed. */
export const FLYER_STALE_MS = 20 * 60 * 1000

let queue: Queue<FlyerJob> | null = null
const getQueue = () => (queue ??= new Queue<FlyerJob>(QUEUE_NAME, { connection: connection() }))

export async function enqueueFlyer(flyerId: string): Promise<void> {
  ensureFlyerWorker()
  await getQueue().add('generate', { flyerId }, { jobId: flyerId, attempts: 1, removeOnComplete: 500, removeOnFail: 500 })
}

/** Marks flyers stuck in a pending state (e.g. lost in a crash) as failed. */
export async function failStaleFlyers(eventId: string): Promise<void> {
  await db
    .update(eventFlyers)
    .set({ status: 'failed', error: 'This took too long and was stopped. Press Regenerate to try again.', completedAt: new Date() })
    .where(and(
      eq(eventFlyers.eventId, eventId),
      inArray(eventFlyers.status, ['queued', 'designing', 'rendering']),
      lt(eventFlyers.createdAt, new Date(Date.now() - FLYER_STALE_MS)),
    ))
}

const setFlyer = (id: string, patch: Partial<typeof eventFlyers.$inferInsert>) =>
  db.update(eventFlyers).set(patch).where(eq(eventFlyers.id, id)).returning({ id: eventFlyers.id })

async function processFlyer(job: Job<FlyerJob>): Promise<void> {
  const id = job.data.flyerId
  const [row] = await db.select().from(eventFlyers).where(eq(eventFlyers.id, id))
  if (!row || row.status === 'done' || row.status === 'failed') return
  const kind = asFlyerKind(row.kind)!
  const format = asFlyerFormat(row.format)!
  const engine = asFlyerEngine(row.engine)!

  try {
    if (!engineAvailable(engine)) throw new FlyerEngineError('That AI is no longer switched on. Pick another one.')
    await setFlyer(id, { status: 'designing' })

    const [[event], [kit], [inspiration], [nominee], [template]] = await Promise.all([
      db.select({ id: events.id, title: events.title }).from(events).where(eq(events.id, row.eventId)),
      db.select().from(eventFlyerKits).where(eq(eventFlyerKits.eventId, row.eventId)),
      row.inspirationId ? db.select({ imageUrl: flyerInspirations.imageUrl }).from(flyerInspirations).where(eq(flyerInspirations.id, row.inspirationId)) : Promise.resolve([]),
      row.contestantId
        ? db.select({ name: contestants.name, code: contestants.code, imageUrl: contestants.imageUrl, tagline: contestants.tagline, category: categories.name, hidden: categories.isDefault })
            .from(contestants).innerJoin(categories, eq(contestants.categoryId, categories.id)).where(eq(contestants.id, row.contestantId))
        : Promise.resolve([]),
      row.templateId
        ? db.select({ imageUrl: eventFlyers.imageUrl, format: eventFlyers.format }).from(eventFlyers).where(eq(eventFlyers.id, row.templateId))
        : Promise.resolve([]),
    ])
    if (!event) return // event deleted: the flyer row went with it
    if (kind === 'nominee' && !nominee) throw new FlyerEngineError('That nominee was removed.')
    if (kind !== 'template' && !template?.imageUrl) throw new FlyerEngineError("The event's template was deleted. Approve and lock a template, then try again.")

    const baseUrl = process.env.VITE_BASE_URL || process.env.BETTER_AUTH_URL || 'https://heravote.com'
    const brief = buildFlyerBrief({
      kind,
      format,
      event,
      kit: kit ?? null,
      nominee: nominee ? { ...nominee, category: nominee.hidden ? null : nominee.category } : null,
      countdown: kind === 'countdown' && row.countdownTarget ? { target: row.countdownTarget, label: row.countdownLabel ?? '' } : null,
      inspirationUrl: inspiration?.imageUrl ?? null,
      template: template?.imageUrl ? { url: template.imageUrl, format: asFlyerFormat(template.format) ?? format } : null,
      exactStrip: row.exactStrip,
      notes: row.notes,
      host: siteHost(baseUrl),
      baseUrl,
    })

    let prompt = brief.prompt
    if (claudeAvailable()) {
      try {
        const direction = await directFlyer({ brief, engine, kind, format })
        if (direction) prompt = direction.prompt
      } catch (err: any) {
        console.error('[FLYERS] art direction failed, using the basic brief:', err?.message)
      }
    }
    await setFlyer(id, { status: 'rendering', prompt })

    const { image, model } = await renderFlyer(engine, { prompt, references: brief.references, format, idempotencyKey: id })
    const finished = await finishFlyer(image, format, brief.strip)
    const imageUrl = await uploadFlyerImage(finished, row.eventId)

    let proof = null
    if (claudeAvailable() && brief.texts.length) {
      proof = await proofreadFlyer(finished, brief.texts).catch((err) => {
        console.error('[FLYERS] proofread failed:', err?.message)
        return null
      })
    }
    const saved = await setFlyer(id, { status: 'done', imageUrl, model, proof, error: null, completedAt: new Date() })
    // Deleted while it was being made: don't leave the image behind.
    if (!saved.length) await deleteStudioObject(imageUrl, AI_FLYER_PREFIX)
  } catch (err: any) {
    console.error(`[FLYERS] flyer ${id} failed:`, err?.message)
    const message = err instanceof FlyerEngineError ? err.message : "Something went wrong while making this flyer. Press Regenerate to try again."
    await setFlyer(id, { status: 'failed', error: message, completedAt: new Date() })
  }
}

const WORKER_KEY = '__heravoteFlyerWorker'
const registry = globalThis as unknown as { [WORKER_KEY]?: Worker<FlyerJob> | null }

/** Starts this process's flyer worker (idempotent); see plugins/jobs.ts. */
export function ensureFlyerWorker(): void {
  if (registry[WORKER_KEY] || process.env.HERAVOTE_DISABLE_WORKERS === '1') return
  const worker = new Worker<FlyerJob>(QUEUE_NAME, processFlyer, {
    connection: connection(),
    concurrency: CONCURRENCY,
    // Image models can take several minutes; keep the lock alive meanwhile.
    lockDuration: 10 * 60 * 1000,
  })
  registry[WORKER_KEY] = worker
  worker.on('error', (err) => console.error('[FLYERS] worker error:', err?.message))
}

export async function closeFlyerWorker(): Promise<void> {
  const w = registry[WORKER_KEY]
  registry[WORKER_KEY] = null
  await Promise.allSettled([w?.close(), queue?.close()])
  queue = null
}
