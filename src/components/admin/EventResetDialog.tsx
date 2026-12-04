import { useState } from 'react'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Loader2, RotateCcw, X } from 'lucide-react'
import { confirmsTitle, lockedParts, nothingSelected, RESET_LABELS, withImpliedParts, type ResetPart, type ResetSelection } from '#/lib/event-reset'
import { getEventResetSummaryFn, resetEventFn } from '#/server/event-reset'

const n = (v: number) => v.toLocaleString()

/**
 * Super admins: wipe chosen parts of an event. Shows what each part would
 * delete and needs the event title typed to confirm. Permanent.
 */
export function EventResetDialog({ eventId, open, onClose }: { eventId: string; open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient()
  const { data: summary, isLoading, refetch } = useQuery({
    queryKey: ['event-reset-summary', eventId],
    queryFn: () => getEventResetSummaryFn({ data: { eventId } } as any),
    enabled: open,
    staleTime: 0,
  })
  const [picked, setPicked] = useState<Partial<ResetSelection>>({})
  const [typed, setTyped] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<Record<ResetPart, number> | null>(null)

  const sel = withImpliedParts(picked)
  const locked = lockedParts(sel)
  const close = () => { setPicked({}); setTyped(''); setError(null); setDone(null); onClose() }

  const blockedByPayouts = Boolean(summary && summary.activeWithdrawals > 0 && sel.transactions)
  const canReset = summary && !nothingSelected(sel) && confirmsTitle(typed, summary.title) && !blockedByPayouts && !busy

  const run = async () => {
    setBusy(true); setError(null)
    try {
      const result: any = await resetEventFn({ data: { eventId, parts: sel, confirm: typed } } as any)
      setDone(result.removed)
      // Everything that shows this event's figures.
      for (const key of ['event-overview', 'contestants-admin', 'categories-admin', 'transactions-admin', 'event-final-results', 'event-telemetry']) {
        queryClient.invalidateQueries({ queryKey: [key] })
      }
      refetch()
    } catch (e: any) {
      setError(e?.message ?? 'Could not reset the event.')
    } finally {
      setBusy(false)
    }
  }

  const rows: { part: ResetPart; detail: string; hidden?: boolean }[] = summary
    ? [
        { part: 'transactions', detail: `${n(summary.transactions)} records · ${n(summary.paidVotes)} paid votes · GH₵${summary.paidAmount.toLocaleString(undefined, { minimumFractionDigits: 2 })} collected` },
        { part: 'nominees', detail: `${n(summary.nominees)} nominees, with their portal access and their own chat posts` },
        { part: 'categories', detail: `${n(summary.categories)} categories`, hidden: !summary.withCategories },
        { part: 'chat', detail: `${n(summary.chatMessages)} messages` },
      ]
    : []

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && close()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100vw-32px)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-red-900/50 bg-[#0b1420] p-5 shadow-2xl focus:outline-none">
          <div className="flex items-start justify-between gap-3">
            <div>
              <DialogPrimitive.Title className="flex items-center gap-2 text-sm font-bold text-white">
                <RotateCcw className="h-4 w-4 text-red-400" /> Reset event data
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-1 text-xs text-zinc-400">
                Permanently deletes what you choose. The event, its settings and its payout ledger are kept.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close aria-label="Close" className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"><X className="h-4 w-4" /></DialogPrimitive.Close>
          </div>

          {done ? (
            <div className="mt-5 space-y-3 text-center text-xs text-zinc-300">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
              <p className="text-sm font-semibold text-white">Event reset.</p>
              <p>
                Removed {n(done.transactions)} vote records, {n(done.nominees)} nominees, {n(done.categories)} categories and {n(done.chat)} chat messages.
              </p>
              <button type="button" onClick={close} className="rounded-md bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500">Done</button>
            </div>
          ) : isLoading || !summary ? (
            <div className="flex justify-center py-10"><Loader2 className="h-6 w-6 animate-spin text-zinc-500" /></div>
          ) : (
            <div className="mt-4 space-y-4 text-xs">
              <div className="space-y-2">
                {rows.filter((r) => !r.hidden).map((r) => {
                  const isLocked = locked.has(r.part)
                  return (
                    <label key={r.part} className={`flex cursor-pointer items-start gap-3 rounded-lg border p-3 ${sel[r.part] ? 'border-red-500/50 bg-red-950/20' : 'border-zinc-800'} ${isLocked ? 'cursor-not-allowed' : ''}`}>
                      <input
                        type="checkbox"
                        checked={sel[r.part]}
                        disabled={isLocked || busy}
                        onChange={(e) => setPicked((p) => ({ ...p, [r.part]: e.target.checked }))}
                        className="mt-0.5 accent-red-500"
                      />
                      <span>
                        <span className="block font-semibold text-white">{RESET_LABELS[r.part]}{isLocked && <span className="ml-1.5 font-normal text-zinc-500">(included)</span>}</span>
                        <span className="block text-zinc-400">{r.detail}</span>
                      </span>
                    </label>
                  )
                })}
              </div>

              {blockedByPayouts && (
                <p className="flex gap-2 rounded-lg border border-amber-700/40 bg-amber-950/20 p-3 text-amber-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  This event has {summary.activeWithdrawals} recorded payout{summary.activeWithdrawals === 1 ? '' : 's'}. Void them on the Revenue page before wiping payment records.
                </p>
              )}
              {sel.transactions && summary.paidTransactions > 0 && !blockedByPayouts && (
                <p className="flex gap-2 rounded-lg border border-red-900/40 bg-red-950/20 p-3 text-red-300">
                  <AlertTriangle className="h-4 w-4 shrink-0" />
                  This removes {n(summary.paidTransactions)} real payments from results, revenue and exports. The money itself stays in Paystack.
                </p>
              )}

              <div className="space-y-1.5">
                <label htmlFor="reset-confirm" className="block text-zinc-400">Type <b className="text-white">{summary.title}</b> to confirm</label>
                <input
                  id="reset-confirm"
                  autoComplete="off"
                  value={typed}
                  disabled={busy}
                  onChange={(e) => setTyped(e.target.value)}
                  className="w-full rounded-md border border-zinc-700 bg-[#0a192a]/50 px-3 py-2 text-sm text-white focus:outline-none focus:ring-2 focus:ring-red-500"
                />
              </div>

              {error && <div className="rounded-lg border border-red-900/40 bg-red-950/20 px-3 py-2 text-red-400">{error}</div>}

              <div className="flex justify-end gap-2">
                <button type="button" onClick={close} className="rounded-md px-4 py-2 font-medium text-zinc-400 hover:text-white">Cancel</button>
                <button type="button" disabled={!canReset} onClick={run} className="inline-flex items-center gap-1.5 rounded-md bg-red-600 px-4 py-2 font-semibold text-white hover:bg-red-500 disabled:opacity-40">
                  {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Reset permanently
                </button>
              </div>
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
