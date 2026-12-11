import Redis from 'ioredis';
import { logRedisErrors } from '#/server/redis-fast';

// Server-side USSD session memory. We cannot rely on the gateway's `text` field
// accumulating cleanly across steps -- Arkesel's actual behavior here has proven
// inconsistent with its own documentation (wrong response format, wrong request
// content-type, and unreliable step tracking all surfaced against the live
// simulator). Tracking exactly what step each sessionId is on ourselves removes
// that dependency entirely: each request only needs to supply *this step's* input,
// and we already know what to do with it.
const redis = logRedisErrors(new Redis(process.env.REDIS_URL || 'redis://localhost:6379'), 'USSD session store');

// USSD sessions are short-lived (gateways themselves typically time out a stalled
// session well under this); this is just a safety net against orphaned keys.
const SESSION_TTL_SECONDS = 180;

const keyFor = (sessionId: string) => `ussd:session:${sessionId}`;

export type EventsVotingState =
  | { step: 'awaiting_code' }
  // Several active nominees matched a 4-digit code; the voter picks one by number.
  | { step: 'awaiting_pick'; codes: string[] }
  | { step: 'awaiting_votes'; code: string }
  | { step: 'awaiting_confirm'; code: string; voteCount: number }
  // Paystack texted the voter a code; submitting it triggers the MoMo prompt.
  // sentAt (ms) and resumed only feed the [ussd-otp-age] log in events-voting.ts.
  | { step: 'awaiting_otp'; reference: string; voteCount: number; totalAmount: number; attempts: number; nomineeName?: string; sentAt?: number; resumed?: boolean };

export type ElectionInviteState = { step: 'awaiting_username' };

// Top-level session shape: which service (if any) has been selected from the
// main menu, plus that service's own step state. Adding a new service later
// (tickets buy/verify, data bundle) means adding one more variant here and one
// more case in router.ts -- see router.ts's comment for the full checklist.
export type UssdSessionState =
  | { service: 'main_menu' }
  | { service: 'events_voting'; state: EventsVotingState }
  | { service: 'election_invite'; state: ElectionInviteState };

export async function getUssdSession(sessionId: string): Promise<UssdSessionState | null> {
  const raw = await redis.get(keyFor(sessionId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as UssdSessionState;
  } catch {
    return null;
  }
}

export async function setUssdSession(sessionId: string, state: UssdSessionState): Promise<void> {
  await redis.set(keyFor(sessionId), JSON.stringify(state), 'EX', SESSION_TTL_SECONDS);
}

export async function clearUssdSession(sessionId: string): Promise<void> {
  await redis.del(keyFor(sessionId));
}

// A charge waiting for its Paystack SMS code, kept by phone number rather than
// session. Many phones end the USSD session when the voter opens the SMS app
// to read the code, and a redial gets a new sessionId; this lets that redial
// pick the same charge back up instead of starting (and charging) afresh.
export type PendingOtp = Omit<Extract<EventsVotingState, { step: 'awaiting_otp' }>, 'step'>;

export const PENDING_OTP_TTL_SECONDS = 300;

/** "0241234567", "+233241234567" and "233241234567" all map to one key. */
export function pendingOtpKey(phone: string): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  const msisdn = digits.startsWith('0') ? `233${digits.slice(1)}` : digits;
  return `ussd:pending-otp:${msisdn}`;
}

export async function getPendingOtp(phone: string): Promise<PendingOtp | null> {
  const raw = await redis.get(pendingOtpKey(phone));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PendingOtp;
  } catch {
    return null;
  }
}

export async function setPendingOtp(phone: string, pending: PendingOtp): Promise<void> {
  await redis.set(pendingOtpKey(phone), JSON.stringify(pending), 'EX', PENDING_OTP_TTL_SECONDS);
}

/** Records a wrong-code attempt without extending the expiry; no-op once expired. */
export async function updatePendingOtp(phone: string, pending: PendingOtp): Promise<void> {
  await redis.set(pendingOtpKey(phone), JSON.stringify(pending), 'KEEPTTL', 'XX');
}

export async function clearPendingOtp(phone: string): Promise<void> {
  await redis.del(pendingOtpKey(phone));
}
