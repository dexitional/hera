import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query'
import {
  AlertTriangle, Award, CalendarCheck, ChevronLeft, ChevronRight, FileSpreadsheet, Landmark, Loader2, LogIn, Monitor,
  Newspaper, Printer, Search, Settings, Sparkles, UserCog, Users, X, type LucideIcon,
} from 'lucide-react'
import moment from 'moment'
import { ACTIVITY_CATEGORIES, ACTIVITY_CATEGORY_LABELS, asActivityCategory, describeDevice, type ActivityCategory, type ActivityRow } from '#/lib/activity'
import { downloadXlsx } from '#/lib/download'
import { exportActivityLogFn, getActivityLogFn } from '#/server/activity-admin'

const PAGE_SIZE = 25

const CATEGORY_ICONS: Record<ActivityCategory, LucideIcon> = {
  auth: LogIn, account: UserCog, users: Users, events: Sparkles, nominees: Award, elections: CalendarCheck,
  finance: Landmark, content: Newspaper, settings: Settings,
}

const field = 'rounded-lg border border-zinc-800 bg-[#0a192a]/50 py-2 text-xs text-white focus:outline-none focus:ring-2 focus:ring-purple-500'

/**
 * Super admins: the activity log, either for one account (`userId`: what they
 * did and what was done to their account) or for everyone. Filter, page,
 * export to Excel, or open the printable view.
 */
