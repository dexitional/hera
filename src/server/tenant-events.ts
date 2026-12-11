import { authMiddleware } from '#/middleware/authMiddleware';
import { formatUtc, parseUtc } from '#/lib/time';
import { createServerFn } from '@tanstack/react-start';
import { and, asc, count, desc, eq, ilike, isNotNull, isNull, or, sql } from 'drizzle-orm';
import XLSX from 'xlsx-js-style';
import { db } from '../db';
import { categories, contestants, events, eventTransactions, eventWithdrawals, nomineeAccess, user } from '../db/schema';
import { normalizePhone } from '#/lib/phone';
import { parseSettlement } from '#/lib/settlement';
import { nomineeMediaFrom } from './nominee-media';
import { arcjetMiddleware } from '#/middleware/arcjetMiddleware';
import { allocateCodes } from '#/lib/contestant-codes';
import { creditCardVote } from './paystack-credit';
import { txEditProblem } from '#/lib/transaction-state';
import { processImageUpload } from './image-upload';
import { assertCategoryAccess, assertContestantAccess, assertEventAccess, eventOwnerScope, isSuperAdmin } from './access-control';
import { computeRevenue } from './event-revenue';
import { loadWithdrawnByEvent } from './event-revenue-queries';
import { buildTransactionsWorkbook, exportFilename } from './transactions-export';
import { webVoterContact } from './paystack-payer';
import { inCycle, loadSequentialCodes, paidVotesIn, resultsCycle, syncEventStructure } from './event-structure';
import { asEventType, asVotingCycle, currentCycleFor, cycleLabel, usesCategories } from '#/lib/event-types';

const isUuid = (v: unknown) =>
  typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

// ==========================================
// EVENTS FUNCTIONS
// ==========================================

// Public pages never get an event's closing date (organisers keep voters in
// suspense), only whether it has already passed.
const hasEnded = (endAt: Date | null | undefined) => !!endAt && endAt.getTime() < Date.now();

// Public, unauthenticated listing for the voter-facing events directory.
export const getActiveEventsFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware])
  .handler(async () => {
    return await db
      .select({
        id: events.id,
        title: events.title,
        description: events.description,
        imageUrl: events.imageUrl,
        startAt: events.startAt,
        endAt: events.endAt,
        unitPrice: events.unitPrice,
        isActive: events.isActive,
        eventType: events.eventType,
        createdAt: events.createdAt,
        categoriesCount: sql<number>`count(distinct ${categories.id}) filter (where not ${categories.isDefault})::int`,
        nomineesCount: sql<number>`count(${contestants.id})::int`,
      })
      .from(events)
      // Categories turned off (and their nominees) aren't counted.
      .leftJoin(categories, and(eq(categories.eventId, events.id), eq(categories.isEnabled, true)))
      .leftJoin(contestants, eq(contestants.categoryId, categories.id))
      // Public events, with voting open or closed (isActive); hidden ones are left out.
      .where(eq<any>(events.isPublic, true))
      .groupBy(events.id)
      .orderBy(desc(events.createdAt))
      .then((rows) => rows.map(({ endAt, ...row }) => ({ ...row, ended: hasEnded(endAt) })));
  });

// Public, unauthenticated single-event overview for the voter-facing event landing page.
export const getPublicEventFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware])
  .handler(async ({ data: eventId }: any) => {
    // A malformed id (old/mangled link) would otherwise fail the uuid cast in
    // Postgres and surface as a generic 500 instead of "not available".
    if (!isUuid(eventId)) {
      throw new Error("This event isn't available right now. It may have ended or not be open for voting yet.");
    }
    const [eventRecord] = await db
      .select()
      .from(events)
      .where(and(eq<any>(events.id, eventId), eq<any>(events.isPublic, true)));

    if (!eventRecord) {
      throw new Error("This event isn't available right now. It may have ended or not be open for voting yet.");
    }

    const withCategories = usesCategories(eventRecord.eventType);
    const categoryRows = withCategories
      ? await db
          .select({
            id: categories.id,
            name: categories.name,
            description: categories.description,
            code: categories.code,
            contestantsCount: sql<number>`count(${contestants.id})::int`,
          })
          .from(categories)
          .leftJoin(contestants, eq(contestants.categoryId, categories.id))
          .where(and(eq<any>(categories.eventId, eventId), eq(categories.isDefault, false), eq(categories.isEnabled, true)))
          .groupBy(categories.id)
          .orderBy(asc(categories.createdAt))
      : [];
    // Pageants and reality shows list their nominees on the event page itself.
    const nomineeRows = withCategories
      ? []
      : await db
          .select({
            id: contestants.id,
            name: contestants.name,
            tagline: contestants.tagline,
            imageUrl: contestants.imageUrl,
            flyerUrl: contestants.flyerUrl,
            code: contestants.code,
            order: contestants.order,
            categoryId: contestants.categoryId,
            categoryName: categories.name,
          })
          .from(contestants)
          .innerJoin(categories, eq(contestants.categoryId, categories.id))
          .where(and(eq<any>(categories.eventId, eventId), eq(categories.isEnabled, true)))
          .orderBy(asc(contestants.order), asc(contestants.name));

    return {
      eventType: eventRecord.eventType,
      votingCycle: eventRecord.votingCycle,
      currentCycle: (() => {
        const w = currentCycleFor(eventRecord);
        return w ? { label: cycleLabel(eventRecord.votingCycle as any, w), endsAt: w.end.toISOString() } : null;
      })(),
      nominees: nomineeRows,
      id: eventRecord.id,
      title: eventRecord.title,
      description: eventRecord.description,
      imageUrl: eventRecord.imageUrl,
      startAt: eventRecord.startAt,
      ended: hasEnded(eventRecord.endAt),
      unitPrice: eventRecord.unitPrice,
      isActive: eventRecord.isActive,
      categories: categoryRows,
    };
  });

// Public, unauthenticated single-category overview (with contestants) for the voter-facing category page.
export const getPublicCategoryFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware])
  .handler(async ({ data: categoryId }: any) => {
    if (!isUuid(categoryId)) {
      throw new Error("This category isn't available right now. Its event may have ended or not be open for voting yet.");
    }
    const [row] = await db
      .select({ category: categories, event: events })
      .from(categories)
      .innerJoin(events, eq(categories.eventId, events.id))
      .where(and(eq<any>(categories.id, categoryId), eq<any>(events.isPublic, true), eq(categories.isEnabled, true)));

    if (!row) {
      throw new Error("This category isn't available right now. Its event may have ended or not be open for voting yet.");
    }

    const contestantRows = await db
      .select()
      .from(contestants)
      .where(eq<any>(contestants.categoryId, categoryId))
      .orderBy(asc(contestants.order));

    return {
      id: row.category.id,
      name: row.category.name,
      description: row.category.description,
      code: row.category.code,
      isDefault: row.category.isDefault,
      event: {
        id: row.event.id,
        title: row.event.title,
        imageUrl: row.event.imageUrl,
        startAt: row.event.startAt,
        ended: hasEnded(row.event.endAt),
        unitPrice: row.event.unitPrice,
        eventType: row.event.eventType,
        isActive: row.event.isActive,
      },
      contestants: contestantRows.map((c) => ({
        id: c.id,
        name: c.name,
        tagline: c.tagline,
        imageUrl: c.imageUrl,
        flyerUrl: c.flyerUrl,
        code: c.code,
        order: c.order,
      })),
    };
  });

// Public, unauthenticated single-nominee profile for the voter-facing nominee page.
export const getPublicContestantFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware])
  .handler(async ({ data: contestantCode }: any) => {
    const code = String(contestantCode ?? '').toUpperCase();
    const [row] = await db
      .select({ contestant: contestants, category: categories, event: events })
      .from(contestants)
      .innerJoin(categories, eq(contestants.categoryId, categories.id))
      .innerJoin(events, eq(categories.eventId, events.id))
      .where(and(eq<any>(contestants.code, code), eq<any>(events.isPublic, true), eq(categories.isEnabled, true)));

    if (!row) {
      throw new Error(`We couldn't find an active nominee with the code ${code}. Please check the code and try again.`);
    }

    return {
      id: row.contestant.id,
      name: row.contestant.name,
      tagline: row.contestant.tagline,
      imageUrl: row.contestant.imageUrl,
      code: row.contestant.code,
      flyerUrl: row.contestant.flyerUrl,
      introVideoUrl: row.contestant.introVideoUrl,
      // isDefault: the event has no categories, so only the event is named.
      category: { id: row.category.id, name: row.category.name, isDefault: row.category.isDefault },
      event: {
        id: row.event.id,
        title: row.event.title,
        imageUrl: row.event.imageUrl,
        startAt: row.event.startAt,
        ended: hasEnded(row.event.endAt),
        unitPrice: row.event.unitPrice,
        eventType: row.event.eventType,
        isActive: row.event.isActive,
      },
    };
  });

