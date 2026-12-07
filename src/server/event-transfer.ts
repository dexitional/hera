import { createServerFn } from '@tanstack/react-start';
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { events, user } from '../db/schema';
import { authMiddleware } from '#/middleware/authMiddleware';
import { arcjetMiddleware } from '#/middleware/arcjetMiddleware';
import { assertSuperAdmin } from './access-control';

// Super admins only: hand an event (with everything under it) to another
// account. The new owner sees and manages it from then on; the old owner
// loses access unless they are a super admin.

const label = (u: { name: string; email: string }) => `${u.name} (${u.email})`;

/** Who owns an event now. */
export const getEventOwnerFn = createServerFn({ method: 'GET' })
  .middleware([authMiddleware])
  .handler(async ({ context, data: eventId }: any) => {
    assertSuperAdmin(context?.user);
    const [row] = await db
      .select({ id: user.id, name: user.name, email: user.email, role: user.role })
      .from(events)
      .innerJoin(user, eq(events.adminId, user.id))
      .where(eq(events.id, String(eventId ?? '')));
    if (!row) throw new Error("We couldn't find that event. It may have been removed.");
    return row;
  });

/**
 * Moves the event to `toUserId`. With `clearPayout` (the default), the payout
 * account is cleared too: it is the previous owner's bank or MoMo account,
 * and the new owner should add their own before any payout.
 */
export const transferEventFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    assertSuperAdmin(context?.user);
    const eventId = String(data?.eventId ?? '');
    const toUserId = String(data?.toUserId ?? '');
    const clearPayout = data?.clearPayout !== false;
    if (!eventId || !toUserId) throw new Error('Choose the account to transfer this event to.');

    return await db.transaction(async (tx) => {
      const [ev] = await tx.select({ id: events.id, title: events.title, adminId: events.adminId }).from(events).where(eq(events.id, eventId)).for('update');
      if (!ev) throw new Error("We couldn't find that event. It may have been removed.");
      const [[from], [to]] = await Promise.all([
        tx.select({ id: user.id, name: user.name, email: user.email }).from(user).where(eq(user.id, ev.adminId)),
        tx.select({ id: user.id, name: user.name, email: user.email, banned: user.banned }).from(user).where(eq(user.id, toUserId)),
      ]);
      if (!to) throw new Error("We couldn't find that account. It may have been deleted.");
      if (to.id === ev.adminId) throw new Error(`${to.name} already owns this event.`);
      if (to.banned) throw new Error(`${to.name}'s account is disabled. Re-enable it before transferring an event to it.`);

      await tx
        .update(events)
        .set({
          adminId: to.id,
          ...(clearPayout && {
            settlementType: null, settlementProvider: null, settlementBranch: null,
            settlementAccountNumber: null, settlementAccountName: null,
          }),
        })
        .where(eq(events.id, ev.id));

      return {
        id: ev.id,
        title: ev.title,
        from: from ? { id: from.id, label: label(from) } : null,
        to: { id: to.id, label: label(to) },
        payoutCleared: clearPayout,
      };
    });
  });
