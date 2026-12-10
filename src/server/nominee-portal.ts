import { createServerFn } from '@tanstack/react-start';
import { currentCycleFor, cycleLabel } from '#/lib/event-types';
import { getRequest } from '@tanstack/react-start/server';
import { and, count, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { categories, contestants, events, nomineeAccess } from '../db/schema';
import { authMiddleware } from '#/middleware/authMiddleware';
import { arcjetMiddleware } from '#/middleware/arcjetMiddleware';
import { assertContestantAccess, assertEventAccess } from './access-control';
import { decryptToken, encryptToken, hashToken, safeEqual, tokenKeyProblem } from './voter-token';
import {
  canonicalCode, clearCodeSignInFailures, clearNomineeSession, currentNominee, generateNomineeCode, isCodeSignInThrottled,
  issueNomineeSession, NOMINEE_CODE_LENGTH, recordCodeSignInFailure, requireNominee,
} from './nominee-access';
import { getClientIp } from './voter-auth';
import { processImageUpload } from './image-upload';
import { nomineeMediaFrom } from './nominee-media';
import { asResultsView, loadCategoryStandings, loadOwnVotes, NOMINEE_RESULTS_VIEWS } from './nominee-dashboard';
import { maskPhone, toSmsRecipient } from '#/lib/phone';
import { asShareChannel, asShareItem, cleanShareDetail, describeNomineeShare, describeProfileChanges } from '#/lib/nominee-activity';
import { firstShareReport, inEvent, recordNomineeActivity } from './nominee-activity';

// Nominee portal: admin invites, nominee sign-in and profile completion.

function portalUrl(code: string): string {
  const base = (process.env.BETTER_AUTH_URL || process.env.VITE_BASE_URL || 'http://localhost:3000').replace(/\/+$/, '');
  return `${base}/nominee-portal?code=${encodeURIComponent(code)}`;
}



// ---------------------------------------------------------------------------
// Admin: invite a nominee
// ---------------------------------------------------------------------------

/**
 * action:
 *   "prepare" -> create the nominee's access code if they have none; no SMS
 *   "sms"     -> the same, then text the invite to the nominee's phone
 *   "reset"   -> replace the code (signs out every device using the old one); no SMS
 * Returns the code and link so the admin can also share them by hand.
 */
export const nomineeInviteFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const admin: any = context?.user;
    const contestantId = data?.contestantId;
    const action = data?.action === 'sms' || data?.action === 'reset' ? data.action : 'prepare';
    await assertContestantAccess(admin, contestantId);
    // Codes are hashed and encrypted with VOTER_TOKEN_KEY: say plainly when
    // the server is missing it, instead of a generic error.
    const keyProblem = tokenKeyProblem();
    if (keyProblem) throw new Error(keyProblem);

    const [row] = await db
      .select({
        name: contestants.name,
        phone: contestants.phone,
        categoryName: categories.name,
        categoryIsDefault: categories.isDefault,
        eventTitle: events.title,
        access: { codeEnc: nomineeAccess.codeEnc, activatedAt: nomineeAccess.activatedAt },
      })
      .from(contestants)
      .innerJoin(categories, eq(contestants.categoryId, categories.id))
      .innerJoin(events, eq(categories.eventId, events.id))
      .leftJoin(nomineeAccess, eq(nomineeAccess.contestantId, contestants.id))
      .where(eq(contestants.id, contestantId));
    if (!row) throw new Error("We couldn't find that nominee. They may have been removed, or you may not have access to them.");
    if (action === 'sms' && !row.phone) throw new Error('Add a phone number to this nominee before sending an invite.');

    let code: string | null = null;
    // True when the stored code couldn't be read with the current key (the
    // key was changed since it was made); that code can't sign in either, so
    // a new one is issued below.
    let replacedUnreadable = false;
    if (row.access?.codeEnc && action !== 'reset') {
      try {
        code = decryptToken(row.access.codeEnc);
      } catch (err: any) {
        console.error(`[nominee invite] stored code for ${contestantId} can't be read (${err?.message}); issuing a new one`);
        // Replace it only if it's still the unreadable one: when two requests
        // arrive together, the second reads the code the first just made
        // instead of overwriting it.
        const candidate = generateNomineeCode();
        const replaced = await db
          .update(nomineeAccess)
          .set({ codeHash: hashToken(candidate), codeEnc: encryptToken(candidate) })
          .where(and(eq(nomineeAccess.contestantId, contestantId), eq(nomineeAccess.codeEnc, row.access.codeEnc)))
          .returning({ contestantId: nomineeAccess.contestantId });
        if (replaced.length) {
          code = candidate;
        } else {
          const [now] = await db.select({ codeEnc: nomineeAccess.codeEnc }).from(nomineeAccess).where(eq(nomineeAccess.contestantId, contestantId));
          code = now ? decryptToken(now.codeEnc) : null;
        }
        replacedUnreadable = true;
      }
    }
    if (!code || action === 'reset') {
      // Retry on the (astronomically unlikely) code collision.
      for (let attempt = 0; ; attempt++) {
        const candidate = generateNomineeCode();
        try {
          const values = { codeHash: hashToken(candidate), codeEnc: encryptToken(candidate) };
          await db
            .insert(nomineeAccess)
            .values({ contestantId, ...values, invitedBy: admin.id })
            .onConflictDoUpdate({ target: nomineeAccess.contestantId, set: values });
          code = candidate;
          break;
        } catch (error: any) {
          if (error?.code === '23505' && attempt < 5) continue;
          throw error;
        }
      }
    }

    const link = portalUrl(code);
    let smsSent = false;
    if (action === 'sms') {
      const { smsAvailable } = await import('./sms-gateway');
      if (!smsAvailable()) throw new Error('SMS is not configured on this server. Copy the link and share it instead.');
      const { sendSms } = await import('./sms');
      try {
        await sendSms(
          toSmsRecipient(row.phone!),
          `Heravote: Hi ${row.name}, you're a nominee ${row.categoryIsDefault ? 'in' : `for ${row.categoryName} in`} ${row.eventTitle}. ` +
            `Sign in and follow your votes at ${link} . Your access code: ${code}. Keep it private: it is your password.`,
        );
      } catch (err: any) {
        console.error(`[nominee invite] SMS to ${maskPhone(row.phone)} failed:`, err?.message);
        throw new Error("The SMS couldn't be sent just now. The access code and link above still work: copy them, or use WhatsApp, to share them by hand.");
      }
      smsSent = true;
      await db
        .update(nomineeAccess)
        .set({ invitedAt: new Date(), invitedBy: admin.id, inviteCount: sql`${nomineeAccess.inviteCount} + 1` })
        .where(eq(nomineeAccess.contestantId, contestantId));
    }

    return {
      code,
      link,
      smsSent,
      sentTo: smsSent ? maskPhone(row.phone) : null,
      hasPhone: Boolean(row.phone),
      activated: Boolean(row.access?.activatedAt),
      nomineeName: row.name,
      replacedUnreadable,
    };
  });