// Public: is voting open for this nominee's event right now? Checked just
// before a voter pays, so an event closed while the vote modal was open
// can't take a payment it would then refuse to count (creditCardVote only
// counts votes for events with voting open).
export const getVotingOpenFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware])
  .handler(async ({ data: contestantId }: any) => {
    if (!isUuid(contestantId)) return { open: false };
    const [row] = await db
      .select({ isActive: events.isActive, isPublic: events.isPublic, categoryOn: categories.isEnabled })
      .from(contestants)
      .innerJoin(categories, eq(contestants.categoryId, categories.id))
      .innerJoin(events, eq(categories.eventId, events.id))
      .where(eq<any>(contestants.id, contestantId));
    return { open: !!row?.isActive && !!row?.isPublic && !!row?.categoryOn };
  });

export const getEventsFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    // scope 'all' (super admins only): every organisation's events.
    const showAll = data?.scope === 'all' && isSuperAdmin(admin);
    return await db
      .select({
        id: events.id,
        title: events.title,
        description: events.description,
        imageUrl: events.imageUrl,
        startAt: events.startAt,
        endAt: events.endAt,
        unitPrice: events.unitPrice,
        paymentAmount: events.paymentAmount,
        paymentDeduction: events.paymentDeduction,
        isActive: events.isActive,
        isPublic: events.isPublic,
        adminId: events.adminId,
        createdAt: events.createdAt,
        eventType: events.eventType,
        votingCycle: events.votingCycle,
        categoriesCount: sql<number>`count(${categories.id}) filter (where not ${categories.isDefault})::int`,
        ownerName: user.name,
        ownerOrganization: user.organization,
        ownerEmail: user.email,
      })
      .from(events)
      .innerJoin(user, eq(events.adminId, user.id))
      .leftJoin(categories, eq(categories.eventId, events.id))
      .where(showAll ? undefined : eq<any>(events.adminId, admin.id))
      .groupBy(events.id, user.id)
      .orderBy(desc(events.createdAt));
  });

export const getEventFn = createServerFn({ method: 'GET' }).middleware([arcjetMiddleware, authMiddleware]).handler(
  async ({ context, data: eventId }: any) => {
    await assertEventAccess(context?.user, eventId);
    return await db.select().from(events).where(eq<any>(events.id, eventId));
  }
);

export const createEventFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    // Super admins can act regardless of verification status; everyone else
    // must verify their email before creating an event. Re-read the flag
    // straight from the database rather than trusting the session's copy --
    // the session is populated at sign-in time (and social providers like
    // Google can claim an email is verified even when our own record isn't),
    // so only the live row is authoritative here.
    if (admin.role !== 'super') {
      const [freshAdmin] = await db.select({ emailVerified: user.emailVerified }).from(user).where(eq(user.id, admin.id));
      if (!freshAdmin?.emailVerified) {
        throw new Error('Please verify your email address before creating an event.');
      }
    }
    // Super admins can stage an event inside another tenant admin's workspace
    // by passing adminId; everyone else always creates in their own.
    const targetAdminId = admin.role === 'super' && data.get("adminId")
      ? String(data.get("adminId"))
      : admin.id;
    // Validated before the image upload, so a rejected form leaves nothing behind.
    const settlement = parseSettlement(Object.fromEntries(data as FormData));

    const imageUrl = await processImageUpload(data.get("image") as File | null, {
      folder: 'events',
      maxWidth: 1200,
      maxHeight: 675,
      fit: 'cover',
      quality: 80,
    });
    const eventType = asEventType(data.get("eventType"));
    const votingCycle = asVotingCycle(eventType, data.get("votingCycle"));
    return await db.transaction(async (tx) => {
      const [created] = await tx.insert(events).values({
        ...settlement,
        title: data.get("title") as string,
        description: data.get("description") as string,
        startAt: parseUtc(data.get("startAt")),
        endAt: parseUtc(data.get("endAt")),
        unitPrice: data.get("unitPrice") ? Number(data.get("unitPrice")) : null,
        isActive: data.get("isActive") === "true",
        isPublic: data.get("isPublic") !== "false",
        eventType,
        votingCycle,
        adminId: targetAdminId,
        ...(imageUrl && { imageUrl }),
      }).returning();
      // Pageants and reality shows get their hidden nominees category now.
      await syncEventStructure(tx, { id: created.id, title: created.title, eventType });
      return created;
    });
  });

export const updateEventFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    // Super admins can edit any tenant's event; regular admins only their own.
    const ownershipFilter = admin.role === 'super'
      ? eq<any>(events.id, data.get("id") as any)
      : and(eq<any>(events.id, data.get("id") as any), eventOwnerScope(admin));
    // Validated before the image upload, so a rejected form leaves nothing behind.
    const settlement = parseSettlement(Object.fromEntries(data as FormData));

    const imageUrl = await processImageUpload(data.get("image") as File | null, {
      folder: 'events',
      maxWidth: 1200,
      maxHeight: 675,
      fit: 'cover',
      quality: 80,
    });

    const eventType = asEventType(data.get("eventType"));
    const votingCycle = asVotingCycle(eventType, data.get("votingCycle"));
    return await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(events)
        .set({
          ...settlement,
          title: data.get("title") as string,
          description: data.get("description") as string,
          startAt: parseUtc(data.get("startAt")),
          endAt: parseUtc(data.get("endAt")),
          unitPrice: data.get("unitPrice") ? Number(data.get("unitPrice")) : null,
          isActive: data.get("isActive") === "true",
          // Only change visibility when the form sends it.
          ...(data.get("isPublic") != null && { isPublic: data.get("isPublic") !== "false" }),
          eventType,
          votingCycle,
          ...(imageUrl && { imageUrl }),
        })
        .where(ownershipFilter)
        .returning();
      if (!updated) throw new Error("We couldn't find that event. It may have been removed, or you may not have access to it.");
      // A type change adds, takes over or releases the hidden category (and
      // refuses a switch the event's nominees can't follow).
      await syncEventStructure(tx, { id: updated.id, title: updated.title, eventType });
      return updated;
    });
  });

export const updateEventActiveStateFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    const { eventId, isActive } = data;

    const [updated] = await db
      .update(events)
      .set({ isActive: !!isActive })
      .where(
        admin.role === 'super'
          ? eq<any>(events.id, eventId)
          : and(eq<any>(events.id, eventId), eventOwnerScope(admin))
      )
      .returning();

    return updated;
  });

// Show or hide the event on the public site. Independent of voting
// (isActive): a hidden event can't be reached by voters at all.
export const updateEventVisibilityFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    const { eventId, isPublic } = data;

    const [updated] = await db
      .update(events)
      .set({ isPublic: !!isPublic })
      .where(
        admin.role === 'super'
          ? eq<any>(events.id, eventId)
          : and(eq<any>(events.id, eventId), eventOwnerScope(admin))
      )
      .returning();

    return updated;
  });

export const deleteEventFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data: eventId }: any) => {
    const admin: any = context?.user;
    // event_withdrawals.event_id is ON DELETE RESTRICT: an event with recorded
    // payouts can't be deleted. Say so plainly instead of a raw FK error.
    // Counts voided rows too -- they are part of the audit trail and also block the delete.
    const [{ total }] = await db.select({ total: count() }).from(eventWithdrawals).where(eq(eventWithdrawals.eventId, eventId));
    if (Number(total) > 0) {
      throw new Error('This event has recorded withdrawals, so it cannot be deleted. Deactivate it instead.');
    }
    return await db
      .delete(events)
      .where(and(eq<any>(events.id, eventId), eventOwnerScope(admin)))
      .returning();
  });

