import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import * as DialogPrimitive from '@radix-ui/react-dialog'
import {
  Award, Check, ChevronLeft, ChevronRight, Clapperboard, Copy, Edit2, ExternalLink, Hash, ImageIcon, KeyRound, Loader2, Phone,
  Smartphone, Trophy, User, X,
} from 'lucide-react'
import moment from 'moment'
import { getContestantVoteSummaryFn } from '#/server/tenant-events'
import { ussdDialFor } from '#/lib/utils'
import { formatMoney } from '#/lib/money'

// Admin nominee preview: a big view of the nominee's photo (and campaign
// flyer, when they have one) with their details and vote figures. Opened by
// clicking a photo in the Nominees & Contestants manager; arrows move
// through the nominees on the page.

export type PreviewNominee = {
  id: string
  name: string
  tagline: string | null
  imageUrl: string | null
  flyerUrl: string | null
  introVideoUrl: string | null
  code: string
  phone: string | null
  categoryName: string | null
  order: number | null
  invitedAt: string | Date | null
  activatedAt: string | Date | null
}

type View = 'photo' | 'flyer' | 'both'

const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('')

export function NomineePreviewDialog({ eventId, nominees, index, withCategories, onIndexChange, onClose }: {
  eventId: string
  nominees: PreviewNominee[]
  /** Which nominee is shown; null when closed. */
  index: number | null
  withCategories: boolean
  onIndexChange: (i: number) => void
  onClose: () => void
}) {
  const n = index != null ? nominees[index] : undefined
  const [view, setView] = useState<View>('photo')
  // A nominee without a flyer always shows the photo.
  const shown: View = n?.flyerUrl ? view : 'photo'
  const go = (step: number) => {
    if (index == null || !nominees.length) return
    onIndexChange((index + step + nominees.length) % nominees.length)
  }

  useEffect(() => {
    if (index == null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return
      if (e.key === 'ArrowRight') go(1)
      if (e.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, nominees.length])

  return (
    <DialogPrimitive.Root open={Boolean(n)} onOpenChange={(open) => { if (!open) onClose() }}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm data-[state=open]:animate-in data-[state=open]:fade-in-0" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 flex max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1.5rem)] max-w-5xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-2xl border border-zinc-800 bg-[#0a192a] text-white shadow-2xl focus:outline-none data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95"
        >
          {n && (
            <>
              <header className="flex items-center gap-3 border-b border-zinc-800 px-4 py-3">
                <DialogPrimitive.Title className="min-w-0 flex-1 truncate text-sm font-bold">{n.name}</DialogPrimitive.Title>
                {n.flyerUrl && (
                  <div role="radiogroup" aria-label="Show" className="flex rounded-lg border border-zinc-800 bg-zinc-900 p-0.5 text-[11px] font-semibold">
                    {(['photo', 'flyer', 'both'] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        role="radio"
                        aria-checked={shown === v}
                        onClick={() => setView(v)}
                        className={`rounded-md px-2.5 py-1 capitalize transition-colors ${shown === v ? 'bg-purple-600 text-white' : 'text-zinc-400 hover:text-white'}`}
                      >
                        {v === 'both' ? 'Photo + flyer' : v}
                      </button>
                    ))}
                  </div>
                )}
                {nominees.length > 1 && (
                  <span className="hidden text-[11px] tabular-nums text-zinc-500 sm:inline">{(index ?? 0) + 1} / {nominees.length}</span>
                )}
                <DialogPrimitive.Close aria-label="Close" className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-white">
                  <X className="h-4 w-4" />
                </DialogPrimitive.Close>
              </header>

              <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-[minmax(0,1fr)_320px] md:overflow-hidden">
                {/* Pictures */}
                <div className="relative flex min-h-[260px] items-center justify-center bg-black/40 p-3 md:min-h-0">
                  <div className={`grid h-full w-full gap-3 ${shown === 'both' ? 'grid-cols-2' : 'grid-cols-1'}`}>
                    {(shown === 'photo' || shown === 'both') && <Picture src={n.imageUrl} alt={`Photo of ${n.name}`} fallback={initials(n.name)} label={shown === 'both' ? 'Photo' : undefined} />}
                    {(shown === 'flyer' || shown === 'both') && n.flyerUrl && <Picture src={n.flyerUrl} alt={`Campaign flyer of ${n.name}`} label={shown === 'both' ? 'Flyer' : undefined} />}
                  </div>
                  {nominees.length > 1 && (
                    <>
                      <button type="button" onClick={() => go(-1)} aria-label="Previous nominee" className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full border border-white/10 bg-black/60 p-2 text-[#fff] hover:bg-black/80"><ChevronLeft className="h-5 w-5" /></button>
                      <button type="button" onClick={() => go(1)} aria-label="Next nominee" className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full border border-white/10 bg-black/60 p-2 text-[#fff] hover:bg-black/80"><ChevronRight className="h-5 w-5" /></button>
                    </>
                  )}
                </div>

                {/* Details */}
                <aside className="space-y-4 border-t border-zinc-800 p-4 md:overflow-y-auto md:border-l md:border-t-0">
                  <div>
                    <p className="text-lg font-bold leading-snug wrap-break-word">{n.name}</p>
                    {n.tagline && <p className="mt-1 text-sm text-zinc-400 wrap-break-word">{n.tagline}</p>}
                  </div>

                  <dl className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 text-sm">
                    {withCategories && n.categoryName && <Row icon={Award} label="Category" value={n.categoryName} />}
                    <Row icon={Hash} label="Voting code" value={<span className="inline-flex items-center gap-1.5 font-mono font-bold">{n.code}<CopyButton text={n.code} /></span>} />
                    <Row icon={Smartphone} label="Direct dial" value={<span className="font-mono text-xs">{ussdDialFor(n.code)}</span>} />
                    <Row icon={Phone} label="Phone" value={n.phone ? <a href={`tel:${n.phone}`} className="font-mono text-purple-300 hover:text-purple-200">{n.phone}</a> : <span className="text-zinc-500">Not added</span>} />
                    <Row icon={KeyRound} label="Portal" value={n.activatedAt ? <span className="text-emerald-400">Active</span> : n.invitedAt ? <span className="text-amber-300">Invited</span> : <span className="text-zinc-500">Not invited</span>} />
                    {n.order != null && <Row icon={Hash} label="Order" value={`#${n.order}`} />}
                  </dl>

                  <VoteFigures contestantId={n.id} withCategories={withCategories} />

                  <div className="flex flex-wrap gap-2">
                    <a href={`/nominee/${n.code}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800">
                      <ExternalLink className="h-3.5 w-3.5" /> Voting page
                    </a>
                    {n.introVideoUrl && (
                      <a href={n.introVideoUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800">
                        <Clapperboard className="h-3.5 w-3.5" /> Intro video
                      </a>
                    )}
                    <Link
                      to="/admin/events/$eventId/contestants/$contestantId/edit"
                      params={{ eventId, contestantId: n.id }}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-purple-600 px-3 py-2 text-xs font-semibold text-white hover:bg-purple-500"
                    >
                      <Edit2 className="h-3.5 w-3.5" /> Edit nominee
                    </Link>
                  </div>
                </aside>
              </div>
            </>
          )}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  )
}

function Picture({ src, alt, fallback, label }: { src: string | null; alt: string; fallback?: string; label?: string }) {
  const [broken, setBroken] = useState(false)
  useEffect(() => setBroken(false), [src])
  return (
    <figure className="relative flex min-h-0 flex-col items-center justify-center">
      {src && !broken ? (
        <a href={src} target="_blank" rel="noreferrer" title="Open full size in a new tab" className="flex h-full max-h-[70dvh] w-full items-center justify-center">
          <img src={src} alt={alt} onError={() => setBroken(true)} className="max-h-[70dvh] max-w-full rounded-lg object-contain shadow-xl" />
        </a>
      ) : (
        <div className="flex aspect-square w-full max-w-xs flex-col items-center justify-center gap-2 rounded-xl border border-zinc-800 bg-zinc-900 text-zinc-500">
          {fallback ? <span className="text-5xl font-black text-zinc-600">{fallback}</span> : <ImageIcon className="h-10 w-10" />}
          <span className="flex items-center gap-1 text-xs"><User className="h-3.5 w-3.5" /> {src ? "Image couldn't load" : 'No photo yet'}</span>
        </div>
      )}
      {label && <figcaption className="mt-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-500">{label}</figcaption>}
    </figure>
  )
}

function Row({ icon: Icon, label, value }: { icon: React.ComponentType<{ className?: string }>; label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3 py-2">
      <dt className="flex items-center gap-1.5 text-xs text-zinc-500"><Icon className="h-3.5 w-3.5" />{label}</dt>
      <dd className="min-w-0 text-right text-zinc-100 wrap-break-word">{value}</dd>
    </div>
  )
}

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false)
  return (
    <button
      type="button"
      title="Copy"
      onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1200) } catch { /* selectable */ } }}
      className="rounded p-0.5 text-zinc-500 hover:text-white"
    >
      {done ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
    </button>
  )
}

function VoteFigures({ contestantId, withCategories }: { contestantId: string; withCategories: boolean }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ['contestant-vote-summary', contestantId],
    queryFn: () => getContestantVoteSummaryFn({ data: contestantId } as any),
    staleTime: 30_000,
  })
  if (isLoading) return <div className="flex justify-center py-3"><Loader2 className="h-4 w-4 animate-spin text-zinc-500" /></div>
  if (error || !data) return <p className="text-xs text-zinc-500">Vote figures couldn't load.</p>
  const tiles: [string, string][] = [
    ['Votes', data.votes.toLocaleString('en-GH')],
    ['Raised', formatMoney(data.amount)],
    ['Voters', data.voters.toLocaleString('en-GH')],
    ['Payments', data.payments.toLocaleString('en-GH')],
  ]
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        {tiles.map(([k, v]) => (
          <div key={k} className="rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">{k}</p>
            <p className="text-base font-bold tabular-nums text-white">{v}</p>
          </div>
        ))}
      </div>
      <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
        {data.rank.of > 0 && <span className="inline-flex items-center gap-1"><Trophy className="h-3.5 w-3.5 text-amber-300" /> {ordinal(data.rank.position)} of {data.rank.of} {withCategories ? 'in the category' : 'nominees'}</span>}
        <span>{data.lastVoteAt ? `Last vote ${moment.utc(data.lastVoteAt).fromNow()}` : 'No votes yet'}</span>
      </p>
    </div>
  )
}

const ordinal = (n: number) => {
  const s = ['th', 'st', 'nd', 'rd'], v = n % 100
  return `${n}${s[(v - 20) % 10] ?? s[v] ?? s[0]}`
}