// ---------------------------------------------------------------------------
// Nominee: sign in / out, profile
// ---------------------------------------------------------------------------

/**
 * Sign in with the access code alone (it works like a password). Guessing is
 * held back by per-IP and platform-wide failure caps; see nominee-access.ts.
 * `via` says whether the code was typed or came in an invite link (logged).
 */
async function signInWithCode(input: unknown, via: 'code' | 'link'): Promise<{ activated: boolean }> {
  const code = canonicalCode(input);
  const failure = "That access code isn't valid. Check the invite you received, or ask the organiser for a new code.";
  const ip = getClientIp(getRequest());
  if (await isCodeSignInThrottled(ip)) {
    throw new Error('Too many unsuccessful attempts. Please wait 15 minutes and try again.');
  }
  const failed = async () => {
    await recordCodeSignInFailure(ip);
    await recordNomineeActivity(null, 'nominee.sign_in_failed', via === 'link' ? 'Opened a nominee invite link with an invalid access code' : 'Entered an invalid nominee access code', { via });
    return new Error(failure);
  };
  if (code.length !== NOMINEE_CODE_LENGTH) throw await failed();

  const codeHash = hashToken(code);
  const [row] = await db
    .select({
      activatedAt: nomineeAccess.activatedAt,
      contestant: { id: contestants.id, name: contestants.name, code: contestants.code },
      event: { id: events.id, title: events.title },
    })
    .from(nomineeAccess)
    .innerJoin(contestants, eq(nomineeAccess.contestantId, contestants.id))
    .innerJoin(categories, eq(contestants.categoryId, categories.id))
    .innerJoin(events, eq(categories.eventId, events.id))
    .where(eq(nomineeAccess.codeHash, codeHash));

  if (!row) throw await failed();

  await clearCodeSignInFailures(ip);
  await db.update(nomineeAccess).set({ lastLoginAt: new Date() }).where(eq(nomineeAccess.contestantId, row.contestant.id));
  issueNomineeSession(row.contestant.id, codeHash);
  await recordNomineeActivity(row, 'nominee.sign_in', inEvent(via === 'link' ? 'Signed in to the nominee portal from an invite link' : 'Signed in to the nominee portal', row), { via });
  return { activated: Boolean(row.activatedAt) };
}