export const getEventOverviewFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data: eventId }: any) => {
    const admin: any = context?.user;

    const [eventRecord]: any = await db
      .select()
      .from(events)
      .where(and(eq<any>(events.id, eventId), eventOwnerScope(admin)));

    if (!eventRecord) {
      throw new Error(`Event instance [${eventId}] not found.`);
    }

    const [
      [categoriesCountResult],
      [contestantsCountResult],
      [transactionsCountResult],
      [transactionTotals],
    ] = await Promise.all([
      db
        .select({ count: sql<number>`count(${categories.id})::int` })
        .from(categories)
        .where(and(eq<any>(categories.eventId, eventId), eq(categories.isDefault, false))),
      db
        .select({ count: sql<number>`count(${contestants.id})::int` })
        .from(contestants)
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .where(eq<any>(categories.eventId, eventId)),
      db
        .select({ count: sql<number>`count(${eventTransactions.id})::int` })
        .from(eventTransactions)
        .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .where(eq<any>(categories.eventId, eventId)),
      db
        .select({
          totalPayAmount: sql<number>`coalesce(sum(${eventTransactions.payAmount}), 0)::float8`,
          totalVotes: sql<number>`coalesce(sum(${eventTransactions.votes}), 0)::int`,
        })
        .from(eventTransactions)
        .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .where(and(eq<any>(categories.eventId, eventId), eq(eventTransactions.payStatus, true))),
    ]);

    // Revenue split from the event's platform fee % (set by a super admin).
    const withdrawnTotal = (await loadWithdrawnByEvent(db, [eventId])).get(eventId) ?? 0;
    const revenue = computeRevenue({ gross: transactionTotals?.totalPayAmount ?? 0, feePercent: eventRecord.platformFeePercent, withdrawn: withdrawnTotal });

    // Reality shows with cycles: the votes counted so far in the current cycle.
    const cycle = currentCycleFor(eventRecord);
    const [cycleTotals] = cycle
      ? await db
          .select({ votes: sql<number>`coalesce(sum(${eventTransactions.votes}), 0)::int` })
          .from(eventTransactions)
          .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
          .innerJoin(categories, eq(contestants.categoryId, categories.id))
          .where(and(eq<any>(categories.eventId, eventId), eq(eventTransactions.payStatus, true), inCycle(cycle)))
      : [null];

    return {
      eventType: eventRecord.eventType,
      votingCycle: eventRecord.votingCycle,
      currentCycle: cycle
        ? { label: cycleLabel(eventRecord.votingCycle as any, cycle), endsAt: cycle.end.toISOString(), votes: cycleTotals?.votes ?? 0 }
        : null,
      id: eventRecord.id,
      title: eventRecord.title,
      description: eventRecord.description,
      imageUrl: eventRecord.imageUrl,
      startAt: eventRecord.startAt ? eventRecord.startAt.toISOString() : null,
      endAt: eventRecord.endAt ? eventRecord.endAt.toISOString() : null,
      unitPrice: eventRecord.unitPrice,
      // paymentAmount / paymentDeduction keep their old names for the console
      // UI: gross collected, and the platform fee amount (from the fee %).
      paymentAmount: revenue.gross,
      paymentDeduction: revenue.fee,
      platformFeePercent: revenue.feePercent,
      organiserShare: revenue.organiserShare,
      withdrawn: revenue.withdrawn,
      balance: revenue.balance,
      isActive: eventRecord.isActive,
      isPublic: eventRecord.isPublic,
      createdAt: eventRecord.createdAt ? eventRecord.createdAt.toISOString() : null,
      counts: {
        categories: categoriesCountResult?.count ?? 0,
        contestants: contestantsCountResult?.count ?? 0,
        transactions: transactionsCountResult?.count ?? 0,
        votesCast: transactionTotals?.totalVotes ?? 0,
      },
    };
  });


// ==========================================
// CATEGORY FUNCTIONS (events' equivalent of positions)
// ==========================================

export const getCategoriesFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    const eventId = data?.eventId ?? data;
    const page = Math.max(Number(data?.page) || 1, 1);
    const pageSize = Math.max(Number(data?.pageSize) || 15, 1);
    const searchQuery = (data?.searchQuery || '').trim();

    const limitValue = pageSize;
    const offsetValue = (page - 1) * limitValue;

    const conditions: any = [eventOwnerScope(admin), eq(events.id, eventId)];
    if (searchQuery) {
      conditions.push(ilike(categories.name, `%${searchQuery}%`));
    }
    const queryCondition = and(...conditions);

    const [rows, [countResult]] = await Promise.all([
      db
        .select({
          category: categories,
          event: events,
          contestantsCount: sql<number>`count(${contestants.id})::int`,
        })
        .from(categories)
        .innerJoin(events, eq(categories.eventId, events.id))
        .leftJoin(contestants, eq(contestants.categoryId, categories.id))
        .where(queryCondition)
        .groupBy(categories.id, events.id)
        .orderBy(asc(categories.createdAt))
        .limit(limitValue)
        .offset(offsetValue),
      db
        .select({ total: count() })
        .from(categories)
        .innerJoin(events, eq(categories.eventId, events.id))
        .where(queryCondition),
    ]);

    const totalCount = countResult?.total ?? 0;
    const totalPages = Math.max(Math.ceil(totalCount / limitValue), 1);

    return {
      categories: rows,
      pagination: { totalCount, totalPages, currentPage: page, pageSize: limitValue },
    };
  });

export const getCategoryFn = createServerFn({ method: 'GET' }).middleware([arcjetMiddleware, authMiddleware]).handler(
  async ({ context, data: categoryId }: any) => {
    await assertCategoryAccess(context?.user, categoryId);
    return await db.select().from(categories).where(eq<any>(categories.id, categoryId));
  }
);

export const createCategoryFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    try {
      const [ownedEvent] = await db
        .select({ id: events.id, eventType: events.eventType })
        .from(events)
        .where(
          admin.role === 'super'
            ? eq<any>(events.id, data.eventId)
            : and(eq<any>(events.id, data.eventId), eventOwnerScope(admin))
        );
      if (!ownedEvent) {
        throw new Error("We couldn't find that event. It may have been removed, or you may not have access to it.");
      }
      if (!usesCategories(ownedEvent.eventType)) {
        throw new Error('Beauty Pageants and Reality Shows have no categories. Change the event type to Dinner / Awards to use categories.');
      }

      return await db.insert(categories).values({
        eventId: data.eventId,
        name: data.name,
        description: data.description,
        code: data.code,
      }).returning();
    } catch (error: any) {
      if (error?.code === '23505') {
        throw new Error('That category code is already in use for this event.');
      }
      throw error;
    }
  });

export const updateCategoryFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    try {
      const updated = await db
        .update(categories)
        .set({
          name: data.name,
          description: data.description,
          code: data.code,
        })
        .from(events)
        .where(
          and(
            eq<any>(categories.id, data.id),
            eq(categories.eventId, events.id),
            // The hidden category of a pageant / reality show is managed with the event.
            eq(categories.isDefault, false),
            ...(admin.role === 'super' ? [] : [eq<any>(events.adminId, admin.id)]),
          ),
        )
        .returning({ id: categories.id, name: categories.name, description: categories.description, code: categories.code, eventId: categories.eventId, createdAt: categories.createdAt });
      if (updated.length === 0) {
        throw new Error("We couldn't find that category. It may have been removed, or you may not have access to it.");
      }
      return updated;
    } catch (error: any) {
      if (error?.code === '23505') {
        throw new Error('That category code is already in use for this event.');
      }
      throw error;
    }
  });

// Turn a category on or off. Off: it and its nominees are left off the public
// pages and USSD, and can't be voted for; nothing is deleted, and turning it
// back on shows them again with their votes.
export const updateCategoryEnabledFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    const categoryId = data?.categoryId;
    if (!isUuid(categoryId)) throw new Error("We couldn't find that category. Refresh the page and try again.");
    const [updated] = await db
      .update(categories)
      .set({ isEnabled: !!data?.isEnabled })
      .from(events)
      .where(
        and(
          eq<any>(categories.id, categoryId),
          eq(categories.eventId, events.id),
          // The hidden category of a pageant / reality show is managed with the event.
          eq(categories.isDefault, false),
          eventOwnerScope(admin),
        ),
      )
      .returning({ id: categories.id, name: categories.name, isEnabled: categories.isEnabled });
    if (!updated) {
      throw new Error("We couldn't find that category. It may have been removed, or you may not have access to it.");
    }
    return updated;
  });

