import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRightLeft, Ban, CheckCircle2, Loader2, Search, UserRound, X } from 'lucide-react'
import { getEventOwnerFn, transferEventFn } from '#/server/event-transfer'
import { getAllUsersFn } from '#/server/tenant-admin-users'

type Candidate = { id: string; name: string; email: string; role: string; banned: boolean | null }

/** Super admins: who owns this event, and a button to hand it to another account. */
export function EventOwnerPanel({ eventId, eventTitle }: { eventId: string; eventTitle: string }) {
  const [open, setOpen] = useState(false)
  const { data: owner, isLoading } = useQuery({
    queryKey: ['event-owner', eventId],
    queryFn: () => getEventOwnerFn({ data: eventId } as any),
  })

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-zinc-800 bg-[#0a192a]/50 p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <h3 className="flex items-center gap-2 text-sm font-bold text-white"><UserRound className="h-4 w-4 text-purple-400" /> Event owner</h3>
        {isLoading || !owner ? (
          <p className="mt-1 text-xs text-zinc-500">Loading…</p>
        ) : (
          <p className="mt-1 text-xs text-zinc-400 wrap-break-word">
            <Link to="/admin/users/$userId" params={{ userId: owner.id }} className="font-semibold text-zinc-200 hover:text-white hover:underline">{owner.name}</Link>
            {' '}· {owner.email}{owner.role === 'super' && <span className="text-zinc-500"> · super admin</span>}
          </p>
        )}
      </div>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={!owner}
        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-800 disabled:opacity-40"
      >
        <ArrowRightLeft className="h-3.5 w-3.5" /> Transfer event…
      </button>
      {owner && <TransferDialog open={open} onClose={() => setOpen(false)} eventId={eventId} eventTitle={eventTitle} ownerId={owner.id} />}
    </div>
  )
}

function TransferDialog({ open, onClose, eventId, eventTitle, ownerId }: { open: boolean; onClose: () => void; eventId: string; eventTitle: string; ownerId: string }) {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [picked, setPicked] = useState<Candidate | null>(null)
  const [clearPayout, setClearPayout] = useState(true)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 250)
    return () => clearTimeout(t)
  }, [search])

  const { data, isFetching } = useQuery({
    queryKey: ['transfer-candidates', debounced],
    queryFn: () => getAllUsersFn({ data: { page: 1, pageSize: 8, searchQuery: debounced } } as any),
    enabled: open,
  })
  const candidates = ((data?.users ?? []) as Candidate[]).filter((u) => u.id !== ownerId)

  const transfer = useMutation({
    mutationFn: () => transferEventFn({ data: { eventId, toUserId: picked!.id, clearPayout } } as any),
    onSuccess: () => {
      for (const key of ['event-owner', 'event-overview', 'events-admin', 'super-admin-user-events', 'activity-log']) queryClient.invalidateQueries({ queryKey: [key] })
    },
  })

  const close = () => { setSearch(''); setPicked(null); setClearPayout(true); transfer.reset(); onClose() }
  const done = transfer.isSuccess ? (transfer.data as any) : null

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => !o && close()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]" />
        <DialogPrimitive.Content className="fixed left-1/2 top-1/2 z-50 max-h-[90dvh] w-[calc(100vw-32px)] max-w-lg -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-xl border border-zinc-800 bg-[#0b1420] p-5 shadow-2xl focus:outline-none">
          <div className="flex items-start justify-between gap-3">
            <div>
              <DialogPrimitive.Title className="flex items-center gap-2 text-sm font-bold text-white">
                <ArrowRightLeft className="h-4 w-4 text-purple-400" /> Transfer event
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="mt-1 text-xs text-zinc-400">
                Hand <b className="text-zinc-200">{eventTitle}</b> and everything in it (nominees, votes, revenue) to another account. The current owner loses access to it.
              </DialogPrimitive.Description>
            </div>
            <DialogPrimitive.Close aria-label="Close" className="rounded-md p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white"><X className="h-4 w-4" /></DialogPrimitive.Close>
          </div>

          {done ? (
            <div className="mt-5 space-y-3 text-center text-xs text-zinc-300">
              <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
              <p className="text-sm font-semibold text-white">Event transferred.</p>
              <p>{done.to.label} now owns it.{done.payoutCleared && ' Its payout account was cleared, so they need to add their own before any payout.'}</p>
              <button type="button" onClick={close} className="rounded-md bg-purple-600 px-4 py-2 text-xs font-semibold text-white hover:bg-purple-500">Done</button>
            </div>
          ) : (
            <div className="mt-4 space-y-4 text-xs">
              <label className="block space-y-1.5">
                <span className="text-zinc-400">New owner</span>
                <span className="relative block">
                  <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
                  <input
                    autoFocus
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search by name or email"
                    className="w-full rounded-md border border-zinc-700 bg-[#0a192a]/50 py-2 pl-8 pr-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-purple-500"
                  />
                </span>
              </label>

              <div role="listbox" aria-label="Accounts" className="max-h-60 space-y-1 overflow-y-auto">
                {candidates.length === 0 ? (
                  <p className="py-6 text-center text-zinc-500">{isFetching ? 'Searching…' : 'No other accounts match.'}</p>
                ) : candidates.map((u) => {
                  const selected = picked?.id === u.id
                  return (
                    <button
                      key={u.id}
                      type="button"
                      role="option"
                      aria-selected={selected}
                      disabled={Boolean(u.banned)}
                      onClick={() => setPicked(u)}
                      className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2 text-left disabled:cursor-not-allowed disabled:opacity-50 ${selected ? 'border-purple-500 bg-purple-950/30' : 'border-zinc-800 hover:bg-zinc-900'}`}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-white">{u.name}</span>
                        <span className="block truncate text-zinc-400">{u.email}</span>
                      </span>
                      <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                        {u.banned ? <span className="inline-flex items-center gap-1 text-red-400"><Ban className="h-3 w-3" /> Disabled</span> : u.role === 'super' ? 'Super admin' : 'Tenant admin'}
                      </span>
                    </button>
                  )
                })}
              </div>

              <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-zinc-800 p-3 text-zinc-300">
                <input type="checkbox" checked={clearPayout} onChange={(e) => setClearPayout(e.target.checked)} className="mt-0.5 accent-purple-500" />
                <span>
                  <span className="block font-semibold text-white">Clear the payout account</span>
                  <span className="block text-zinc-400">Recommended. The saved bank or MoMo account is the current owner's, so the new owner adds their own. Untick only if the same organisation keeps receiving the money.</span>
                </span>
              </label>

              {transfer.isError && <div className="rounded-lg border border-red-900/40 bg-red-950/20 px-3 py-2 text-red-400">{(transfer.error as Error).message}</div>}

              <div className="flex justify-end gap-2">
                <button type="button" onClick={close} className="rounded-md px-4 py-2 font-medium text-zinc-400 hover:text-white">Cancel</button>
                <button
                  type="button"
                  disabled={!picked || transfer.isPending}
                  onClick={() => transfer.mutate()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-purple-600 px-4 py-2 font-semibold text-white hover:bg-purple-500 disabled:opacity-40"
                >
                  {transfer.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {picked ? `Transfer to ${picked.name}` : 'Choose an account'}
                </button>
              </div>
            </div>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}
