import { createServerFn } from '@tanstack/react-start';
import { and, count, eq, inArray, isNull, sql } from 'drizzle-orm';
import { db } from '../db';
import { categories, contestants, events, eventTransactions, eventWithdrawals, nomineeChatMessages } from '../db/schema';
import { authMiddleware } from '#/middleware/authMiddleware';
import { arcjetMiddleware } from '#/middleware/arcjetMiddleware';
import { assertSuperAdmin } from './access-control';
import { confirmsTitle, nothingSelected, RESET_PARTS, withImpliedParts } from '#/lib/event-reset';
import { usesCategories } from '#/lib/event-types';

// Super admins only: wipe chosen parts of an event (votes and payment
// records, nominees, categories, group chat). Permanent. Withdrawals are an
// audit ledger and are never deleted, so payment records can't be wiped while
// the event has payouts that haven't been voided.

/** How much each part of the reset would delete. */
export const getEventResetSummaryFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user);
    const eventId = String(data?.eventId ?? '');
    const [event] = await db.select({ id: events.id, title: events.title, eventType: events.eventType }).from(events).where(eq(events.id, eventId));
    if (!event) throw new Error("We couldn't find that event.");

    const inEvent = eq(categories.eventId, eventId);
    const [[cats], [noms], [txs], [chat], [payouts]] = await Promise.all([
      db.select({ n: count() }).from(categories).where(and(inEvent, eq(categories.isDefault, false))),
      db.select({ n: count() }).from(contestants).innerJoin(categories, eq(contestants.categoryId, categories.id)).where(inEvent),
      db
        .select({
          n: count(),
          paid: sql<number>`count(*) filter (where ${eventTransactions.payStatus})::int`,
          votes: sql<number>`coalesce(sum(${eventTransactions.votes}) filter (where ${eventTransactions.payStatus}), 0)::int`,
          amount: sql<number>`coalesce(sum(${eventTransactions.payAmount}) filter (where ${eventTransactions.payStatus}), 0)::float8`,
        })
        .from(eventTransactions)
        .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .where(inEvent),
      db.select({ n: count() }).from(nomineeChatMessages).where(eq(nomineeChatMessages.eventId, eventId)),
      db.select({ n: count() }).from(eventWithdrawals).where(and(eq(eventWithdrawals.eventId, eventId), isNull(eventWithdrawals.voidedAt))),
    ]);
    return {
      title: event.title,
      withCategories: usesCategories(event.eventType),
      categories: Number(cats?.n ?? 0),
      nominees: Number(noms?.n ?? 0),
      transactions: Number(txs?.n ?? 0),
      paidTransactions: Number(txs?.paid ?? 0),
      paidVotes: Number(txs?.votes ?? 0),
      paidAmount: Number(txs?.amount ?? 0),
      chatMessages: Number(chat?.n ?? 0),
      activeWithdrawals: Number(payouts?.n ?? 0),
    };
  });

/** data: { eventId, parts: { transactions, nominees, categories, chat }, confirm: <event title> } */
export const resetEventFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin = assertSuperAdmin(context?.user);
    const eventId = String(data?.eventId ?? '');
    const parts = withImpliedParts(data?.parts ?? {});
    if (nothingSelected(parts)) throw new Error('Choose what to reset.');

    return await db.transaction(async (tx) => {
      // Lock the event row so two resets (or a reset and an edit) can't interleave.
      const [event] = await tx
        .select({ id: events.id, title: events.title, eventType: events.eventType })
        .from(events)
        .where(eq(events.id, eventId))
        .for('update');
      if (!event) throw new Error("We couldn't find that event.");
      if (!confirmsTitle(data?.confirm, event.title)) throw new Error(`Type the event title "${event.title}" to confirm.`);
      if (parts.categories && !usesCategories(event.eventType)) parts.categories = false;

      if (parts.transactions) {
        const [{ n }] = await tx
          .select({ n: count() })
          .from(eventWithdrawals)
          .where(and(eq(eventWithdrawals.eventId, eventId), isNull(eventWithdrawals.voidedAt)));
        if (Number(n) > 0) {
          throw new Error(
            `This event has ${n} recorded payout${Number(n) === 1 ? '' : 's'}. Payment records can't be wiped while payouts stand: void them on the Revenue page first.`,
          );
        }
      }

      const categoryIds = (await tx.select({ id: categories.id }).from(categories).where(eq(categories.eventId, eventId))).map((c) => c.id);
      const nomineeIds = categoryIds.length
        ? (await tx.select({ id: contestants.id }).from(contestants).where(inArray(contestants.categoryId, categoryIds))).map((c) => c.id)
        : [];

      const removed = { transactions: 0, nominees: 0, categories: 0, chat: 0 };
      // Explicit deletes, smallest first, so the counts are exact (cascades would hide them).
      if (parts.transactions && nomineeIds.length) {
        removed.transactions = (await tx.delete(eventTransactions).where(inArray(eventTransactions.contestantId, nomineeIds)).returning({ id: eventTransactions.id })).length;
      }
      if (parts.chat) {
        removed.chat = (await tx.delete(nomineeChatMessages).where(eq(nomineeChatMessages.eventId, eventId)).returning({ id: nomineeChatMessages.id })).length;
      }
      if (parts.nominees && nomineeIds.length) {
        // Portal access and any remaining chat posts go with them (ON DELETE CASCADE).
        removed.nominees = (await tx.delete(contestants).where(inArray(contestants.id, nomineeIds)).returning({ id: contestants.id })).length;
      }
      if (parts.categories) {
        // The hidden category of a pageant / reality show is never removed.
        removed.categories = (await tx.delete(categories).where(and(eq(categories.eventId, eventId), eq(categories.isDefault, false))).returning({ id: categories.id })).length;
      }

      console.info(`[event-reset] admin ${admin.id} reset event ${eventId} (${RESET_PARTS.filter((p) => parts[p]).join(', ')}):`, removed);
      return { removed };
    });
  });