export const deleteCategoryFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data: categoryId }: any) => {
    const admin: any = context?.user;
    const [ownedCategory] = await db
      .select({ id: categories.id })
      .from(categories)
      .innerJoin(events, eq(categories.eventId, events.id))
      .where(and(eq<any>(categories.id, categoryId), eventOwnerScope(admin), eq(categories.isDefault, false)));
    if (!ownedCategory) {
      throw new Error("We couldn't find that category. It may have been removed, or you may not have access to it.");
    }
    return await db.delete(categories).where(eq<any>(categories.id, categoryId)).returning();
  });


// ==========================================
// CONTESTANT FUNCTIONS (events' equivalent of candidates)
// ==========================================

export const getContestantsFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    const eventId = data?.eventId ?? data;
    const page = Math.max(Number(data?.page) || 1, 1);
    const pageSize = Math.max(Number(data?.pageSize) || 15, 1);
    const searchQuery = (data?.searchQuery || '').trim();
    const categoryFilter = data?.categoryFilter || 'ALL';
    // Sorted by category (then the nominee's order and name), name or code.
    const sortBy = data?.sortBy === 'code' || data?.sortBy === 'name' ? data.sortBy : 'category';
    const dir = data?.sortDir === 'desc' ? desc : asc;
    const orderBy = sortBy === 'code'
      ? [dir(contestants.code), asc(contestants.id)]
      : sortBy === 'name'
        ? [dir(sql`lower(${contestants.name})`), asc(contestants.id)]
        : [dir(categories.name), asc(contestants.order), asc(contestants.name), asc(contestants.id)];

    const limitValue = pageSize;
    const offsetValue = (page - 1) * limitValue;

    const conditions: any = [eventOwnerScope(admin), eq(events.id, eventId)];
    if (searchQuery) {
      // By name, or by code (a leading "#" as the code is shown is ignored).
      const code = searchQuery.replace(/^#/, '').trim();
      conditions.push(or(
        ilike(contestants.name, `%${searchQuery}%`),
        ...(code ? [ilike(contestants.code, `%${code}%`)] : []),
      ));
    }
    if (categoryFilter !== 'ALL') {
      conditions.push(eq(categories.name, categoryFilter));
    }
    const queryCondition = and(...conditions);

    const [rows, [countResult], categoryOptions] = await Promise.all([
      db
        .select({
          contestants,
          categories,
          events,
          // Invite status only; the code itself is never sent with the list.
          access: {
            invitedAt: nomineeAccess.invitedAt,
            inviteCount: nomineeAccess.inviteCount,
            activatedAt: nomineeAccess.activatedAt,
            lastLoginAt: nomineeAccess.lastLoginAt,
          },
        })
        .from(contestants)
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .innerJoin(events, eq(categories.eventId, events.id))
        .leftJoin(nomineeAccess, eq(nomineeAccess.contestantId, contestants.id))
        .where(queryCondition)
        .orderBy(...orderBy)
        .limit(limitValue)
        .offset(offsetValue),
      db
        .select({ total: count() })
        .from(contestants)
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .innerJoin(events, eq(categories.eventId, events.id))
        .where(queryCondition),
      db
        .select({ name: categories.name, isDefault: categories.isDefault })
        .from(categories)
        .where(eq<any>(categories.eventId, eventId))
        .orderBy(asc(categories.name)),
    ]);

    const totalCount = countResult?.total ?? 0;
    const totalPages = Math.max(Math.ceil(totalCount / limitValue), 1);

    return {
      contestants: rows,
      // False for pageants and reality shows (one hidden category): no filter or column.
      withCategories: !categoryOptions.some((c: any) => c.isDefault),
      categoryNames: categoryOptions.map((c: any) => c.name),
      pagination: { totalCount, totalPages, currentPage: page, pageSize: limitValue },
    };
  });

export const getContestantFn = createServerFn({ method: 'GET' }).middleware([arcjetMiddleware, authMiddleware]).handler(
  async ({ context, data: contestantId }: any) => {
    await assertContestantAccess(context?.user, contestantId);
    return await db.select().from(contestants).where(eq<any>(contestants.id, contestantId));
  }
);

/**
 * A nominee's vote figures for the admin's nominee preview: paid votes and
 * money (refunds excluded), payments, distinct voters, the last vote, and
 * where they stand in their category (all-time paid votes).
 */
export const getContestantVoteSummaryFn = createServerFn({ method: 'GET' }).middleware([authMiddleware]).handler(
  async ({ context, data: contestantId }: any) => {
    await assertContestantAccess(context?.user, contestantId);
    const [[mine], [me]] = await Promise.all([
      db
        .select({
          votes: sql<number>`coalesce(sum(${eventTransactions.votes}), 0)::int`,
          amount: sql<number>`coalesce(sum(${eventTransactions.payAmount}), 0)::float`,
          payments: sql<number>`count(*)::int`,
          voters: sql<number>`count(distinct ${eventTransactions.payPhone})::int`,
          lastVoteAt: sql<string | null>`max(${eventTransactions.createdAt})`,
        })
        .from(eventTransactions)
        .where(and(eq(eventTransactions.contestantId, contestantId), eq(eventTransactions.payStatus, true))),
      db.select({ categoryId: contestants.categoryId }).from(contestants).where(eq(contestants.id, contestantId)),
    ]);
    // Everyone in the category, with their paid votes, for the rank.
    const standings = me
      ? await db
          .select({ id: contestants.id, votes: sql<number>`coalesce(sum(${eventTransactions.votes}) filter (where ${eventTransactions.payStatus}), 0)::int` })
          .from(contestants)
          .leftJoin(eventTransactions, eq(eventTransactions.contestantId, contestants.id))
          .where(eq(contestants.categoryId, me.categoryId))
          .groupBy(contestants.id)
      : [];
    const votes = Number(mine?.votes ?? 0);
    return {
      votes,
      amount: Number(mine?.amount ?? 0),
      payments: Number(mine?.payments ?? 0),
      voters: Number(mine?.voters ?? 0),
      lastVoteAt: mine?.lastVoteAt ? new Date(mine.lastVoteAt).toISOString() : null,
      // Ties share a place: 1 + how many have more votes.
      rank: { position: 1 + standings.filter((s) => Number(s.votes) > votes).length, of: standings.length },
    };
  }
);

/** The nominee form's optional phone: null when blank, an error when it isn't a phone number. */
function nomineePhoneFrom(data: FormData): string | null {
  const raw = String(data.get('phone') ?? '').trim();
  if (!raw) return null;
  const phone = normalizePhone(raw);
  if (!phone) throw new Error('Enter a valid phone number, e.g. 0241234567 or +233241234567.');
  return phone;
}

export const createContestantFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    try {
      const [ownedCategory] = await db
        .select({ id: categories.id })
        .from(categories)
        .innerJoin(events, eq(categories.eventId, events.id))
        .where(
          admin.role === 'super'
            ? eq<any>(categories.id, data.get("categoryId"))
            : and(eq<any>(categories.id, data.get("categoryId")), eventOwnerScope(admin))
        );
      if (!ownedCategory) {
        throw new Error("We couldn't find that category. It may have been removed, or you may not have access to it.");
      }

      const phone = nomineePhoneFrom(data);
      const media = await nomineeMediaFrom(data);
      const finalAvatarUrl = await processImageUpload(data.get("image") as File | null, {
        folder: 'contestants',
        maxWidth: 800,
        maxHeight: 800,
        quality: 75,
      });

      // The interaction code is the next 4-digit number in sequence (globally
      // unique). Two saves at once can pick the same number: the loser of the
      // unique-index race simply takes the next one.
      let lastError: any;
      for (let attempt = 0; attempt < 10; attempt++) {
        try {
          const [code] = allocateCodes(await loadSequentialCodes(db), 1);
          return await db.insert(contestants).values({
            categoryId: data.get("categoryId") as any,
            name: data.get("name") as string,
            tagline: String(data.get("tagline") ?? ""),
            order: data.get("order") as any,
            phone,
            ...media,
            code,
            ...(finalAvatarUrl && { imageUrl: finalAvatarUrl }),
          }).returning();
        } catch (error: any) {
          if (error?.code === '23505' && String(error?.constraint).includes('code')) {
            lastError = error;
            continue;
          }
          throw error;
        }
      }
      throw lastError;
    } catch (error: any) {
      if (error?.code === '23505') {
        throw new Error('That contestant code is already in use for this category.');
      }
      throw error;
    }
  }
);

