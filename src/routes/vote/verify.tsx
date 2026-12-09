import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2, MessageSquareText, ReceiptText, RotateCcw, Search, XCircle } from "lucide-react";
import moment from "moment";
import { verifyVoteReferenceFn } from "#/server/vote-check";
import type { VoteCheck } from "#/server/vote-verify";

export const Route = createFileRoute("/vote/verify")({
  // A numeric transaction id arrives parsed as a number.
  validateSearch: (s: Record<string, unknown>): { ref?: string } =>
    (typeof s.ref === "string" && s.ref) || typeof s.ref === "number" ? { ref: String(s.ref).slice(0, 100) } : {},
  head: () => ({
    meta: [
      { title: "Verify Your Vote | Heravote" },
      { name: "description", content: "Check that your paid vote was recorded, using the payment reference on your receipt." },
    ],
  }),
  component: VerifyVote,
});

function VerifyVote() {
  const { ref } = Route.useSearch();
  const [reference, setReference] = useState(ref ?? "");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<VoteCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const autoRan = useRef(false);

  const check = async (value = reference) => {
    if (!value.trim() || busy) return;
    setBusy(true); setError(null); setResult(null);
    try {
      setResult((await verifyVoteReferenceFn({ data: { reference: value } } as any)) as VoteCheck);
    } catch (e: any) {
      setError(e?.message || "We couldn't check that reference. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  // A link with ?ref= (e.g. from the vote screen) checks straight away.
  useEffect(() => {
    if (ref && !autoRan.current) { autoRan.current = true; void check(ref); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref]);

  return (
    <div className="min-h-screen bg-[#0d1f36] text-white antialiased">
      <main className="mx-auto w-full max-w-2xl px-4 pb-24 pt-8 sm:px-6 sm:pt-16">
        <div className="mb-8">
          <span className="inline-flex items-center gap-2 rounded-full border border-purple-500/20 bg-purple-500/10 px-3 py-1.5 text-xs font-medium text-purple-300">
            <ReceiptText className="h-3.5 w-3.5" /> Vote receipt check
          </span>
          <h1 className="mt-4 text-3xl font-extrabold tracking-tight sm:text-4xl">Verify your vote</h1>
          <p className="mt-2 text-zinc-300">
            Paid for votes but not sure they counted? Enter the payment reference from your Paystack receipt, SMS or email.
            If the payment went through and the votes are missing, we'll add them now and text you a receipt.
          </p>
        </div>

        <form
          onSubmit={(e) => { e.preventDefault(); void check(); }}
          className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 sm:p-5"
        >
          <label htmlFor="pay-ref" className="text-sm font-medium text-white">Payment reference</label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row">
            <input
              id="pay-ref"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="e.g. T123456789012345"
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-xl border border-slate-600/30 bg-slate-800/40 px-3 py-3 font-mono text-base text-white placeholder:text-zinc-600 focus:border-purple-500/50 focus:outline-none"
            />
            <button
              type="submit"
              disabled={busy || !reference.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-purple-600 px-5 py-3 text-sm font-semibold text-white hover:bg-purple-500 disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />} {busy ? "Checking…" : "Verify vote"}
            </button>
          </div>
          <p className="mt-2 text-xs text-zinc-500">It's on the success screen after you vote, and on the receipt Paystack or your mobile money provider sends.</p>
        </form>

        <div aria-live="polite" className="mt-6">
          {error && <Notice tone="rose" icon={AlertTriangle} title="Couldn't check this reference">{error}</Notice>}
          {result && <Outcome result={result} onRetry={() => check()} />}
        </div>
      </main>
    </div>
  );
}

function Outcome({ result: r, onRetry }: { result: VoteCheck; onRetry: () => void }) {
  if (r.status === "recorded") {
    return (
      <Notice tone="emerald" icon={CheckCircle2} title="Your vote was recorded successfully">
        <Details r={r} />
        <p className="mt-3 text-sm text-zinc-300">Nothing more to do. Thank you for voting!</p>
      </Notice>
    );
  }
  if (r.status === "credited") {
    return (
      <Notice tone="emerald" icon={CheckCircle2} title="Done: your vote has now been recorded">
        <p className="text-sm text-zinc-300">Your payment had gone through but the votes hadn't been added. They are counted now.</p>
        <Details r={r} />
        <p className="mt-3 flex items-start gap-2 text-sm text-zinc-300">
          <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
          {r.smsSentTo ? <>We've sent an SMS receipt to {r.smsSentTo}.</> : <>We couldn't send an SMS receipt, but your votes are recorded. Keep this reference as your receipt.</>}
        </p>
      </Notice>
    );
  }
  if (r.status === "refunded") {
    return (
      <Notice tone="amber" icon={AlertTriangle} title="This payment was refunded">
        <p className="text-sm text-zinc-300">The payment was reversed{r.reason ? ` (${r.reason})` : ""}, so these votes no longer count.</p>
        <Details r={r} />
      </Notice>
    );
  }
  if (r.status === "held") {
    return (
      <Notice tone="amber" icon={AlertTriangle} title="Payment received, votes not counted">
        <p className="text-sm text-zinc-300">
          We have your payment, but the votes weren't counted ({r.reason.toLowerCase()}). It's recorded for the organiser, who can count it or refund it. Contact them with this reference.
        </p>
        <Details r={r} />
      </Notice>
    );
  }
  if (r.status === "not_paid") {
    const label = r.paystackStatus === "abandoned" ? "wasn't completed" : r.paystackStatus === "failed" ? "failed" : r.paystackStatus === "ongoing" || r.paystackStatus === "pending" || r.paystackStatus === "processing" ? "is still being processed" : `has status "${r.paystackStatus}"`;
    const pending = /ongoing|pending|processing|queued/.test(r.paystackStatus);
    return (
      <Notice tone="amber" icon={AlertTriangle} title={`This payment ${label}`}>
        <p className="text-sm text-zinc-300">
          {pending
            ? "Approve the payment on your phone if you haven't yet, then check again in a minute."
            : "No money was taken for it, so no vote was recorded. You can vote again from the nominee's page."}
        </p>
        <p className="mt-2 font-mono text-xs text-zinc-500">Ref: {r.reference}</p>
        {pending && (
          <button type="button" onClick={onRetry} className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-white/10">
            <RotateCcw className="h-3.5 w-3.5" /> Check again
          </button>
        )}
      </Notice>
    );
  }
  if (r.status === "not_found") {
    return (
      <Notice tone="rose" icon={XCircle} title="We couldn't find that payment">
        <p className="text-sm text-zinc-300">
          Check the reference and try again: copy it exactly as it appears on your receipt. If you paid by USSD, wait a few minutes for the payment to settle.
          Still stuck? <Link to="/contact" className="font-semibold text-purple-300 hover:text-purple-200">Contact support</Link>.
        </p>
      </Notice>
    );
  }
  return (
    <Notice tone="amber" icon={AlertTriangle} title="We couldn't add this vote automatically">
      <p className="text-sm text-zinc-300">{r.reason}</p>
      <p className="mt-2 font-mono text-xs text-zinc-500">Ref: {r.reference}</p>
      <Link to="/contact" className="mt-3 inline-block text-sm font-semibold text-purple-300 hover:text-purple-200">Contact support</Link>
    </Notice>
  );
}

function Details({ r }: { r: { votes: number; amount: number; nominee: string; category: string | null; event: string; at: string; reference: string; phone: string } }) {
  const rows: [string, string][] = [
    ["Nominee", r.nominee],
    ...(r.category ? [["Category", r.category] as [string, string]] : []),
    ["Event", r.event],
    ["Votes", r.votes.toLocaleString("en-GH")],
    ["Amount", `GH₵ ${r.amount.toFixed(2)}`],
    ["Recorded", moment.utc(r.at).format("D MMM YYYY, HH:mm [GMT]")],
    ...(r.phone ? [["Phone", r.phone] as [string, string]] : []),
    ["Reference", r.reference],
  ];
  return (
    <dl className="mt-3 divide-y divide-white/5 rounded-xl border border-white/10 bg-black/20 text-sm">
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-start justify-between gap-4 px-3 py-2">
          <dt className="text-zinc-400">{k}</dt>
          <dd className={`text-right font-medium text-white wrap-break-word ${k === "Reference" ? "font-mono text-xs" : ""}`}>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

const TONES = {
  emerald: "border-emerald-500/25 bg-emerald-500/[0.07] text-emerald-300",
  amber: "border-amber-500/25 bg-amber-500/[0.07] text-amber-300",
  rose: "border-rose-500/25 bg-rose-500/[0.07] text-rose-300",
} as const;

function Notice({ tone, icon: Icon, title, children }: { tone: keyof typeof TONES; icon: React.ComponentType<{ className?: string }>; title: string; children: React.ReactNode }) {
  return (
    <section className={`rounded-2xl border p-4 sm:p-5 ${TONES[tone]}`}>
      <h2 className="flex items-center gap-2 text-base font-bold"><Icon className="h-5 w-5 shrink-0" /> {title}</h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}
