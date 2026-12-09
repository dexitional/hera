import { Lock } from 'lucide-react'

/** Shown on public event, category and nominee pages when the organiser has closed voting. */
export default function VotingClosedNotice({ className = '' }: { className?: string }) {
  return (
    <div role="status" className={`flex items-start gap-3 rounded-2xl border border-slate-500/30 bg-slate-500/10 px-4 py-3.5 text-sm ${className}`}>
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-500/20 text-slate-300">
        <Lock className="h-4 w-4" />
      </span>
      <span>
        <span className="block font-semibold text-slate-100">Voting closed</span>
        <span className="block text-slate-400">Voting for this event has closed. You can still view the nominees.</span>
      </span>
    </div>
  )
}

/** The greyed, disabled "Vote closed" stand-in for a "Vote now" button. */
export function VotingClosedButton({ className = '' }: { className?: string }) {
  return (
    <button
      type="button"
      disabled
      aria-disabled="true"
      className={`flex items-center justify-center gap-2 rounded-lg border border-slate-600/40 bg-slate-700/40 px-4 py-3 text-sm font-bold text-slate-400 cursor-not-allowed ${className}`}
    >
      <Lock className="h-4 w-4" />
      Vote closed
    </button>
  )
}