export const updateContestantFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    try {
      const [ownedContestant] = await db
        .select({ id: contestants.id })
        .from(contestants)
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .innerJoin(events, eq(categories.eventId, events.id))
        .where(
          admin.role === 'super'
            ? eq<any>(contestants.id, data.get("id"))
            : and(eq<any>(contestants.id, data.get("id")), eventOwnerScope(admin))
        );
      if (!ownedContestant) {
        throw new Error("We couldn't find that nominee. They may have been removed, or you may not have access to them.");
      }
      // The category it moves to must be the admin's too, or a nominee could
      // be moved into another organisation's event.
      await assertCategoryAccess(admin, data.get("categoryId"));
      const phone = nomineePhoneFrom(data);
      const media = await nomineeMediaFrom(data);

      const finalAvatarUrl = await processImageUpload(data.get("image") as File | null, {
        folder: 'contestants',
        maxWidth: 800,
        maxHeight: 800,
        quality: 75,
      });

      return await db
        .update(contestants)
        .set({
          categoryId: data.get("categoryId") as any,
          name: data.get("name") as string,
          ...(data.get("tagline") !== null && { tagline: String(data.get("tagline")) }),
          order: data.get("order") as any,
          phone,
          ...media,
          code: String(data.get("code") ?? "").toUpperCase(),
          ...(finalAvatarUrl && { imageUrl: finalAvatarUrl }),
        })
        .where(eq<any>(contestants.id, data.get("id") as any))
        .returning();
    } catch (error: any) {
      if (error?.code === '23505') {
        throw new Error('That contestant code is already in use.');
      }
      throw error;
    }
  });

export const deleteContestantFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data: contestantId }: any) => {
    const admin: any = context?.user;
    const [ownedContestant] = await db
      .select({ id: contestants.id })
      .from(contestants)
      .innerJoin(categories, eq(contestants.categoryId, categories.id))
      .innerJoin(events, eq(categories.eventId, events.id))
      .where(and(eq<any>(contestants.id, contestantId), eventOwnerScope(admin)));
    if (!ownedContestant) {
      throw new Error("We couldn't find that nominee. They may have been removed, or you may not have access to them.");
    }
    return await db.delete(contestants).where(eq<any>(contestants.id, contestantId)).returning();
  });


// ==========================================
// EVENT TRANSACTION FUNCTIONS (events' equivalent of voters)
// ==========================================

/** The Vote Transactions Manager's filters, always limited to events the admin may see. */
const TX_FILTERS = ['ALL', 'PAID', 'PENDING', 'HELD', 'REFUNDED'] as const;
const asTxFilter = (v: unknown): (typeof TX_FILTERS)[number] => (TX_FILTERS as readonly unknown[]).includes(v) ? (v as (typeof TX_FILTERS)[number]) : 'ALL';

function transactionFilter(admin: any, eventId: string, rawSearch: unknown, rawStatus: unknown) {
  const searchQuery = String(rawSearch ?? '').trim();
  const conditions: any[] = [eventOwnerScope(admin), eq(events.id, eventId)];
  if (searchQuery) {
    const searchPattern = `%${searchQuery}%`;
    conditions.push(
      or(
        ilike(contestants.name, searchPattern),
        ilike(eventTransactions.payPhone, searchPattern),
        ilike(eventTransactions.transRef, searchPattern),
      )
    );
  }
  // Same states as lib/transaction-state.ts (txState).
  if (rawStatus === 'PAID') {
    conditions.push(eq(eventTransactions.payStatus, true));
  } else if (rawStatus === 'PENDING') {
    conditions.push(eq(eventTransactions.payStatus, false), isNull(eventTransactions.refundedAt), isNull(eventTransactions.heldReason));
  } else if (rawStatus === 'HELD') {
    conditions.push(eq(eventTransactions.payStatus, false), isNull(eventTransactions.refundedAt), isNotNull(eventTransactions.heldReason));
  } else if (rawStatus === 'REFUNDED') {
    conditions.push(isNotNull(eventTransactions.refundedAt));
  }
  return and(...conditions);
}

// Excel's own limit is ~1M rows; this keeps one export's memory use sensible.
const MAX_EXPORT_ROWS = 200_000;

/**
 * Every transaction matching the manager's current filters (all of them when
 * unfiltered) as an .xlsx workbook, returned base64-encoded for download.
 */
export const exportEventTransactionsFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    const eventId = data?.eventId;
    await assertEventAccess(admin, eventId);
    const statusFilter = asTxFilter(data?.statusFilter);
    const searchQuery = String(data?.searchQuery ?? '').trim();
    const where = transactionFilter(admin, eventId, searchQuery, statusFilter);

    const [[{ total }], [event]] = await Promise.all([
      db
        .select({ total: count() })
        .from(eventTransactions)
        .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .innerJoin(events, eq(categories.eventId, events.id))
        .where(where),
      db.select({ title: events.title }).from(events).where(eq(events.id, eventId)),
    ]);
    if (total > MAX_EXPORT_ROWS) {
      throw new Error(`That's ${total.toLocaleString()} transactions, more than one export can hold (${MAX_EXPORT_ROWS.toLocaleString()}). Filter by status or search, then export again.`);
    }

    const rows = await db
      .select({
        createdAt: eventTransactions.createdAt,
        transRef: eventTransactions.transRef,
        payRef: eventTransactions.payRef,
        categoryName: categories.name,
        contestantName: contestants.name,
        contestantCode: contestants.code,
        payPhone: eventTransactions.payPhone,
        channel: eventTransactions.channel,
        votes: eventTransactions.votes,
        payAmount: eventTransactions.payAmount,
        payStatus: eventTransactions.payStatus,
        refundedAt: eventTransactions.refundedAt,
        heldReason: eventTransactions.heldReason,
      })
      .from(eventTransactions)
      .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
      .innerJoin(categories, eq(contestants.categoryId, categories.id))
      .innerJoin(events, eq(categories.eventId, events.id))
      .where(where)
      .orderBy(desc(eventTransactions.createdAt));

    const exportedAt = new Date();
    const workbook = buildTransactionsWorkbook(rows, { eventTitle: event?.title ?? 'Event', statusFilter, searchQuery, exportedAt });
    return {
      filename: exportFilename(event?.title ?? 'event', exportedAt),
      base64Data: XLSX.write(workbook, { type: 'base64', bookType: 'xlsx', compression: true }) as string,
      rowCount: rows.length,
    };
  });

export const getEventTransactionsFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    const eventId = data?.eventId ?? data;
    const page = Math.max(Number(data?.page) || 1, 1);
    const pageSize = Math.max(Number(data?.pageSize) || 15, 1);

    const limitValue = pageSize;
    const offsetValue = (page - 1) * limitValue;

    const queryCondition = transactionFilter(admin, eventId, data?.searchQuery, data?.statusFilter);

    const [rows, [countResult]] = await Promise.all([
      db
        .select({
          transaction: eventTransactions,
          contestant: contestants,
          category: categories,
        })
        .from(eventTransactions)
        .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .innerJoin(events, eq(categories.eventId, events.id))
        .where(queryCondition)
        .orderBy(desc(eventTransactions.createdAt))
        .limit(limitValue)
        .offset(offsetValue),
      db
        .select({ total: count() })
        .from(eventTransactions)
        .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .innerJoin(events, eq(categories.eventId, events.id))
        .where(queryCondition),
    ]);

    const totalCount = countResult?.total ?? 0;
    const totalPages = Math.max(Math.ceil(totalCount / limitValue), 1);

    return {
      transactions: rows,
      pagination: { totalCount, totalPages, currentPage: page, pageSize: limitValue },
    };
  });

