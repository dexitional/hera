// Initiates a Mobile Money charge via Paystack's Charge API. This is an offline
// payment method -- Paystack prompts the customer to approve on their phone, and
// the final success/failure only arrives later via the charge.success webhook
// (see src/routes/api/webhooks.paystack.ts). This module intentionally has no
// createServerFn exports mixed in -- see paystack-credit.ts for why that matters.

import { paystackSplit } from '#/lib/paystack-split';

export type MomoProvider = 'mtn' | 'atl' | 'vod';

/** Maps a Ghanaian MSISDN prefix to the mobile network operator code Paystack expects. */
export function detectGhMomoProvider(phone: string): MomoProvider {
  const local = phone.replace('+233', '0').replace('233', '0');
  if (/^0(24|25|53|54|55|59)/.test(local)) return 'mtn';
  if (/^0(20|50)/.test(local)) return 'vod'; // Vodafone/Telecel
  if (/^0(26|27|56|57)/.test(local)) return 'atl'; // AirtelTigo
  return 'mtn';
}

export type InitiateMomoChargeParams = {
  email: string;
  amountGhs: number;
  phone: string;
  currency?: 'GHS';
  metadata?: Record<string, any>;
};

export type InitiateMomoChargeResult = {
  reference: string;
  status: string; // e.g. 'pay_offline', 'send_otp', 'success'
  displayText?: string;
};

export async function initiateMomoCharge(params: InitiateMomoChargeParams): Promise<InitiateMomoChargeResult> {
  const { email, amountGhs, phone, currency = 'GHS', metadata } = params;
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) {
    throw new Error('Card/mobile money payments are not configured for this platform yet.');
  }

  const provider = detectGhMomoProvider(phone);

  const response = await fetch('https://api.paystack.co/charge', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${secretKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      email,
      amount: Math.round(amountGhs * 100),
      currency,
      mobile_money: { phone, provider },
      metadata,
      ...paystackSplit(process.env.PAYSTACK_SUBACCOUNT || process.env.VITE_PAYSTACK_SUBACCOUNT),
    }),
  });

  const result: any = await response.json();
  if (!response.ok || !result?.status) {
    // Paystack's top-level `message` is often just a generic wrapper (e.g.
    // "Charge attempted"); the actual decline reason (e.g. "Declined. Please
    // use the test mobile money number since you are doing a test
    // transaction.") lives nested under data.message when present.
    const reason = result?.data?.message || result?.message || 'Failed to initiate mobile money charge.';
    throw new Error(reason);
  }

  if (result.data?.status === 'failed') {
    throw new Error(result.data?.message || result.data?.gateway_response || 'The mobile money charge was declined.');
  }

  return {
    reference: result.data.reference,
    status: result.data.status,
    displayText: result.data.display_text,
  };
}

/**
 * Some mobile money charges (typically MTN numbers Paystack hasn't verified
 * yet) come back as `send_otp`: Paystack texts the customer a code, and only
 * after that code is submitted here does the network send the approval
 * prompt. Returns the charge's new status ('pay_offline' / 'pending' means
 * the prompt is on its way; 'send_otp' again means the code was wrong).
 */
export async function submitMomoOtp(reference: string, otp: string): Promise<InitiateMomoChargeResult> {
  const secretKey = process.env.PAYSTACK_SECRET_KEY;
  if (!secretKey) throw new Error('Card/mobile money payments are not configured for this platform yet.');
  const response = await fetch('https://api.paystack.co/charge/submit_otp', {
    method: 'POST',
    headers: { Authorization: `Bearer ${secretKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ otp, reference }),
  });
  const result: any = await response.json().catch(() => null);
  const status = result?.data?.status;
  if (!status) {
    // Paystack answers a wrong code with an error status but no data.status.
    const reason = result?.data?.message || result?.message || 'Could not verify the code.';
    return { reference, status: /otp|code|token/i.test(reason) ? 'send_otp' : 'failed', displayText: reason };
  }
  return { reference, status, displayText: result.data.display_text || result.data.message };
}
