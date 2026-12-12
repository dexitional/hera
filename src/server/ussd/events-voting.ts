import { and, asc, eq, like } from 'drizzle-orm';
import { db } from '../../db';
import { categories, contestants, events } from '../../db/schema';
import { guardTransaction, releaseTransactionLock } from '../../middleware/idempotency';
import { initiateMomoCharge, submitMomoOtp } from '../paystack-momo';
import { momoNetworkFor, votesLabel, type MomoNetwork } from '../../lib/momo-networks';
import { clearPendingOtp, getPendingOtp, setPendingOtp, updatePendingOtp, type EventsVotingState, type PendingOtp } from './session-store';
import { USSD_SHORTCODE } from '../../lib/utils';

const MAX_VOTES = 1000;

export type UssdStepResult = {
  message: string;
  continueSession: boolean;
  nextState?: EventsVotingState;
};

/**
 * Longest a USSD reply waits on Paystack before answering the gateway anyway.
 * A Mobile Money charge waits on the network, and a voter's first payment is
 * the slowest (new Paystack customer, often an SMS-code check, cold
 * connection). Past the gateway's own timeout the phone shows an error even
 * though the charge goes ahead, which is why a first try "fails" and the
 * retry works. Paystack's answer is still handled when it lands: see
 * finishLateCharge / finishLateOtp.
 */
const PAYSTACK_WAIT_MS = Number(process.env.USSD_PAYSTACK_WAIT_MS) || 5000;

type Settled<T> = { ok: true; value: T } | { ok: false; error: any };

/** Never rejects, so it can be raced now and finished later without an unhandled rejection. */
function settle<T>(promise: Promise<T>): Promise<Settled<T>> {
  return promise.then((value) => ({ ok: true as const, value }), (error) => ({ ok: false as const, error }));
}