export function ActivityLog({ userId }: { userId?: string }) {
  const [category, setCategory] = useState<ActivityCategory | ''>('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [page, setPage] = useState(1)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])
  useEffect(() => setPage(1), [category, from, to, debounced])

  const filters = { userId, category: category || undefined, from: from || undefined, to: to || undefined, search: debounced || undefined }
  const { data, isLoading, isFetching, error } = useQuery({
    queryKey: ['activity-log', filters, page],
    queryFn: () => getActivityLogFn({ data: { ...filters, page, pageSize: PAGE_SIZE } } as any),
    placeholderData: keepPreviousData,
  })
  const exportMutation = useMutation({
    mutationFn: () => exportActivityLogFn({ data: filters } as any),
    onSuccess: (r: any) => downloadXlsx(r.base64Data, r.filename),
  })

  const rows = (data?.rows ?? []) as ActivityRow[]
  const total = data?.pagination.totalCount ?? 0
  const pages = data?.pagination.totalPages ?? 1
  const filtered = Boolean(category || from || to || debounced)
  const printSearch = Object.fromEntries(Object.entries({ ...filters, auto: '1' }).filter(([, v]) => v)) as any

  return (
    <div className="space-y-4">
      {/* Filters and actions */}
      <div className="flex flex-col gap-3 rounded-xl border border-zinc-800/80 bg-zinc-900/50 p-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="grid flex-1 grid-cols-2 gap-3 sm:grid-cols-4">
          <label className="col-span-2 block space-y-1 sm:col-span-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Search</span>
            <span className="relative block">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={userId ? 'Activity, IP…' : 'User, activity, IP…'} className={`${field} w-full pl-8 pr-3`} />
            </span>
          </label>
          <label className="col-span-2 block space-y-1 sm:col-span-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">Category</span>
            <select value={category} onChange={(e) => setCategory(asActivityCategory(e.target.value) ?? '')} className={`${field} w-full px-3`}>
              <option value="">All activity</option>
              {ACTIVITY_CATEGORIES.map((c) => <option key={c} value={c}>{ACTIVITY_CATEGORY_LABELS[c]}</option>)}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">From</span>
            <input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={`${field} w-full px-3`} />
          </label>
          <label className="block space-y-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">To</span>
            <input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={`${field} w-full px-3`} />
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {filtered && (
            <button type="button" onClick={() => { setCategory(''); setFrom(''); setTo(''); setSearch('') }} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-xs text-zinc-400 hover:text-white">
              <X className="h-3.5 w-3.5" /> Clear
            </button>
          )}
          <button
            type="button"
            onClick={() => exportMutation.mutate()}
            disabled={exportMutation.isPending || total === 0}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-2 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-40"
          >
            {exportMutation.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileSpreadsheet className="h-3.5 w-3.5" />} Export Excel
          </button>
          <Link
            to="/admin/activity/print"
            search={printSearch}
            target="_blank"
            className={`inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-white hover:bg-zinc-800 ${total === 0 ? 'pointer-events-none opacity-40' : ''}`}
          >
            <Printer className="h-3.5 w-3.5" /> Print log
          </Link>
        </div>
      </div>
      {exportMutation.isError && <p role="alert" className="text-xs text-rose-400">{(exportMutation.error as Error).message}</p>}

      {/* Entries */}
      <div className="overflow-hidden rounded-xl border border-zinc-800 bg-[#0a192a]/50">
        <div className="flex items-center justify-between border-b border-zinc-800/60 bg-zinc-900/20 px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
          <span>{total.toLocaleString()} {total === 1 ? 'entry' : 'entries'}{filtered ? ' match' : ''}</span>
          {isFetching && !isLoading && <Loader2 className="h-3.5 w-3.5 animate-spin text-zinc-500" />}
        </div>

        {isLoading ? (
          <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-zinc-500" /></div>
        ) : error ? (
          <p className="px-4 py-10 text-center text-xs text-rose-400">{(error as Error).message}</p>
        ) : rows.length === 0 ? (
          <p className="px-4 py-12 text-center text-xs text-zinc-500">{filtered ? 'No activity matches these filters.' : 'No activity recorded yet.'}</p>
        ) : (
          <ul className="divide-y divide-zinc-900">
            {rows.map((r) => <Entry key={r.id} row={r} scopedTo={userId} />)}
          </ul>
        )}

        {pages > 1 && (
          <div className="flex items-center justify-between border-t border-zinc-800/60 px-4 py-3 text-xs text-zinc-400">
            <span>Page {page} of {pages}</span>
            <div className="flex gap-1.5">
              <button type="button" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="rounded-md border border-zinc-800 p-1.5 hover:bg-zinc-800 disabled:opacity-30"><ChevronLeft className="h-3.5 w-3.5" /></button>
              <button type="button" aria-label="Next page" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="rounded-md border border-zinc-800 p-1.5 hover:bg-zinc-800 disabled:opacity-30"><ChevronRight className="h-3.5 w-3.5" /></button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

function Entry({ row, scopedTo }: { row: ActivityRow; scopedTo?: string }) {
  const cat = asActivityCategory(row.category)
  const Icon = (cat && CATEGORY_ICONS[cat]) || UserCog
  const failed = row.action === 'auth.sign_in_failed' || row.action === 'nominee.sign_in_failed'
  const at = moment.utc(row.createdAt)
  const device = describeDevice(row.userAgent)
  // On a user's page, say who did it when it was someone else (nobody, for a failed sign-in).
  const byOther = Boolean(scopedTo && row.userId && row.userId !== scopedTo)

  return (
    <li className="flex gap-3 px-4 py-3 sm:gap-4">
      <span className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border ${failed ? 'border-rose-900/50 bg-rose-950/30 text-rose-400' : 'border-zinc-800 bg-zinc-900 text-zinc-400'}`}>
        {failed ? <AlertTriangle className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-col gap-0.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
          <p className="text-sm text-zinc-100 wrap-break-word">{row.summary}</p>
          <time dateTime={new Date(row.createdAt).toISOString()} title={at.format('dddd, D MMMM YYYY, HH:mm:ss')} className="shrink-0 text-[11px] text-zinc-500 sm:text-right">
            {at.format('D MMM YYYY, HH:mm [GMT]')}
          </time>
        </div>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-zinc-500">
          <span className={`rounded-full border px-2 py-0.5 font-semibold ${failed ? 'border-rose-900/40 text-rose-300' : 'border-zinc-800 text-zinc-400'}`}>
            {failed ? 'Failed sign-in' : cat ? ACTIVITY_CATEGORY_LABELS[cat] : row.category}
          </span>
          {(!scopedTo || byOther) && (
            row.userId && row.userId !== scopedTo ? (
              <Link to="/admin/users/$userId" params={{ userId: row.userId }} className="text-zinc-300 hover:text-white hover:underline">
                {byOther ? 'by ' : ''}{row.actorName || row.actorEmail}
              </Link>
            ) : (
              <span>{byOther ? 'by ' : ''}{row.actorName || row.actorEmail || 'Not signed in'}</span>
            )
          )}
          {row.ipAddress && <span className="font-mono">{row.ipAddress}</span>}
          {device && <span className="inline-flex items-center gap-1"><Monitor className="h-3 w-3" />{device}</span>}
        </div>
      </div>
    </li>
  )
}
