import { DialogClose } from "./ui/dialog";
import DialLink from "./DialLink";
import { useState } from "react";
import { USSD_SHORTCODE, ussdCodeFor, ussdDialFor, type ModalNominee } from '#/lib/utils';
import { MOMO_NETWORKS, MOMO_NETWORK_LIST, type MomoProvider } from '#/lib/momo-networks';

export default function VoteUSSD({ nominee, onBack }: { nominee: ModalNominee | null; onBack: () => void }) {
  const [networkId, setNetworkId] = useState<MomoProvider>('mtn');
  const net = MOMO_NETWORKS[networkId];
  // A phone keypad can't type letters on a USSD screen: "A3243" is entered as 3243.
  const code = nominee?.code ? ussdCodeFor(nominee.code) : "----";
  // Mirrors the USSD screens in src/server/ussd/events-voting.ts.
  const steps = [
    `Dial ${USSD_SHORTCODE} and choose 1. Vote`,
    `Enter the nominee code${nominee?.name ? ` for ${nominee.name}` : ""}: ${code}`,
    "Enter the number of votes you want to cast",
    "Check the total and choose 1. Confirm & pay",
    "If Paystack texts you a code, enter it on the USSD screen",
    `Approve the ${net.wallet} prompt with your PIN (see below)`,
    "Wait for the SMS confirming your votes were counted",
  ];
  return (
    <div className="p-4 sm:p-6">
      <div className="space-y-4 sm:space-y-6">
        <div className="text-center">
          <div className="mb-3 sm:mb-4">
            <div className="inline-flex items-center gap-2 bg-purple-500/10 px-3 py-1.5 sm:px-4 sm:py-2 rounded-full border border-purple-500/20">
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="tabler-icon tabler-icon-phone w-3 h-3 sm:w-4 sm:h-4 text-purple-400"><path d="M5 4h4l2 5l-2.5 1.5a11 11 0 0 0 5 5l1.5 -2.5l5 2v4a2 2 0 0 1 -2 2a16 16 0 0 1 -15 -15a2 2 0 0 1 2 -2"></path></svg>
              <span className="text-xs sm:text-sm font-medium text-purple-400">USSD Instructions</span>
            </div>
          </div>
          <h2 className="text-xl sm:text-2xl font-bold text-white mb-2">Vote via USSD</h2>
          <p className="text-zinc-400 text-sm">Follow these simple steps to cast your vote</p>
        </div>
        <div className="bg-slate-600/10 p-3 sm:p-4 rounded-xl border border-slate-600/20">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between mb-3 gap-2">
            <span className="text-sm text-zinc-400">Nominee Code</span>
            <div className="flex items-center gap-2">
              <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="tabler-icon tabler-icon-qrcode w-4 h-4 text-purple-400"><path d="M4 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4"></path><path d="M7 17l0 .01"></path><path d="M14 5a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4"></path><path d="M7 7l0 .01"></path><path d="M4 15a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v4a1 1 0 0 1 -1 1h-4a1 1 0 0 1 -1 -1l0 -4"></path><path d="M17 7l0 .01"></path><path d="M14 14l3 0"></path><path d="M20 14l0 .01"></path><path d="M14 14l0 3"></path><path d="M14 20l3 0"></path><path d="M17 17l3 0"></path><path d="M20 17l0 3"></path></svg>
              <span className="text-sm text-purple-400">Required</span>
            </div>
          </div>
          <div className="bg-slate-800/30 p-3 rounded-lg">
            {nominee?.name && <p className="mb-1 text-sm sm:text-base font-semibold text-zinc-200 wrap-break-word">{nominee.name}</p>}
            <span className="text-xl sm:text-2xl font-bold text-white tracking-wider break-all">{nominee?.code ?? "----"}</span>
          </div>
        </div>
        <div className="bg-purple-500/10 p-3 sm:p-4 rounded-xl border border-purple-500/20">
          <div className="flex items-center gap-3 mb-3">
            <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="tabler-icon tabler-icon-phone w-4 h-4 sm:w-5 sm:h-5 text-purple-400"><path d="M5 4h4l2 5l-2.5 1.5a11 11 0 0 0 5 5l1.5 -2.5l5 2v4a2 2 0 0 1 -2 2a16 16 0 0 1 -15 -15a2 2 0 0 1 2 -2"></path></svg>
            <span className="text-sm font-medium text-purple-400">Dial this code</span>
          </div>
          <div className="bg-slate-800/30 p-3 rounded-lg flex items-center justify-between gap-3">
            <DialLink dial={USSD_SHORTCODE} className="text-xl sm:text-2xl font-bold text-white tracking-wider no-underline" />
            <span className="sm:hidden text-xs font-medium text-purple-300">Tap to dial</span>
          </div>
        </div>
        <div className="space-y-3 sm:space-y-4" data-ussd-steps>
          <span className="text-sm font-medium mb-3 text-white">Step-by-step instructions:</span>
          <ol className="space-y-2 sm:space-y-3">
            {steps.map((text, i) => (
              <li key={i} className="flex items-start gap-3 text-zinc-300">
                <div className="w-6 h-6 flex items-center justify-center bg-purple-500/20 rounded-full text-xs font-bold text-purple-400 border border-purple-500/30 shrink-0 mt-0.5">{i + 1}</div>
                <span className="text-sm wrap-break-word">{text}</span>
              </li>
            ))}
          </ol>
        </div>
        {/* How to approve the payment differs per network: pick yours. */}
        <div className="rounded-xl border border-slate-600/20 bg-slate-600/10 p-3 sm:p-4" data-momo-approval>
          <p className="text-sm font-medium text-white">Approving the payment</p>
          <div role="tablist" aria-label="Mobile Money network" className="mt-3 grid grid-cols-3 gap-1 rounded-lg bg-slate-800/40 p-1">
            {MOMO_NETWORK_LIST.map((n) => (
              <button
                key={n.id}
                type="button"
                role="tab"
                aria-selected={n.id === net.id}
                data-network={n.id}
                onClick={() => setNetworkId(n.id)}
                className={`rounded-md px-2 py-1.5 text-xs font-semibold transition-colors ${n.id === net.id ? 'bg-purple-600 text-white shadow' : 'text-zinc-400 hover:text-white'}`}
              >
                {n.network}
              </button>
            ))}
          </div>
          <div role="tabpanel" className="mt-3 space-y-2 text-sm text-zinc-300" data-network-panel={net.id}>
            <p className="text-xs text-zinc-500">{net.wallet} numbers start with {net.prefixes}.</p>
            <p>Paystack may first text you a code. If it does, enter it on the USSD screen to get the {net.wallet} prompt. If the screen closes while you read the SMS, dial {USSD_SHORTCODE} again within 5 minutes to enter it.</p>
            <p>A payment prompt from {net.wallet} pops up on your phone. Enter your PIN to approve it.</p>
            <div className="rounded-lg bg-slate-800/30 p-3">
              <p className="text-xs font-semibold uppercase tracking-wider text-purple-300">No prompt?</p>
              <ol className="mt-2 list-decimal space-y-1 pl-5 marker:text-purple-400">
                {net.noPromptSteps.map((step, i) => (
                  <li key={i}>{i === 0 ? <>Dial <DialLink dial={net.walletDial} className="font-mono font-bold text-white" /></> : step}</li>
                ))}
              </ol>
            </div>
          </div>
        </div>
        {/* Alternative: one dial straight to this nominee's vote count. */}
        <div className="rounded-xl border border-dashed border-purple-500/30 bg-purple-500/5 p-3 sm:p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-purple-300">Faster alternative</p>
          <p className="mt-1 text-sm text-zinc-300">
            Dial <DialLink dial={ussdDialFor(nominee?.code)} className="font-mono font-bold text-white break-all" /> to skip the menu and go straight to entering your votes for {nominee?.name ?? 'this nominee'}.
          </p>
          <DialLink
            dial={ussdDialFor(nominee?.code)}
            className="sm:hidden mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-linear-to-r from-purple-800 to-purple-900 px-4 py-3 text-sm font-semibold text-white no-underline shadow-lg active:from-purple-900 active:to-purple-950"
          >
            Tap to dial {ussdDialFor(nominee?.code)}
          </DialLink>
        </div>
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          <button
            className="w-full sm:flex-1 px-4 py-3 bg-slate-600/10 text-white rounded-xl hover:bg-slate-600/20 transition-colors text-sm font-medium border border-slate-600/20 order-2 sm:order-1"
            onClick={onBack}
          >
            Back
          </button>
          <DialogClose asChild>
            <button className="w-full sm:flex-1 px-4 py-3 bg-linear-to-r from-purple-800 to-purple-900 text-white rounded-xl hover:from-purple-900 hover:to-purple-950 transition-all duration-300 text-sm font-medium shadow-lg order-1 sm:order-2">Got it!</button>
          </DialogClose>
        </div>
        <div className="text-center pt-2 pb-2">
          <p className="text-xs text-zinc-600">Need help? Contact support for assistance</p>
        </div>
      </div>
    </div>
  )
}