export const nomineeSignInFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware])
  .handler(async ({ data }: any) => signInWithCode(data?.code, data?.via === 'link' ? 'link' : 'code'));

/**
 * Opening an invite link: make sure this device is signed in as the nominee
 * the link is for. Another nominee signed in on the same browser (an
 * organiser checking invites, a shared phone) is replaced, so the portal
 * always shows the invite's own nominee.
 */
export const nomineeOpenInviteFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware])
  .handler(async ({ data }: any) => {
    const code = canonicalCode(data?.code);
    const current = await currentNominee();
    if (current && code.length === NOMINEE_CODE_LENGTH && safeEqual(current.access.codeHash, hashToken(code))) {
      return { activated: Boolean(current.access.activatedAt), switched: false };
    }
    const result = await signInWithCode(code, 'link');
    return { activated: result.activated, switched: true };
  });

export const nomineeSignOutFn = createServerFn({ method: 'POST' }).handler(async () => {
  const n = await currentNominee();
  clearNomineeSession();
  if (n) await recordNomineeActivity(n, 'nominee.sign_out', inEvent('Signed out of the nominee portal', n));
  return { ok: true };
});

/** The signed-in nominee's profile, or null when signed out. */
export const getNomineeMeFn = createServerFn({ method: 'GET' }).handler(async () => {
  const n = await currentNominee();
  if (!n) return null;
  return {
    contestant: { id: n.contestant.id, name: n.contestant.name, tagline: n.contestant.tagline, imageUrl: n.contestant.imageUrl, flyerUrl: n.contestant.flyerUrl, introVideoUrl: n.contestant.introVideoUrl, code: n.contestant.code, phone: n.contestant.phone },
    category: n.category,
    event: {
      id: n.event.id,
      title: n.event.title,
      imageUrl: n.event.imageUrl,
      isActive: n.event.isActive,
      startAt: n.event.startAt?.toISOString() ?? null,
      endAt: n.event.endAt?.toISOString() ?? null,
      eventType: n.event.eventType,
    },
    activated: Boolean(n.access.activatedAt),
  };
});

const MAX_NAME = 80;
const MAX_TAGLINE = 140;

/**
 * The nominee completes or edits their public profile: name, tagline, photo.
 * Category, voting code and phone stay under the admin's control.
 */
