// Ghana Mobile Money networks: which one a number is on, and how a voter
// approves a payment on it. Shared by the USSD voting flow (server) and the
// "Vote via USSD" instructions (web), so both always say the same thing.
// No server imports here -- this file ships to the browser.

export type MomoProvider = 'mtn' | 'vod' | 'atl';

/** Maps a Ghanaian MSISDN prefix to the mobile network operator code Paystack expects. */
export function detectGhMomoProvider(phone: string): MomoProvider {
  const local = phone.replace('+233', '0').replace('233', '0');
  if (/^0(24|25|53|54|55|59)/.test(local)) return 'mtn';
  if (/^0(20|50)/.test(local)) return 'vod'; // Vodafone/Telecel
  if (/^0(26|27|56|57)/.test(local)) return 'atl'; // AirtelTigo
  return 'mtn';
}

export type MomoNetwork = {
  id: MomoProvider;
  /** Network name as voters know it. */
  network: string;
  /** The wallet's name, as used in "approve the ___ prompt". */
  wallet: string;
  /** Number prefixes on this network, for the web instructions. */
  prefixes: string;
  /** Paystack texts a code first, which unlocks the approval prompt. */
  smsCodeFirst: boolean;
  /** The wallet's own USSD menu. */
  walletDial: string;
  /** Short USSD-screen hint for when the approval prompt doesn't show. */
  noPromptUssd: string;
  /** Full steps for approving from the wallet menu, for the web instructions. */
  noPromptSteps: string[];
};

// MTN's approvals path is MTN's published one (*170# > 6 My Wallet > 3 My
// Approvals). Menu numbers can shift between SIM menu versions, so the web
// copy names each option as well as its number.
export const MOMO_NETWORKS: Record<MomoProvider, MomoNetwork> = {
  mtn: {
    id: 'mtn',
    network: 'MTN',
    wallet: 'MTN MoMo',
    prefixes: '024, 025, 053, 054, 055, 059',
    smsCodeFirst: false,
    walletDial: '*170#',
    noPromptUssd: 'No prompt? Dial *170#, 6 My Wallet, 3 My Approvals',
    noPromptSteps: [
      'Dial *170#',
      'Choose 6, My Wallet',
      'Choose 3, My Approvals',
      'Enter your MoMo PIN, pick the Heravote payment and approve it',
    ],
  },
  vod: {
    id: 'vod',
    network: 'Telecel',
    wallet: 'Telecel Cash',
    prefixes: '020, 050',
    smsCodeFirst: true,
    walletDial: '*110#',
    noPromptUssd: 'No prompt? Dial *110# for pending approvals',
    noPromptSteps: [
      'Dial *110#',
      'Open the pending approvals option on the menu',
      'Enter your Telecel Cash PIN and approve the Heravote payment',
    ],
  },
  atl: {
    id: 'atl',
    network: 'AirtelTigo',
    wallet: 'AT Money',
    prefixes: '026, 027, 056, 057',
    smsCodeFirst: false,
    walletDial: '*110#',
    noPromptUssd: 'No prompt? Dial *110# for pending approvals',
    noPromptSteps: [
      'Dial *110#',
      'Open the pending approvals option on the menu',
      'Enter your AT Money PIN and approve the Heravote payment',
    ],
  },
};

export const MOMO_NETWORK_LIST: MomoNetwork[] = [MOMO_NETWORKS.mtn, MOMO_NETWORKS.vod, MOMO_NETWORKS.atl];

export function momoNetworkFor(phone: string): MomoNetwork {
  return MOMO_NETWORKS[detectGhMomoProvider(phone)];
}

/** "1 vote" / "5 votes". */
export function votesLabel(count: number): string {
  return `${count} ${count === 1 ? 'vote' : 'votes'}`;
}

/** Most gateways cut a USSD screen off past this many characters. */
export const USSD_SCREEN_LIMIT = 182;
