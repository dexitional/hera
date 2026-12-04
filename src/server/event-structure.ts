import { and, asc, count, eq, gte, lt, sql } from 'drizzle-orm';
import { categories, contestants, eventTransactions } from '../db/schema';
import { asEventType, asVotingCycle, currentCycleFor, cycleAnchor, cycleAt, cyclesUntil, usesCategories, type CycleWindow, type EventType } from '#/lib/event-types';

// Keeps an event's categories in line with its type (see lib/event-types.ts).
// Kept out of tenant-events.ts for the client-bundle reason documented in
// paystack-credit.ts.

/** Code of the hidden category; category codes are unique per event only. */
export const DEFAULT_CATEGORY_CODE = 'ALL';

/**
 * Pageants and reality shows: make sure exactly one hidden category holds the
 * nominees (created, or the event's single existing category taken over), named
 * after the event since nominee-facing text shows it. Dinners: a hidden
 * category becomes a normal, visible one the organiser can rename.
 * `tx` is a drizzle transaction (or the db).
 */
export async function syncEventStructure(tx: any, event: { id: string; title: string; eventType: EventType }) {
  if (usesCategories(event.eventType)) {
    await tx.update(categories).set({ isDefault: false }).where(and(eq(categories.eventId, event.id), eq(categories.isDefault, true)));
    return;
  }

  const existing = await tx
    .select({ id: categories.id, isDefault: categories.isDefault })
    .from(categories)
    .where(eq(categories.eventId, event.id))
    .orderBy(asc(categories.createdAt));

  if (existing.length === 0) {
    await tx.insert(categories).values({ eventId: event.id, name: event.title, description: '', code: DEFAULT_CATEGORY_CODE, isDefault: true });
    return;
  }
  if (existing.length > 1) {
    // Only categories that hold nominees get in the way; empty ones are dropped.
    const counts = await Promise.all(
      existing.map(async (c: any) => {
        const [{ total }] = await tx.select({ total: count() }).from(contestants).where(eq(contestants.categoryId, c.id));
        return { ...c, nominees: Number(total) };
      }),
    );
    const used = counts.filter((c) => c.nominees > 0);
    if (used.length > 1) {
      throw new Error(
        `This event has nominees in ${used.length} categories. A Beauty Pageant or Reality Show has a single list of nominees: ` +
          'move them into one category (or remove the extra categories) first, or keep the event as a Dinner.',
      );
    }
    const keep = used[0] ?? counts[0];
    for (const c of counts) if (c.id !== keep.id) await tx.delete(categories).where(eq(categories.id, c.id));
    existing.splice(0, existing.length, keep);
  }
  await tx.update(categories).set({ isDefault: true, name: event.title }).where(eq(categories.id, existing[0].id));
}

/** The hidden category of an event without categories, or null. */
export async function defaultCategoryId(tx: any, eventId: string): Promise<string | null> {
  const [row] = await tx.select({ id: categories.id }).from(categories).where(and(eq(categories.eventId, eventId), eq(categories.isDefault, true)));
  return row?.id ?? null;
}

/** WHERE fragment: transactions made inside a voting cycle. */
export const inCycle = (w: CycleWindow) => and(gte(eventTransactions.createdAt, w.start), lt(eventTransactions.createdAt, w.end));

/**
 * Paid votes summed over the joined transactions, only inside the cycle when
 * one is given (reality shows), else all of them.
 */
export const paidVotesIn = (w: CycleWindow | null) =>
  w
    ? sql<number>`coalesce(sum(case when ${eventTransactions.payStatus} and ${eventTransactions.createdAt} >= ${w.start.toISOString()} and ${eventTransactions.createdAt} < ${w.end.toISOString()} then ${eventTransactions.votes} else 0 end), 0)::int`
    : sql<number>`coalesce(sum(case when ${eventTransactions.payStatus} then ${eventTransactions.votes} else 0 end), 0)::int`;

/**
 * Which cycle a results view covers. `requested` is a cycle index, 'all' for
 * every vote, or empty for the current cycle. Events without cycles: null.
 */
export function resultsCycle(event: any, requested: unknown, now = new Date()): { cycle: CycleWindow | null; cycles: CycleWindow[] } {
  const kind = asVotingCycle(asEventType(event.eventType), event.votingCycle);
  const current = currentCycleFor(event, now);
  if (kind === 'none' || !current) return { cycle: null, cycles: [] };
  // Every cycle from the current one back to the first.
  const cycles = cyclesUntil(kind, cycleAnchor(event), current.start);
  if (requested === 'all') return { cycle: null, cycles };
  const index = typeof requested === 'number' || (typeof requested === 'string' && requested.trim() !== '') ? Number(requested) : NaN;
  if (Number.isInteger(index) && index >= 0 && index <= current.index) {
    return { cycle: cycleAt(kind, cycleAnchor(event), index), cycles };
  }
  return { cycle: current, cycles };
}

/** Every 4-digit nominee code in use, for the next-in-sequence allocation (lib/contestant-codes.ts). */
export async function loadSequentialCodes(tx: any): Promise<string[]> {
  const rows = await tx.select({ code: contestants.code }).from(contestants).where(sql`${contestants.code} ~ '^[1-9][0-9]{3}$'`);
  return rows.map((r: any) => r.code);
}

/** What checking an import sheet needs to know about an event (see lib/nominee-import.ts). */
export async function loadImportContext(tx: any, eventId: string, codesInSheet: string[]) {
  const { events } = await import('../db/schema');
  const [event] = await tx.select({ id: events.id, eventType: events.eventType }).from(events).where(eq(events.id, eventId));
  if (!event) throw new Error("We couldn't find that event.");
  const cats = await tx
    .select({ id: categories.id, name: categories.name, code: categories.code, isDefault: categories.isDefault })
    .from(categories)
    .where(eq(categories.eventId, eventId));
  const withCategories = usesCategories(event.eventType);
  const wanted = [...new Set(codesInSheet.filter(Boolean))];
  const taken = wanted.length
    ? await tx.select({ code: contestants.code }).from(contestants).where(sql`${contestants.code} in (${sql.join(wanted.map((c) => sql`${c}`), sql`, `)})`)
    : [];
  return {
    withCategories,
    categories: cats.filter((c: any) => !c.isDefault).map((c: any) => ({ id: c.id, name: c.name, code: c.code })),
    defaultCategoryId: withCategories ? null : (cats.find((c: any) => c.isDefault)?.id ?? null),
    takenCodes: new Set<string>(taken.map((t: any) => t.code)),
  };
}