/** The result if it settles within `ms`, otherwise null (the promise keeps running). */
async function withinDeadline<T>(settling: Promise<Settled<T>>, ms: number): Promise<Settled<T> | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  try {
    return await Promise.race([settling, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Paystack (or the network behind it) didn't answer at all, so a charge may exist. */
const isTimeout = (err: any) => err?.name === 'TimeoutError' || err?.name === 'AbortError';

/** Most nominees a 4-digit match will list for the voter to pick from. */
const MAX_PICK = 5;

/**
 * Resolves what the voter dialed or typed to active nominees. Exact codes
 * first. A USSD dial string can only carry digits, so a code with a letter
 * (e.g. "A3243") can't be dialed; its 4 digits are accepted instead and
 * matched against the end of every active nominee's code.
 */
export async function resolveNomineeCode(input: string) {
  const code = input.trim().toUpperCase();
  if (!code) return [];
  const exact = await lookupActiveContestant(code);
  if (exact) return [exact];
  if (!/^\d{4}$/.test(code)) return [];
  return db
    .select({ contestant: contestants, category: categories, event: events })
    .from(contestants)
    .innerJoin(categories, eq(contestants.categoryId, categories.id))
    .innerJoin(events, eq(categories.eventId, events.id))
    .where(and(like(contestants.code, `_${code}`), eq(events.isActive, true), eq(events.isPublic, true), eq(categories.isEnabled, true)))
    .orderBy(asc(contestants.code))
    .limit(MAX_PICK + 1);
}

type NomineeRow = NonNullable<Awaited<ReturnType<typeof lookupActiveContestant>>>;

function askForVotes(row: NomineeRow): UssdStepResult {
  const unitPrice = row.event.unitPrice ?? 0;
  return {
    message: `Voting for ${row.contestant.name}\n1 vote = GHS ${unitPrice.toFixed(2)}\n\nEnter number of votes:`,
    continueSession: true,
    nextState: { step: 'awaiting_votes', code: row.contestant.code },
  };
}

async function lookupActiveContestant(code: string) {
  const [row] = await db
    .select({ contestant: contestants, category: categories, event: events })
    .from(contestants)
    .innerJoin(categories, eq(contestants.categoryId, categories.id))
    .innerJoin(events, eq(categories.eventId, events.id))
    .where(and(eq(contestants.code, code), eq(events.isActive, true), eq(events.isPublic, true), eq(categories.isEnabled, true)));
  return row ?? null;
}

// Matches the exact flow promised in the app's own "Vote via USSD" instructions
// (src/components/VoteUSSD.tsx): enter nominee code -> enter vote count -> confirm
// -> wait for SMS. Reached via the main menu's option 1 (see router.ts).
//
// This is a pure step function -- it owns no session storage itself. The router
// passes in the CURRENT step state (or null on first entry into this service)
// and this function returns the next state; router.ts persists/clears it. `text`
// is only ever read by the router as "whatever the caller just typed for the
// CURRENT step" (see router.ts's comment on why), so `latestInput` here is always
// a single value, never an accumulated "*"-joined string.
export async function handleEventsVotingStep(params: {
  state: EventsVotingState | null;
  latestInput: string;
  phoneNumber: string;
}): Promise<UssdStepResult> {
  const { state, latestInput, phoneNumber } = params;

  // Entry into this service (just selected "1" from the main menu).
  if (!state) {
    return {
      message: 'Enter the nominee code\n(shown on the nominee\'s voting page):',
      continueSession: true,
      nextState: { step: 'awaiting_code' },
    };
  }

  // Nominee code was just entered (or came in the dial string, see router.ts).
  if (state.step === 'awaiting_code') {
    const matches = await resolveNomineeCode(latestInput);
    if (matches.length === 0) {
      return { message: 'Nominee code not found, or voting for this nominee is closed. Check the code and dial again.', continueSession: false };
    }
    if (matches.length === 1) return askForVotes(matches[0]);
    if (matches.length > MAX_PICK) {
      return { message: 'Too many nominees match those digits. Dial again with the full nominee code from the voting page.', continueSession: false };
    }
    return {
      message: `Choose your nominee:\n${matches.map((m, i) => `${i + 1}. ${m.contestant.name} (${m.contestant.code})`).join('\n')}`,
      continueSession: true,
      nextState: { step: 'awaiting_pick', codes: matches.map((m) => m.contestant.code) },
    };
  }

  // A nominee was picked from the list of 4-digit matches.
  if (state.step === 'awaiting_pick') {
    const chosen = state.codes[parseInt(latestInput, 10) - 1];
    const row = chosen ? await lookupActiveContestant(chosen) : null;
    if (!row) return { message: 'Invalid choice. Dial again to restart your vote.', continueSession: false };
    return askForVotes(row);
  }

  // Vote count was just entered.
  if (state.step === 'awaiting_votes') {
    const voteCount = parseInt(latestInput, 10);
    if (!Number.isInteger(voteCount) || voteCount < 1 || voteCount > MAX_VOTES) {
      return { message: `Invalid number of votes. Dial again and enter a number from 1 to ${MAX_VOTES}.`, continueSession: false };
    }

    const row = await lookupActiveContestant(state.code);
    if (!row) {
      return { message: 'This nominee is no longer available. Please start over.', continueSession: false };
    }

    const unitPrice = row.event.unitPrice ?? 0;
    const totalAmount = unitPrice * voteCount;
    if (totalAmount <= 0) {
      return { message: 'This event does not have a valid vote price configured. Please contact support.', continueSession: false };
    }

    const net = momoNetworkFor(phoneNumber);
    return {
      message: `${votesLabel(voteCount)} for ${row.contestant.name}\nTotal: GHS ${totalAmount.toFixed(2)}\nPay with ${net.wallet} on this number.\n\n1. Confirm & Pay\n2. Cancel`,
      continueSession: true,
      nextState: { step: 'awaiting_confirm', code: state.code, voteCount },
    };
  }

  // The code Paystack texted the voter was just entered. The same charge is
  // also kept by phone number (see session-store.ts), so a voter whose session
  // dropped while reading the SMS can redial and land back here.
  if (state.step === 'awaiting_otp') {
    const net = momoNetworkFor(phoneNumber);
    const { step: _step, ...pending } = state;
    // Gives up on this charge: nothing was approved, so nothing is paid.
    const drop = () => discardPendingOtp(phoneNumber);
    const retry = async (message: string): Promise<UssdStepResult> => {
      const next: PendingOtp = { ...pending, attempts: pending.attempts + 1 };
      await updatePendingOtp(phoneNumber, next);
      return { message, continueSession: true, nextState: { step: 'awaiting_otp', ...next } };
    };
    const otp = latestInput.replace(/\s/g, '');
    if (!/^\d{4,8}$/.test(otp)) {
      if (state.attempts >= 1) {
        await drop();
        return { message: 'That code is not valid. Dial again to restart your vote.', continueSession: false };
      }
      return retry('Enter the code from the Paystack SMS (numbers only):');
    }
    const submitting = settle(submitMomoOtp(state.reference, otp));
    const settled = await withinDeadline(submitting, PAYSTACK_WAIT_MS);
    if (!settled) {
      // Paystack is slow to take the code: answer the gateway now and finish
      // when Paystack does. A refused code stays pending for a redial.
      void submitting.then((late) => finishLateOtp(late, state, phoneNumber, net.id));
      return {
        message: `Code sent to Paystack.\nApprove the ${net.wallet} prompt with your PIN when it pops up.\nNo prompt in 2 minutes? Dial ${USSD_SHORTCODE} to enter the code again.`,
        continueSession: false,
      };
    }
    if (!settled.ok) {
      // Left pending on purpose: the voter can redial and try the same code.
      console.error('USSD momo OTP submission failed:', settled.error?.message);
      logOtpAge(state, net.id, 'error', settled.error?.message);
      return { message: `Could not check the code right now. Dial ${USSD_SHORTCODE} again in a minute to enter it.`, continueSession: false };
    }
    const result = settled.value;
    logOtpAge(state, net.id, result.status, result.displayText);
    if (result.status === 'send_otp') {
      if (state.attempts >= 1) {
        await drop();
        return { message: 'That code was not accepted. Dial again to restart your vote.', continueSession: false };
      }
      return retry('That code was not accepted. Check the Paystack SMS and enter the code again:');
    }
    // Accepted (or refused outright): either way this code is spent.
    await clearPendingOtp(phoneNumber);
    return chargeOutcome(net, result.status, result.displayText, state.totalAmount, state.voteCount);
  }

  // Confirmation choice was just entered -- trigger the Mobile Money charge.
  const { code, voteCount } = state;

  if (latestInput !== '1') {
    return { message: 'Vote cancelled. You have not been charged.', continueSession: false };
  }

  const row = await lookupActiveContestant(code);
  if (!row) {
    return { message: 'This nominee is no longer available. Please start over.', continueSession: false };
  }

  const unitPrice = row.event.unitPrice ?? 0;
  const totalAmount = unitPrice * voteCount;
  if (totalAmount <= 0) {
    return { message: 'This event does not have a valid vote price configured. Please contact support.', continueSession: false };
  }

  // Guard against the USSD gateway re-delivering the same confirmation request
  // (common on network retries) triggering a second, duplicate MoMo charge.
  const lock = await guardTransaction(phoneNumber, 45);
  if (!lock.isAllowed) {
    return { message: 'A payment for this number is still being set up. Wait a minute, then dial again.', continueSession: false };
  }

  const net = momoNetworkFor(phoneNumber);
  const chargeEmail = `ussd-${phoneNumber.replace(/[^0-9]/g, '')}-${Date.now().toString(36)}@heravote.com`;
  const startedAt = Date.now();
  const charging = settle(
    initiateMomoCharge({
      email: chargeEmail,
      amountGhs: totalAmount,
      phone: phoneNumber,
      metadata: {
        contestantId: row.contestant.id,
        votes: voteCount,
        channel: 'USSD',
        phone: phoneNumber,
        nomineeName: row.contestant.name,
      },
    }),
  );
  const settled = await withinDeadline(charging, PAYSTACK_WAIT_MS);

  if (!settled) {
    // Paystack is still working on it: answer the gateway before it times
    // out, and pick the charge up when Paystack answers. If it wants an SMS
    // code, that's saved by phone number, so the voter's redial resumes it.
    void charging.then((late) =>
      finishLateCharge(late, { phoneNumber, network: net.id, startedAt, voteCount, totalAmount, nomineeName: row.contestant.name }),
    );
    return {
      message: `Your GHS ${totalAmount.toFixed(2)} payment is being set up.\nApprove the ${net.wallet} prompt with your PIN when it pops up.\nGot a Paystack SMS code instead? Dial ${USSD_SHORTCODE} to enter it.`,
      continueSession: false,
    };
  }

  logCharge(net.id, startedAt, false, settled.ok ? settled.value.status : 'error', settled.ok ? undefined : settled.error?.message);
  if (!settled.ok) {
    if (!isTimeout(settled.error)) await releaseTransactionLock(phoneNumber);
    console.error('USSD momo charge initiation failed:', settled.error?.message);
    return { message: `Could not reach ${net.wallet} right now. Dial again in a few minutes.`, continueSession: false };
  }
  const charge = settled.value;

  // Paystack wants the code it just texted the voter before it asks the
  // network to send the approval prompt: keep the session open for it.
  if (charge.status === 'send_otp') {
    const pending: PendingOtp = { reference: charge.reference, voteCount, totalAmount, attempts: 0, nomineeName: row.contestant.name, sentAt: Date.now() };
    await setPendingOtp(phoneNumber, pending);
    return {
      message: `Paystack has sent you a code by SMS.\nEnter it to get your ${net.wallet} prompt for GHS ${totalAmount.toFixed(2)}.\nScreen closed? Dial ${USSD_SHORTCODE} again to enter it.`,
      continueSession: true,
      nextState: { step: 'awaiting_otp', ...pending },
    };
  }

  return chargeOutcome(net, charge.status, charge.displayText, totalAmount, voteCount);
}

/**
 * A redial from a phone whose charge is still waiting for its Paystack code:
 * offer to enter it rather than start over. Null when nothing is pending.
 * Replying 0 is handled by the router (drops the charge, shows the menu).
 */
export async function resumePendingOtp(phoneNumber: string): Promise<UssdStepResult | null> {
  const pending = await getPendingOtp(phoneNumber);
  if (!pending) return null;
  const who = pending.nomineeName ? ` for ${pending.nomineeName}` : '';
  return {
    message: `Pending vote: ${votesLabel(pending.voteCount)}${who}\nGHS ${pending.totalAmount.toFixed(2)}\n\nEnter the Paystack SMS code:\n0. Cancel & start over`,
    continueSession: true,
    nextState: { step: 'awaiting_otp', ...pending, resumed: true },
  };
}

/**
 * One line per Paystack code submission, to learn how long a Mobile Money
 * code stays valid (Paystack doesn't document it, and test mode never asks
 * for one). Rejections whose age clusters above some point mark the expiry:
 *   pm2 logs | grep ussd-otp-age
 * outcome is Paystack's charge status ('send_otp' = code refused,
 * 'pay_offline'/'pending' = accepted) or 'error' when Paystack couldn't be
 * reached. Logs the network, never the phone number.
 */
export function logOtpAge(
  state: { reference: string; attempts: number; sentAt?: number; resumed?: boolean },
  network: string,
  outcome: string,
  reason?: string,
): void {
  const ageSec = state.sentAt ? Math.round((Date.now() - state.sentAt) / 1000) : null;
  console.info(`[ussd-otp-age] ${JSON.stringify({
    ageSec,
    network,
    outcome,
    attempt: state.attempts + 1,
    resumed: state.resumed === true,
    reason: reason ? String(reason).slice(0, 120) : undefined,
    reference: state.reference,
  })}`);
}

/**
 * One line per Mobile Money charge: how long Paystack took to answer, and
 * whether the USSD reply had to go out first (late). Tunes PAYSTACK_WAIT_MS:
 *   pm2 logs | grep ussd-charge
 */
export function logCharge(network: string, startedAt: number, late: boolean, outcome: string, reason?: string): void {
  console.info(`[ussd-charge] ${JSON.stringify({
    ms: Date.now() - startedAt,
    network,
    outcome,
    late,
    reason: reason ? String(reason).slice(0, 120) : undefined,
  })}`);
}

/**
 * Paystack answered a charge after the USSD reply had already gone out.
 * Declined: free the lock so the voter can try again. Wants an SMS code:
 * save it by phone so the voter's redial resumes this charge. Prompt sent:
 * nothing to do, the voter approves it on their phone.
 */
export async function finishLateCharge(
  late: Settled<{ reference: string; status: string; displayText?: string }>,
  ctx: { phoneNumber: string; network: string; startedAt: number; voteCount: number; totalAmount: number; nomineeName: string },
): Promise<void> {
  try {
    logCharge(ctx.network, ctx.startedAt, true, late.ok ? late.value.status : 'error', late.ok ? undefined : late.error?.message);
    if (!late.ok) {
      // A timeout may still have created a charge: let the lock run out on its own.
      if (!isTimeout(late.error)) await releaseTransactionLock(ctx.phoneNumber);
      console.error('USSD momo charge initiation failed (late):', late.error?.message);
      return;
    }
    if (late.value.status === 'send_otp') {
      await setPendingOtp(ctx.phoneNumber, {
        reference: late.value.reference,
        voteCount: ctx.voteCount,
        totalAmount: ctx.totalAmount,
        attempts: 0,
        nomineeName: ctx.nomineeName,
        sentAt: Date.now(),
      });
    }
  } catch (err: any) {
    console.error('USSD late charge handling failed:', err?.message);
  }
}

/**
 * Paystack answered a submitted code after the USSD reply had gone out.
 * Refused: count the attempt (or drop the charge after two) so a redial
 * resumes it. Accepted: the code is spent. Unreachable: leave it pending.
 */
export async function finishLateOtp(
  late: Settled<{ reference: string; status: string; displayText?: string }>,
  state: Extract<EventsVotingState, { step: 'awaiting_otp' }>,
  phoneNumber: string,
  network: string,
): Promise<void> {
  try {
    logOtpAge(state, network, late.ok ? late.value.status : 'error', late.ok ? late.value.displayText : late.error?.message);
    if (!late.ok) return;
    if (late.value.status === 'send_otp') {
      const { step: _step, resumed: _resumed, ...pending } = state;
      if (state.attempts >= 1) await discardPendingOtp(phoneNumber);
      else await updatePendingOtp(phoneNumber, { ...pending, attempts: state.attempts + 1 });
      return;
    }
    await clearPendingOtp(phoneNumber);
  } catch (err: any) {
    console.error('USSD late code handling failed:', err?.message);
  }
}

/** Drops a charge still waiting for its code (voter chose to start over). */
export async function discardPendingOtp(phoneNumber: string): Promise<void> {
  await clearPendingOtp(phoneNumber);
  await releaseTransactionLock(phoneNumber);
}

/**
 * What to tell the voter once a charge has moved past any code step. The
 * approval hint is per network: each wallet has its own approvals menu for
 * when the prompt doesn't pop up (see lib/momo-networks.ts).
 */
function chargeOutcome(net: MomoNetwork, status: string, displayText: string | undefined, totalAmount: number, voteCount: number): UssdStepResult {
  const amount = `GHS ${totalAmount.toFixed(2)}`;
  if (status === 'success') {
    return { message: `Payment of ${amount} received for ${votesLabel(voteCount)}. We will SMS you once your votes are counted.`, continueSession: false };
  }
  if (status === 'pay_offline' || status === 'pending' || status === 'ongoing') {
    return {
      message: `Approve the ${net.wallet} prompt with your PIN to pay ${amount} for ${votesLabel(voteCount)}.\n${net.noPromptUssd}\nWe will SMS you once your votes are counted.`,
      continueSession: false,
    };
  }
  return { message: displayText || `The ${net.wallet} payment could not be completed. You have not been charged. Please try again.`, continueSession: false };
}
