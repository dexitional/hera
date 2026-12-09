import { and, eq, or, sql } from 'drizzle-orm';
import { db } from '../../db';
import { elections, voters } from '../../db/schema';
import { addCountryCode, addZeroPrefix, stripCountryCode } from '../../lib/utils';
import type { ElectionInviteState } from './session-store';
import { revealToken } from '../voter-token';
import { electionPhase } from '../../lib/election-phase';

export type UssdStepResult = {
  message: string;
  continueSession: boolean;
  nextState?: ElectionInviteState;
};

// Reached via the main menu's option 2. Looks a voter up by username + the
// phone number the USSD session itself is running on (no password/OTP step --
// the phone number IS the credential here, matching how a voter would already
// be registered), and returns their invite code unless their election has
// closed. "Closed" is the same rule the web login and ballot use
// (lib/election-phase.ts); a code given out before voting opens says when it
// does. Username is only unique per-election (see schema.ts), so a
// phone+username pair can match more than one election; we use the first one
// that hasn't closed and that they haven't voted in.
export async function handleElectionInviteStep(params: {
  state: ElectionInviteState | null;
  latestInput: string;
  phoneNumber: string;
}): Promise<UssdStepResult> {
  const { state, latestInput, phoneNumber } = params;

  // Entry into this service (just selected "2" from the main menu).
  if (!state) {
    return {
      message: 'Enter your voter username:',
      continueSession: true,
      nextState: { step: 'awaiting_username' },
    };
  }

  // Username was just entered.
  const username = latestInput.trim();
  if (!username) {
    return { message: 'Invalid username. Please dial the shortcode again and try once more.', continueSession: false };
  }

  const cleanUsername = username.toLowerCase().replace(/\s+/g, '');
  const phoneWithCode = addCountryCode(phoneNumber);
  const phoneWithoutCode = stripCountryCode(phoneNumber);
  const phoneWithZero = addZeroPrefix(phoneNumber);

  const matches = await db
    .select({ voter: voters, election: elections })
    .from(voters)
    .innerJoin(elections, eq(voters.electionId, elections.id))
    .where(
      and(
        eq(sql`LOWER(REPLACE(${voters.username}, ' ', ''))`, cleanUsername),
        or(eq(voters.phoneNumber, phoneWithCode), eq(voters.phoneNumber, phoneWithoutCode), eq(voters.phoneNumber, phoneWithZero)),
      ),
    );

  if (matches.length === 0) {
    return {
      message: 'No voter record was found for this username and phone number. Please contact your election administrator.',
      continueSession: false,
    };
  }

  const now = new Date();
  const notClosed = matches.filter((m) => electionPhase(m.election, now) !== 'closed');
  if (notClosed.length === 0) {
    return {
      message: 'Your election has ended. Please contact your election administrator.',
      continueSession: false,
    };
  }

  const match = notClosed.find((m) => !m.voter.hasVoted);
  if (!match) {
    return {
      message: 'Your vote is already registered. Please contact your election administrator.',
      continueSession: false,
    };
  }

  const phase = electionPhase(match.election, now);
  // Disabled by a super admin: no code, since the voter can't use it.
  if (phase === 'suspended') {
    return {
      message: `Voting for ${match.election.title} has been suspended. Please contact your election administrator.`,
      continueSession: false,
    };
  }
  const opens = match.election.startAt
    ? match.election.startAt.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Accra' })
    : null;
  const when = phase === 'upcoming' && opens ? ` Voting opens ${opens}.` : phase === 'waiting' ? ' Voting has not been opened yet.' : '';
  return {
    message: `Your invite code for ${match.election.title} is: ${revealToken(match.voter)}.${when}`,
    continueSession: false,
  };
}