export const updateNomineeProfileFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware])
  .handler(async ({ data }: any) => {
    const n = await requireNominee();
    const name = String(data.get('name') ?? '').trim().replace(/\s+/g, ' ');
    const tagline = String(data.get('tagline') ?? '').trim().replace(/\s+/g, ' ');
    if (!name) throw new Error('Please enter your name.');
    if (name.length > MAX_NAME) throw new Error(`Your name can be at most ${MAX_NAME} characters.`);
    // Beauty pageants don't use taglines: the field isn't shown, so the stored one is left as it is.
    const usesTagline = n.event.eventType !== 'pageant';
    if (usesTagline && !tagline) throw new Error('Please add a short tagline.');
    if (usesTagline && tagline.length > MAX_TAGLINE) throw new Error(`Your tagline can be at most ${MAX_TAGLINE} characters.`);

    const image = data.get('image');
    const imageUrl = await processImageUpload(image instanceof File ? image : null, {
      folder: 'contestants',
      maxWidth: 800,
      maxHeight: 800,
      quality: 75,
    });
    if (!imageUrl && !n.contestant.imageUrl) throw new Error('Please add a photo of yourself.');
    const media = await nomineeMediaFrom(data);

    // What changed, for the activity log.
    const changes: string[] = [];
    if (name !== n.contestant.name) changes.push('name');
    if (usesTagline && tagline !== (n.contestant.tagline ?? '')) changes.push('tagline');
    if (imageUrl) changes.push('new photo');
    if (media.flyerUrl !== undefined && media.flyerUrl !== n.contestant.flyerUrl) changes.push(media.flyerUrl ? 'new flyer' : 'removed flyer');
    if (media.introVideoUrl !== undefined && media.introVideoUrl !== n.contestant.introVideoUrl) changes.push(media.introVideoUrl ? 'new intro video' : 'removed intro video');

    await db.transaction(async (tx) => {
      await tx
        .update(contestants)
        .set({ name, ...(usesTagline && { tagline }), ...media, ...(imageUrl && { imageUrl }) })
        .where(eq(contestants.id, n.contestant.id));
      if (!n.access.activatedAt) {
        await tx.update(nomineeAccess).set({ activatedAt: new Date() }).where(eq(nomineeAccess.contestantId, n.contestant.id));
      }
    });
    const firstTime = !n.access.activatedAt;
    if (firstTime || changes.length) {
      await recordNomineeActivity(
        { ...n, contestant: { ...n.contestant, name } },
        'nominee.profile_update',
        inEvent(describeProfileChanges(changes, firstTime), n),
        { changes, ...(changes.includes('name') && { previousName: n.contestant.name }) },
      );
    }
    return { ok: true };
  });

// ---------------------------------------------------------------------------
// Nominee dashboard
// ---------------------------------------------------------------------------

/**
 * The signed-in nominee's results, shaped by the event's results setting.
 * "hidden" returns no figures at all; "own" returns their own votes and rank;
 * "standings" adds every nominee in their category.
 */
export const getNomineeDashboardFn = createServerFn({ method: 'GET' }).handler(async () => {
  const n = await requireNominee();
  const [event] = await db
    .select({
      view: events.nomineeResultsView,
      startAt: events.startAt,
      endAt: events.endAt,
      createdAt: events.createdAt,
      eventType: events.eventType,
      votingCycle: events.votingCycle,
    })
    .from(events)
    .where(eq(events.id, n.event.id));
  const view = asResultsView(event?.view);
  if (view === 'hidden') return { view, own: null, rank: null, standings: null, cycle: null };

  // Reality shows with cycles: rank and standings restart every cycle.
  const cycle = event ? currentCycleFor(event) : null;
  const [own, standings] = await Promise.all([
    loadOwnVotes(n.contestant.id, event?.startAt ?? null, new Date(), cycle),
    loadCategoryStandings(n.contestant.categoryId, cycle),
  ]);
  const me = standings.find((r) => r.id === n.contestant.id);
  return {
    view,
    cycle: cycle ? { label: cycleLabel(event!.votingCycle as any, cycle), endsAt: cycle.end.toISOString() } : null,
    own,
    rank: { position: me?.rank ?? standings.length, of: standings.length },
    standings:
      view === 'standings'
        ? standings.map((r) => ({ id: r.id, name: r.name, imageUrl: r.imageUrl, code: r.code, votes: r.votes, rank: r.rank, isYou: r.id === n.contestant.id }))
        : null,
  };
});