export const getEventTransactionFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data: transactionId }: any) => {
    const admin: any = context?.user;
    return await db
      .select({ eventTransactions })
      .from(eventTransactions)
      .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
      .innerJoin(categories, eq(contestants.categoryId, categories.id))
      .innerJoin(events, eq(categories.eventId, events.id))
      .where(and(eq<any>(eventTransactions.id, transactionId), eventOwnerScope(admin)))
      .then((rows) => rows.map((r) => r.eventTransactions));
  });

export const createEventTransactionFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    const [ownedContestant] = await db
      .select({ id: contestants.id })
      .from(contestants)
      .innerJoin(categories, eq(contestants.categoryId, categories.id))
      .innerJoin(events, eq(categories.eventId, events.id))
      .where(
        admin.role === 'super'
          ? eq<any>(contestants.id, data.contestantId)
          : and(eq<any>(contestants.id, data.contestantId), eventOwnerScope(admin))
      );
    if (!ownedContestant) {
      throw new Error("We couldn't find that nominee. They may have been removed, or you may not have access to them.");
    }

    return await db.insert(eventTransactions).values({
      contestantId: data.contestantId,
      payAmount: data.payAmount != null && data.payAmount !== '' ? Number(data.payAmount) : null,
      payStatus: !!data.payStatus,
      payRef: data.payRef || null,
      payPhone: data.payPhone,
      transRef: data.transRef || null,
      votes: data.votes != null && data.votes !== '' ? Number(data.votes) : 0,
      channel: data.channel,
    }).returning();
  });

export const updateEventTransactionFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    const [ownedTransaction] = await db
      .select({ id: eventTransactions.id, payStatus: eventTransactions.payStatus, refundedAt: eventTransactions.refundedAt, heldReason: eventTransactions.heldReason })
      .from(eventTransactions)
      .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
      .innerJoin(categories, eq(contestants.categoryId, categories.id))
      .innerJoin(events, eq(categories.eventId, events.id))
      .where(
        admin.role === 'super'
          ? eq<any>(eventTransactions.id, data.id)
          : and(eq<any>(eventTransactions.id, data.id), eventOwnerScope(admin))
      );
    if (!ownedTransaction) {
      throw new Error("We couldn't find that transaction. It may have been removed, or you may not have access to it.");
    }
    const problem = txEditProblem(ownedTransaction, !!data.payStatus);
    if (problem) throw new Error(problem);

    return await db
      .update(eventTransactions)
      .set({
        contestantId: data.contestantId,
        payAmount: data.payAmount != null && data.payAmount !== '' ? Number(data.payAmount) : null,
        payStatus: !!data.payStatus,
        // Counting a held payment settles it; leaving it unticked keeps why it was held.
        ...(data.payStatus ? { heldReason: null } : {}),
        payRef: data.payRef || null,
        payPhone: data.payPhone,
        transRef: data.transRef || null,
        votes: data.votes != null && data.votes !== '' ? Number(data.votes) : 0,
        channel: data.channel,
      })
      .where(eq<any>(eventTransactions.id, data.id))
      .returning();
  });

export const deleteEventTransactionFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data: transactionId }: any) => {
    const admin: any = context?.user;
    const [ownedTransaction] = await db
      .select({ id: eventTransactions.id })
      .from(eventTransactions)
      .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
      .innerJoin(categories, eq(contestants.categoryId, categories.id))
      .innerJoin(events, eq(categories.eventId, events.id))
      .where(and(eq<any>(eventTransactions.id, transactionId), eventOwnerScope(admin)));
    if (!ownedTransaction) {
      throw new Error("We couldn't find that transaction. It may have been removed, or you may not have access to it.");
    }
    return await db.delete(eventTransactions).where(eq<any>(eventTransactions.id, transactionId)).returning();
  });


// ==========================================
// EVENT LIVE TELEMETRY FEED (events' equivalent of election telemetry)
// ==========================================

export const getEventTelemetryFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data: eventId }: any) => {
    const admin: any = context?.user;

    // Reality shows with cycles: the feed shows the current cycle's votes.
    const [scopedEvent] = await db.select().from(events).where(and(eq<any>(events.id, eventId), eventOwnerScope(admin)));
    const cycle = scopedEvent ? currentCycleFor(scopedEvent) : null;

    const [
      [eventRecord],
      rawCategories,
      rawContestantTallies,
      [summaryTotals],
      rawRecentTransactions,
    ] = await Promise.all([
      Promise.resolve([scopedEvent]),
      db.select().from(categories).where(eq<any>(categories.eventId, eventId)),
      db
        .select({
          id: contestants.id,
          name: contestants.name,
          tagline: contestants.tagline,
          imageUrl: contestants.imageUrl,
          categoryId: contestants.categoryId,
          order: contestants.order,
          voteCount: paidVotesIn(cycle),
        })
        .from(contestants)
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .leftJoin(eventTransactions, eq(eventTransactions.contestantId, contestants.id))
        .where(eq<any>(categories.eventId, eventId))
        .groupBy(contestants.id, contestants.name, contestants.tagline, contestants.imageUrl, contestants.categoryId, contestants.order)
        .orderBy(asc(contestants.order)),
      db
        .select({
          totalVotes: sql<number>`coalesce(sum(${eventTransactions.votes}), 0)::int`,
          totalAmount: sql<number>`coalesce(sum(${eventTransactions.payAmount}), 0)::float8`,
          totalTransactions: sql<number>`count(${eventTransactions.id})::int`,
        })
        .from(eventTransactions)
        .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .where(and(eq<any>(categories.eventId, eventId), eq(eventTransactions.payStatus, true), cycle ? inCycle(cycle) : undefined)),
      db
        .select({
          id: eventTransactions.id,
          contestantName: contestants.name,
          categoryName: categories.name,
          payPhone: eventTransactions.payPhone,
          payAmount: eventTransactions.payAmount,
          votes: eventTransactions.votes,
          channel: eventTransactions.channel,
          createdAt: eventTransactions.createdAt,
        })
        .from(eventTransactions)
        .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .where(and(eq<any>(categories.eventId, eventId), eq(eventTransactions.payStatus, true)))
        .orderBy(desc(eventTransactions.createdAt))
        .limit(15),
    ]);

    if (!eventRecord) {
      throw new Error(`Event instance [${eventId}] not found.`);
    }

    const maskPhone = (phone: string) => (phone ? `${phone.slice(0, 4)}****${phone.slice(-2)}` : 'unknown');

    const formatElapsedTime = (pastDate: Date): string => {
      const now = new Date();
      const diffMs = now.getTime() - pastDate.getTime();
      const diffMins = Math.floor(diffMs / 60000);
      if (diffMins < 1) return "Just now";
      if (diffMins < 60) return `${diffMins}m ago`;
      return `${Math.floor(diffMins / 60)}h ago`;
    };

    const formattedTallies = rawCategories.map((cat) => {
      const categoryContestants = rawContestantTallies
        .filter((c) => c.categoryId === cat.id)
        .map((c, idx) => ({
          id: c.id,
          name: c.name,
          teaser: c.tagline ?? "",
          imageUrl: c.imageUrl ?? "",
          ballotNumber: c.order ?? idx + 1,
          votes: c.voteCount,
        }));

      return {
        id: cat.id,
        title: cat.name,
        totalVotesForPosition: categoryContestants.reduce((sum, c) => sum + c.votes, 0),
        candidates: categoryContestants,
      };
    });

    return {
      eventDetails: {
        title: eventRecord.title,
        unitPrice: eventRecord.unitPrice,
        totalCategories: rawCategories.filter((c) => !c.isDefault).length,
        eventType: eventRecord.eventType,
        cycleLabel: cycle ? cycleLabel(eventRecord.votingCycle as any, cycle) : null,
      },
      summary: {
        totalVotes: summaryTotals?.totalVotes ?? 0,
        totalAmount: summaryTotals?.totalAmount ?? 0,
        totalTransactions: summaryTotals?.totalTransactions ?? 0,
      },
      tallies: formattedTallies,
      auditLedger: rawRecentTransactions.map((log) => ({
        id: `tx_${log.id}`,
        positionTitle: usesCategories(eventRecord.eventType) ? `${log.contestantName} (${log.categoryName})` : log.contestantName,
        voterMask: maskPhone(log.payPhone),
        channel: log.channel,
        amount: log.payAmount,
        votes: log.votes,
        timestamp: formatElapsedTime(log.createdAt),
      })),
    };
  });