// ---------------------------------------------------------------------------
// Admin: the event's nominee portal settings
// ---------------------------------------------------------------------------

export const getNomineePortalSettingsFn = createServerFn({ method: 'GET' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const eventId = data?.eventId;
    await assertEventAccess(context?.user, eventId);
    const [[event], [counts]] = await Promise.all([
      db.select({ view: events.nomineeResultsView }).from(events).where(eq(events.id, eventId)),
      db
        .select({
          nominees: count(contestants.id),
          invited: sql<number>`count(${nomineeAccess.contestantId})::int`,
          active: sql<number>`count(${nomineeAccess.activatedAt})::int`,
        })
        .from(contestants)
        .innerJoin(categories, eq(contestants.categoryId, categories.id))
        .leftJoin(nomineeAccess, eq(nomineeAccess.contestantId, contestants.id))
        .where(eq(categories.eventId, eventId)),
    ]);
    return {
      view: asResultsView(event?.view),
      nominees: Number(counts?.nominees) || 0,
      invited: Number(counts?.invited) || 0,
      active: Number(counts?.active) || 0,
    };
  });

export const setNomineeResultsViewFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware, authMiddleware])
  .handler(async ({ context, data }: any) => {
    const eventId = data?.eventId;
    await assertEventAccess(context?.user, eventId);
    if (!(NOMINEE_RESULTS_VIEWS as readonly unknown[]).includes(data?.view)) throw new Error('Please choose one of the available options.');
    await db.update(events).set({ nomineeResultsView: data.view }).where(eq(events.id, eventId));
    return { view: data.view };
  });

// ---------------------------------------------------------------------------
// Share kit
// ---------------------------------------------------------------------------

const MAX_PHOTO_BYTES = 6 * 1024 * 1024;

/**
 * The signed-in nominee's own photo (or, with which: 'flyer', their flyer)
 * as a data URL, so the browser can draw it on the poster canvas or share it
 * as an image file (a cross-origin storage URL would taint the canvas and
 * can't be fetched as a file). Only ever fetches a URL stored on the
 * nominee's own record.
 */
export const getNomineePhotoFn = createServerFn({ method: 'GET' }).handler(async ({ data }: any) => {
  const n = await requireNominee();
  const url = data?.which === 'flyer' ? n.contestant.flyerUrl : n.contestant.imageUrl;
  if (!url || !/^https?:\/\//i.test(url)) return { dataUrl: null };
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
    const type = res.headers.get('content-type') ?? '';
    const length = Number(res.headers.get('content-length') ?? 0);
    if (!res.ok || !type.startsWith('image/') || length > MAX_PHOTO_BYTES) return { dataUrl: null };
    const bytes = Buffer.from(await res.arrayBuffer());
    if (bytes.length > MAX_PHOTO_BYTES) return { dataUrl: null };
    return { dataUrl: `data:${type};base64,${bytes.toString('base64')}` };
  } catch {
    // The poster falls back to initials.
    return { dataUrl: null };
  }
});

/**
 * The portal reports each share (poster downloaded, link sent to WhatsApp,
 * caption copied...) for the activity log. Fire and forget: it never fails
 * the share, and a repeat of the same share within 30 seconds isn't logged.
 */
export const logNomineeShareFn = createServerFn({ method: 'POST' })
  .middleware([arcjetMiddleware])
  .handler(async ({ data }: any) => {
    const n = await currentNominee();
    const item = asShareItem(data?.item);
    const channel = asShareChannel(data?.channel);
    if (!n || !item || !channel) return { ok: false };
    const detail = item === 'caption' ? cleanShareDetail(data?.detail) : undefined;
    if (!(await firstShareReport(n.contestant.id, `${item}:${channel}:${detail ?? ''}`))) return { ok: true };
    await recordNomineeActivity(n, 'nominee.share', inEvent(describeNomineeShare(item, channel, detail), n), { item, channel, ...(detail && { detail }) });
    return { ok: true };
  });