// ==========================================
// EVENT FINAL RESULTS (print / export)
// ==========================================

// Certified-style final results for an event: categories with their contestants
// ranked by paid votes and the top vote-getter in each category flagged as the
// winner. Unlike elections (multi-seat positions with abstention ballots),
// events are single-winner-per-category pageant/award-style contests with no
// abstention concept -- every eventTransaction row is itself a paid vote.
export const getEventFinalResultsFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const eventId = data?.eventId ?? data;
    const admin: any = context?.user;

    // Reality shows with cycles: results of one cycle (data.cycle = its index,
    // default the current one) or of every vote (data.cycle = 'all').
    const [scopedEvent] = await db.select().from(events).where(and(eq<any>(events.id, eventId), eventOwnerScope(admin)));
    const { cycle, cycles } = scopedEvent ? resultsCycle(scopedEvent, data?.cycle) : { cycle: null, cycles: [] };

    const [
      [eventRecord],
      rawCategories,
      rawContestantTallies,
      [summaryTotals],
    ] = await Promise.all([
      Promise.resolve([scopedEvent]),
      db.select().from(categories).where(eq<any>(categories.eventId, eventId)).orderBy(asc(categories.createdAt)),
      db
        .select({
          id: contestants.id,
          name: contestants.name,
          teaser: contestants.tagline,
          imageUrl: contestants.imageUrl,
          code: contestants.code,
          order: contestants.order,
          categoryId: contestants.categoryId,
          voteCount: paidVotesIn(cycle),
        })
        .from(contestants)
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .leftJoin(eventTransactions, eq(eventTransactions.contestantId, contestants.id))
        .where(eq<any>(categories.eventId, eventId))
        .groupBy(contestants.id, contestants.name, contestants.tagline, contestants.imageUrl, contestants.code, contestants.order, contestants.categoryId),
      db
        .select({
          totalVotes: sql<number>`coalesce(sum(${eventTransactions.votes}), 0)::int`,
          totalAmount: sql<number>`coalesce(sum(${eventTransactions.payAmount}), 0)::float8`,
          totalTransactions: sql<number>`count(${eventTransactions.id})::int`,
        })
        .from(eventTransactions)
        .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .where(and(eq<any>(categories.eventId, eventId), eq(eventTransactions.payStatus, true), cycle ? inCycle(cycle) : undefined)),
    ]);

    if (!eventRecord) {
      throw new Error(`Event instance [${eventId}] not found.`);
    }

    const categoryResults = rawCategories.map((cat, catIdx) => {
      const categoryContestants = rawContestantTallies.filter((c) => c.categoryId === cat.id);
      const totalVotesForCategory = categoryContestants.reduce((sum, c) => sum + c.voteCount, 0);
      const highestVotes = Math.max(0, ...categoryContestants.map((c) => c.voteCount));

      const rankedContestants = categoryContestants
        .map((c, idx) => ({
          id: c.id,
          name: c.name,
          teaser: c.teaser ?? '',
          imageUrl: c.imageUrl ?? '',
          code: c.code,
          ballotNumber: c.order ?? idx + 1,
          votes: c.voteCount,
          percentage: totalVotesForCategory > 0 ? (c.voteCount / totalVotesForCategory) * 100 : 0,
          isWinner: highestVotes > 0 && c.voteCount === highestVotes,
        }))
        .sort((a, b) => b.votes - a.votes);

      return {
        id: cat.id,
        title: cat.name,
        order: catIdx,
        totalVotesForCategory,
        contestants: rankedContestants,
      };
    });

    return {
      event: {
        id: eventRecord.id,
        title: eventRecord.title,
        description: eventRecord.description,
        imageUrl: eventRecord.imageUrl,
        startAt: eventRecord.startAt ? eventRecord.startAt.toISOString() : null,
        endAt: eventRecord.endAt ? eventRecord.endAt.toISOString() : null,
        isActive: eventRecord.isActive,
        eventType: eventRecord.eventType,
        votingCycle: eventRecord.votingCycle,
      },
      // The cycle these results cover (null: all votes), and every cycle so far.
      cycle: cycle ? { index: cycle.index, label: cycleLabel(eventRecord.votingCycle as any, cycle) } : null,
      cycles: cycles.map((w) => ({ index: w.index, label: cycleLabel(eventRecord.votingCycle as any, w) })),
      stats: {
        totalVotes: summaryTotals?.totalVotes ?? 0,
        totalTransactions: summaryTotals?.totalTransactions ?? 0,
        grossRevenue: summaryTotals?.totalAmount ?? 0,
        totalCategories: rawCategories.filter((c) => !c.isDefault).length,
        totalContestants: rawContestantTallies.length,
      },
      categories: categoryResults,
    };
  });

// Certified-style 3-sheet Excel export (Executive Summary, Final Results Tallies,
// Recent Transaction Ledger) -- mirrors exportElectionResultsToFormatExcelFn's
// structure/styling for a consistent admin experience across both modules.
export const exportEventResultsToExcelFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const { eventId } = data;
    const admin: any = context?.user;
    try {
      // Same cycle choice as the results page (reality shows with cycles).
      const [scopedEvent] = await db.select().from(events).where(and(eq<any>(events.id, eventId), eventOwnerScope(admin)));
      const { cycle } = scopedEvent ? resultsCycle(scopedEvent, data?.cycle) : { cycle: null };
      const [
        [eventRecord],
        rawCategories,
        rawContestantTallies,
        rawRecentTransactions,
      ] = await Promise.all([
        Promise.resolve([scopedEvent]),
        db.select().from(categories).where(eq<any>(categories.eventId, eventId)).orderBy(asc(categories.createdAt)),
        db
          .select({
            id: contestants.id,
            name: contestants.name,
            categoryId: contestants.categoryId,
            order: contestants.order,
            voteCount: paidVotesIn(cycle),
          })
          .from(contestants)
          .innerJoin(categories, eq(contestants.categoryId, categories.id))
          .leftJoin(eventTransactions, eq(eventTransactions.contestantId, contestants.id))
          .where(eq<any>(categories.eventId, eventId))
          .groupBy(contestants.id, contestants.name, contestants.categoryId, contestants.order)
          .orderBy(asc(contestants.order)),
        db
          .select({
            id: eventTransactions.id,
            categoryName: categories.name,
            contestantName: contestants.name,
            payPhone: eventTransactions.payPhone,
            payAmount: eventTransactions.payAmount,
            votes: eventTransactions.votes,
            channel: eventTransactions.channel,
            createdAt: eventTransactions.createdAt,
          })
          .from(eventTransactions)
          .innerJoin(contestants, eq(eventTransactions.contestantId, contestants.id))
          .innerJoin(categories, eq(contestants.categoryId, categories.id))
          .where(and(eq<any>(categories.eventId, eventId), eq(eventTransactions.payStatus, true), cycle ? inCycle(cycle) : undefined))
          .orderBy(desc(eventTransactions.createdAt)),
      ]);

      if (!eventRecord) {
        throw new Error(`Event instance [${eventId}] not found.`);
      }

      const workbook = XLSX.utils.book_new();

      const STYLES = {
        mainHeader: {
          font: { name: 'Arial', size: 11, bold: true, color: { rgb: 'FFFFFF' } },
          fill: { fgColor: { rgb: '0A192A' } },
          alignment: { horizontal: 'left', vertical: 'center' }
        },
        categoryRow: {
          font: { name: 'Arial', size: 11, bold: true, color: { rgb: '1E1B4B' } },
          fill: { fgColor: { rgb: 'E0E7FF' } },
          alignment: { horizontal: 'left', vertical: 'center' }
        },
        defaultText: {
          font: { name: 'Arial', size: 10 },
          alignment: { horizontal: 'left', vertical: 'center' }
        }
      };

      const createStyledSheet = (headers: string[], rows: any[], columnWidths: { wch: number }[]) => {
        const ws: XLSX.WorkSheet = {};
        ws['!cols'] = columnWidths;

        headers.forEach((header, colIndex) => {
          const cellRef = XLSX.utils.encode_cell({ r: 0, c: colIndex });
          ws[cellRef] = { v: header, t: 's', s: STYLES.mainHeader };
        });

        rows.forEach((row, rowIndex) => {
          const sheetRowIndex = rowIndex + 1;
          const isCategoryDivider = row._type === 'CATEGORY_HEADER';
          const currentStyle = isCategoryDivider ? STYLES.categoryRow : STYLES.defaultText;

          headers.forEach((_, colIndex) => {
            const cellKey = Object.keys(row).filter(k => k !== '_type')[colIndex];
            if (!cellKey) return;

            const cellValue = row[cellKey];
            const cellRef = XLSX.utils.encode_cell({ r: sheetRowIndex, c: colIndex });

            ws[cellRef] = {
              v: cellValue,
              t: typeof cellValue === 'number' ? 'n' : 's',
              s: currentStyle
            };
          });
        });

        const maxRow = rows.length;
        const maxCol = headers.length - 1;
        ws['!ref'] = XLSX.utils.encode_range({ r: 0, c: 0 }, { r: maxRow, c: maxCol });

        return ws;
      };

      // ================= SHEET 1: EXECUTIVE SUMMARY =================
      const totalVotes = rawContestantTallies.reduce((sum, c) => sum + c.voteCount, 0);
      const grossRevenue = rawRecentTransactions.reduce((sum, t) => sum + (t.payAmount ?? 0), 0);
      const summaryHeaders = ['Event Metric Description', 'Value / Metric Tally'];
      const summaryRows = [
        { desc: 'Event Title', val: eventRecord.title },
        ...(cycle ? [{ desc: 'Voting Cycle', val: cycleLabel(eventRecord.votingCycle as any, cycle) }] : []),
        ...(usesCategories(eventRecord.eventType) ? [{ desc: 'Configured Categories Count', val: rawCategories.filter((c) => !c.isDefault).length }] : []),
        { desc: 'Enrolled Contestants Count', val: rawContestantTallies.length },
        { desc: 'Total Paid Votes', val: totalVotes },
        { desc: 'Gross Revenue Collected (GHS)', val: grossRevenue.toFixed(2) },
        { desc: 'Recorded Transactions', val: rawRecentTransactions.length },
        { desc: 'Export Generation Timestamp', val: formatUtc(new Date()) },
      ];
      const summarySheet = createStyledSheet(summaryHeaders, summaryRows, [{ wch: 35 }, { wch: 45 }]);
      XLSX.utils.book_append_sheet(workbook, summarySheet, 'Executive Summary');

      // ================= SHEET 2: FINAL RESULTS TALLIES =================
      const talliesHeaders = ['Category', 'Contestant Name', 'Votes Counted', 'Percentage Share'];
      const talliesRows: any[] = [];

      for (const cat of rawCategories) {
        const categoryContestants = rawContestantTallies.filter((c) => c.categoryId === cat.id);
        const totalVotesForCat = categoryContestants.reduce((sum, c) => sum + c.voteCount, 0);

        talliesRows.push({
          _type: 'CATEGORY_HEADER',
          catTitle: cat.name.toUpperCase(),
          contName: '',
          vCount: `Total Votes: ${totalVotesForCat}`,
          pct: '',
        });

        categoryContestants
          .sort((a, b) => b.voteCount - a.voteCount)
          .forEach((c) => {
            const sharePct = totalVotesForCat > 0 ? ((c.voteCount / totalVotesForCat) * 100).toFixed(2) + '%' : '0.00%';
            talliesRows.push({
              _type: 'DEFAULT',
              catTitle: '',
              contName: c.name,
              vCount: c.voteCount,
              pct: sharePct,
            });
          });

        talliesRows.push({ _type: 'DEFAULT', catTitle: '', contName: '', vCount: '', pct: '' });
      }

      const talliesSheet = createStyledSheet(talliesHeaders, talliesRows, [{ wch: 25 }, { wch: 32 }, { wch: 18 }, { wch: 18 }]);
      XLSX.utils.book_append_sheet(workbook, talliesSheet, 'Final Results Tallies');

      // ================= SHEET 3: RECENT TRANSACTION LEDGER =================
      const ledgerHeaders = ['Transaction ID', 'Category (Contestant)', 'Masked Phone', 'Channel', 'Amount (GHS)', 'Votes', 'Date'];
      const ledgerRows = rawRecentTransactions.map((tx) => ({
        _type: 'DEFAULT',
        txId: `tx_${tx.id}`,
        desc: usesCategories(eventRecord.eventType) ? `${tx.categoryName} (${tx.contestantName})` : tx.contestantName,
        mask: tx.payPhone ? `${tx.payPhone.slice(0, 4)}****${tx.payPhone.slice(-2)}` : 'unknown',
        channel: tx.channel,
        amount: tx.payAmount ?? 0,
        votes: tx.votes,
        date: formatUtc(tx.createdAt),
      }));

      const ledgerSheet = createStyledSheet(ledgerHeaders, ledgerRows, [{ wch: 16 }, { wch: 34 }, { wch: 20 }, { wch: 12 }, { wch: 14 }, { wch: 10 }, { wch: 22 }]);
      XLSX.utils.book_append_sheet(workbook, ledgerSheet, 'Recent Transaction Ledger');

      const excelBuffer64 = XLSX.write(workbook, { type: 'base64', bookType: 'xlsx' });
      const cleanTitle = eventRecord.title.replace(/[^a-zA-Z0-9]/g, '_').toLowerCase();

      return {
        success: true,
        filename: `event_${cleanTitle}_results.xlsx`,
        base64Data: excelBuffer64,
      };
    } catch (error: any) {
      console.error('Export Event Results Error:', error);
      return {
        success: false,
        error: error?.message || 'Failed to generate the event results workbook.',
        filename: '',
        base64Data: '',
      };
    }
  });


// ==========================================
// PUBLIC CARD CHECKOUT (Paystack)
// ==========================================

// Verifies a Paystack transaction server-side and, only once payment is confirmed,
// credits the corresponding vote transaction. Never trust the client's "it succeeded"
// signal for money -- always re-check with Paystack directly using the secret key.
export const verifyAndCastCardVoteFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware])
  .handler(async ({ data }: any) => {
    const { reference, contestantId, votes } = data;

    if (!reference || !contestantId || !votes) {
      throw new Error('Some payment details are missing. Please try the payment again.');
    }

    const secretKey = process.env.PAYSTACK_SECRET_KEY;
    if (!secretKey || /^sk_test_0+$/.test(secretKey)) {
      throw new Error('Card payments are not configured for this platform yet.');
    }

    const verifyResponse = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      { headers: { Authorization: `Bearer ${secretKey}` } },
    );
    const verifyResult: any = await verifyResponse.json();

    if (!verifyResponse.ok || !verifyResult?.status || verifyResult.data?.status !== 'success') {
      throw new Error(verifyResult?.message || 'Payment verification failed.');
    }

    const result = await creditCardVote({
      reference,
      contestantId,
      votes: Number(votes),
      // From Paystack's verified record, never the browser: the phone the voter
      // gave on the vote form (in the payment's metadata), else the MoMo number or card used.
      payPhone: webVoterContact(verifyResult.data),
      amountKobo: verifyResult.data.amount,
      transRef: verifyResult.data.id ? String(verifyResult.data.id) : null,
      channel: 'WEB',
    });

    switch (result.status) {
      case 'credited':
        return {
          success: true,
          votes: result.votes,
          amount: result.amount,
          reference: result.reference,
        };
      case 'already_recorded':
        throw new Error('This payment has already been recorded.');
      case 'not_found':
        throw new Error(`The payment went through, but that nominee was removed, so the votes couldn't be added. Contact the organiser about a refund with reference ${result.reference}.`);
      case 'held':
        throw new Error(result.reason === 'event_closed' || result.reason === 'category_off'
          ? `Your payment went through, but voting${result.reason === 'category_off' ? ' for this category' : ''} closed before it arrived, so the votes weren't counted. It's been recorded for the organiser; contact them about a refund with reference ${result.reference}.`
          : `The amount paid doesn't match the votes selected, so they weren't counted. It's been recorded for the organiser; contact them with reference ${result.reference}.`);
    }
  });
