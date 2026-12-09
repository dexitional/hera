import { exportVoterNamesFn, getElectionByTagFn, getElectionRegistrationStatsFn, searchVotersFn } from '#/server/tenant-elections'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, Navigate } from '@tanstack/react-router'
import {
  AlertCircle, ArrowLeft, ArrowRight, BookOpen, Check, Copy, Download, FileSpreadsheet, Loader2, Search,
  SearchX, ShieldCheck, UserRoundSearch, Users, Vote, X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

// Must match searchVotersFn's .limit(): a full page means there may be more.
const SEARCH_LIMIT = 20
const MIN_QUERY = 2

const electionQueryOptions = (tag: any) => ({
  queryKey: ['election-page', tag],
  queryFn: () => getElectionByTagFn({ data: tag }),
})

const registrationStatsQueryOptions = (electionTag: any) => ({
  queryKey: ['election-registration-stats', electionTag],
  queryFn: () => getElectionRegistrationStatsFn({ data: electionTag } as any),
  refetchInterval: 30 * 1000,
})

const votersSearchQueryOptions = (electionTag: any, searchQuery: string) => ({
  queryKey: ['voter-lookup', electionTag, searchQuery],
  queryFn: () => searchVotersFn({ data: { electionTag, searchQuery } } as any),
  enabled: searchQuery.length >= MIN_QUERY,
  // Keep the last results on screen while the next search loads.
  placeholderData: (previous: any) => previous,
  retry: false,
})

export const Route = createFileRoute('/vote/register/$electionTag')({
  component: RouteComponent,
  loader: async ({ context, params }) => {
    const { electionTag } = params
    return await context.queryClient.ensureQueryData(electionQueryOptions(electionTag))
  },
  head: ({ loaderData }: any) => ({
    meta: [
      { title: loaderData?.[0]?.title ? `Voters register: ${loaderData[0].title} | Heravote` : 'Voters register | Heravote' },
      { name: 'description', content: 'Find your name on the voters register and look up the ID you sign in with.' },
    ],
  }),
})

function RouteComponent() {
  const { electionTag } = Route.useParams()
  const { data }: any = useSuspenseQuery(electionQueryOptions(electionTag))

  // Voter lookup is only reachable when the election admin has opted in via
  // "show feed" -- same visibility flag the live results/audit feed uses.
  if (!data?.length || !data[0]?.showFeed) return <Navigate to="/elections" />

  return <VoterLookup election={data[0]} />
}

function VoterLookup({ election }: any) {
  const userLabel: string = election?.placeholder?.username || 'Voter ID'
  const inputRef = useRef<HTMLInputElement>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [debouncedSearchQuery, setDebouncedSearchQuery] = useState('')
  const [isExporting, setIsExporting] = useState(false)
  const [exportError, setExportError] = useState<string | null>(null)

  useEffect(() => {
    const timeout = setTimeout(() => setDebouncedSearchQuery(searchQuery.trim()), 300)
    return () => clearTimeout(timeout)
  }, [searchQuery])

  // "/" jumps to the search box, as on most search pages.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement
      if (e.key !== '/' || target.closest('input, textarea, [contenteditable="true"]')) return
      e.preventDefault()
      inputRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const searching = debouncedSearchQuery.length >= MIN_QUERY
  const { data: results, isFetching, isError, error } = useQuery(votersSearchQueryOptions(election.tag, debouncedSearchQuery))
  const voters: any[] = searching ? (results ?? []) : []
  const pending = searchQuery.trim() !== debouncedSearchQuery || (searching && isFetching)

  const { data: stats, isLoading: statsLoading } = useQuery(registrationStatsQueryOptions(election.tag))
  const totalVoters = stats?.totalVoters ?? 0
  const votesCast = stats?.votesCast ?? 0
  const turnout = totalVoters > 0 ? (votesCast / totalVoters) * 100 : 0

  const handleExportNames = async () => {
    setExportError(null)
    try {
      setIsExporting(true)
      const result: any = await exportVoterNamesFn({ data: election.tag } as any)
      if (!result?.success || !result.base64Data) {
        setExportError(result?.error || "The download couldn't be prepared. Please try again.")
        return
      }

      const bytes = Uint8Array.from(atob(result.base64Data), (c) => c.charCodeAt(0))
      const fileBlob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const downloadUrl = window.URL.createObjectURL(fileBlob)
      const linkElement = document.createElement('a')
      linkElement.href = downloadUrl
      linkElement.download = result.filename
      document.body.appendChild(linkElement)
      linkElement.click()
      document.body.removeChild(linkElement)
      window.URL.revokeObjectURL(downloadUrl)
    } catch (err: any) {
      console.error('Voter names export failed:', err)
      setExportError(friendlyError(err, "The download couldn't be prepared. Please try again."))
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#0a192a] text-white antialiased">
      {/* Backdrop (same as the sign-in page) */}
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 -left-32 h-[28rem] w-[28rem] rounded-full bg-purple-600/25 blur-3xl" />
        <div className="absolute top-1/3 -right-40 h-[26rem] w-[26rem] rounded-full bg-emerald-500/10 blur-3xl" />
        <div className="absolute inset-0 opacity-30 [background-image:radial-gradient(rgba(255,255,255,0.08)_1px,transparent_1px)] [background-size:24px_24px] [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]" />
      </div>

      <div className="relative mx-auto grid w-full max-w-3xl grid-cols-[minmax(0,1fr)] gap-6 px-4 py-8 sm:px-8 sm:py-14 animate-in fade-in slide-in-from-bottom-3 duration-500">
        {/* Top links */}
        <nav className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <Link
            to="/vote/election"
            search={{ page: election.tag }}
            className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-3.5 py-2 font-medium text-white/70 ring-1 ring-white/10 transition-colors hover:bg-white/10 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" /> Back to sign-in
          </Link>
          <Link
            to="/vote/instruction/$electionTag"
            params={{ electionTag: election.tag }}
            className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 font-medium text-purple-200 transition-colors hover:text-white"
          >
            <BookOpen className="h-4 w-4" /> How to vote
          </Link>
        </nav>

        {/* Header */}
        <header className="flex gap-4 [align-items:center] min-[40rem]:gap-5">
          <div className="relative shrink-0">
            <div aria-hidden className="absolute -inset-1 rounded-[1.6rem] bg-linear-to-br from-purple-500/60 via-purple-500/10 to-emerald-400/40 blur-sm" />
            {election?.imageUrl ? (
              <img src={election.imageUrl} alt="" className="relative size-[4rem] rounded-3xl bg-white object-contain p-1.5 min-[40rem]:size-[5rem]" />
            ) : (
              <div className="relative flex size-[4rem] items-center justify-center rounded-3xl bg-purple-600 text-2xl font-bold min-[40rem]:size-[5rem]">
                {election?.title?.charAt(0)?.toUpperCase()}
              </div>
            )}
          </div>
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-purple-300">Voters register</p>
            <h1 style={{ fontFamily: "'Fraunces', serif" }} className="mt-1 text-2xl font-medium leading-tight tracking-tight text-balance min-[40rem]:text-3xl">
              {election?.title}
            </h1>
          </div>
        </header>

        {/* Register at a glance */}
        <section aria-label="Register at a glance" className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)] gap-3 min-[40rem]:gap-4">
          <Stat icon={Users} label="Registered voters" value={statsLoading ? null : totalVoters.toLocaleString()} />
          <Stat icon={Vote} label="Ballots cast" value={statsLoading ? null : votesCast.toLocaleString()} />
          <div className="col-span-2 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/10 min-[40rem]:p-5">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/45">Turnout</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{statsLoading ? '—' : `${turnout.toFixed(turnout > 0 && turnout < 10 ? 1 : 0)}%`}</p>
              </div>
              <p className="inline-flex items-center gap-1.5 text-xs text-white/45">
                <span className="relative flex h-2 w-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60 motion-reduce:animate-none" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
                </span>
                Updates every 30 seconds
              </p>
            </div>
            <div
              className="mt-3 h-2 overflow-hidden rounded-full bg-white/10"
              role="progressbar"
              aria-label="Turnout"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(turnout)}
            >
              <div className="h-full rounded-full bg-linear-to-r from-purple-500 to-emerald-400 transition-[width] duration-700" style={{ width: `${Math.min(turnout, 100)}%` }} />
            </div>
          </div>
        </section>

        {/* Lookup card, with the rotating border from the sign-in page */}
        <div className="relative overflow-hidden rounded-[1.75rem] bg-white/10 p-[2px] shadow-2xl shadow-black/40">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 m-auto h-[250%] w-[35%] bg-[linear-gradient(180deg,var(--color-purple-400),var(--color-orange-400))] animate-[rotBGimg_6s_linear_infinite] motion-reduce:animate-none"
          />
          <section className="relative rounded-[calc(1.75rem-2px)] bg-[#0c1d33] p-5 min-[40rem]:p-8" aria-labelledby="lookup-title">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 id="lookup-title" className="text-xl font-bold tracking-tight">Find your {userLabel}</h2>
                <p className="mt-1 text-sm leading-relaxed text-white/55">
                  Search for your name as it appears on the register. Your {userLabel.toLowerCase()} is what you sign in with.
                </p>
              </div>
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-purple-500/15 text-purple-300 ring-1 ring-purple-400/20">
                <UserRoundSearch className="h-5 w-5" />
              </span>
            </div>

            <form role="search" onSubmit={(e) => { e.preventDefault(); setDebouncedSearchQuery(searchQuery.trim()) }} className="mt-6">
              <label htmlFor="voter-search" className="sr-only">Your name</label>
              <div className="group relative">
                <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-white/40 transition-colors group-focus-within:text-purple-300" />
                <input
                  ref={inputRef}
                  id="voter-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  enterKeyHint="search"
                  placeholder="Start typing your name"
                  className="block w-full rounded-2xl bg-white/[0.06] py-4 pl-12 pr-24 text-base font-medium text-white ring-1 ring-white/15 transition-all placeholder:text-white/35 focus:bg-white/[0.09] focus:outline-none focus:ring-2 focus:ring-purple-400/70 [&::-webkit-search-cancel-button]:appearance-none"
                />
                <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-2">
                  {pending && searchQuery.trim().length >= MIN_QUERY && <Loader2 className="h-4 w-4 animate-spin text-purple-300" aria-label="Searching" />}
                  {searchQuery ? (
                    <button
                      type="button"
                      onClick={() => { setSearchQuery(''); setDebouncedSearchQuery(''); inputRef.current?.focus() }}
                      className="flex h-8 w-8 items-center justify-center rounded-full text-white/50 transition-colors hover:bg-white/10 hover:text-white"
                      aria-label="Clear search"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  ) : (
                    <kbd className="rounded-md bg-white/5 px-2 py-0.5 font-mono text-xs text-white/40 ring-1 ring-white/10 max-[40rem]:[display:none]">/</kbd>
                  )}
                </div>
              </div>
            </form>

            {/* Results */}
            <div className="mt-5" aria-live="polite">
              {!searching ? (
                <EmptyState
                  icon={Search}
                  title={searchQuery.trim().length > 0 && searchQuery.trim().length < MIN_QUERY ? 'Keep typing…' : 'Search the register'}
                  text="Type at least 2 letters of your name. If your full name finds nothing, try only your surname or first name."
                />
              ) : isError ? (
                <div role="alert" className="flex gap-3 rounded-2xl bg-rose-500/10 p-4 text-sm leading-relaxed text-rose-100/90 ring-1 ring-rose-400/25">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
                  <span>{friendlyError(error, "The search didn't go through. Please wait a moment and try again.")}</span>
                </div>
              ) : voters.length === 0 && !pending ? (
                <EmptyState
                  icon={SearchX}
                  title={`No one named “${debouncedSearchQuery}”`}
                  text="Check the spelling, or search for just one of your names. If you still can't find yourself, contact the election organisers."
                />
              ) : (
                <>
                  <p className="mb-3 text-xs font-medium text-white/45">
                    {voters.length >= SEARCH_LIMIT
                      ? `Showing the first ${SEARCH_LIMIT} matches. Add more of your name to narrow it down.`
                      : `${voters.length} ${voters.length === 1 ? 'match' : 'matches'}`}
                  </p>
                  <ul className={`grid gap-2 transition-opacity ${pending ? 'opacity-60' : ''}`}>
                    {voters.map((voter: any) => (
                      <VoterRow key={`${voter.username}-${voter.name}`} voter={voter} query={debouncedSearchQuery} userLabel={userLabel} />
                    ))}
                  </ul>
                </>
              )}
            </div>

            {voters.length > 0 && (
              <Link
                to="/vote/election"
                search={{ page: election.tag }}
                className="mt-6 flex w-full items-center justify-center gap-2 rounded-2xl bg-lime-400 px-4 py-3.5 text-sm font-bold text-zinc-900 shadow-lg shadow-lime-400/10 transition-all hover:bg-lime-300 active:scale-[0.98]"
              >
                Found it? Go to sign-in <ArrowRight className="h-4 w-4" />
              </Link>
            )}
          </section>
        </div>

        {/* Name list download */}
        <section className="flex flex-wrap items-center gap-4 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/10 min-[40rem]:p-5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-300 ring-1 ring-emerald-400/20">
            <FileSpreadsheet className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1 basis-48">
            <p className="text-sm font-semibold">Full list of registered names</p>
            <p className="mt-0.5 text-xs leading-relaxed text-white/50">Excel file with names only. {userLabel}s are not included.</p>
          </div>
          <button
            type="button"
            onClick={handleExportNames}
            disabled={isExporting || totalVoters === 0}
            className="inline-flex items-center justify-center gap-2 rounded-xl bg-white/10 px-4 py-2.5 text-sm font-semibold text-white ring-1 ring-white/15 transition-all hover:bg-white/15 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 max-[40rem]:w-full"
          >
            {isExporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {isExporting ? 'Preparing…' : 'Download'}
          </button>
          {exportError && (
            <p role="alert" className="w-full text-xs text-rose-300">{exportError}</p>
          )}
        </section>

        <p className="text-center text-xs leading-relaxed text-white/40">
          <ShieldCheck className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]" />
          Secure voting by Heravote. Never share your sign-in details.
        </p>
      </div>
    </div>
  )
}

function Stat({ icon: Icon, label, value }: { icon: any; label: string; value: string | null }) {
  return (
    <div className="flex gap-3 rounded-2xl bg-white/[0.04] p-4 ring-1 ring-white/10 [align-items:center] min-[40rem]:p-5">
      {/* Icon hidden on phones so the label fits the half-width card. */}
      <span className="[display:flex] h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-500/15 text-purple-300 ring-1 ring-purple-400/20 max-[40rem]:[display:none]">
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <p className="text-[11px] font-semibold uppercase leading-snug tracking-[0.14em] text-white/45">{label}</p>
        {value === null ? (
          <span className="mt-1.5 block h-6 w-16 animate-pulse rounded-md bg-white/10" />
        ) : (
          <p className="mt-0.5 text-2xl font-bold tabular-nums">{value}</p>
        )}
      </div>
    </div>
  )
}

function VoterRow({ voter, query, userLabel }: { voter: any; query: string; userLabel: string }) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(voter.username)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      // Clipboard blocked (e.g. plain http): the ID stays selectable.
    }
  }

  return (
    <li className="flex gap-3 rounded-2xl bg-white/[0.03] p-3 ring-1 ring-white/10 transition-colors [align-items:center] hover:bg-white/[0.06] min-[40rem]:p-3.5">
      <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-purple-500/40 to-emerald-400/20 text-sm font-bold text-white ring-1 ring-white/15">
        {initials(voter.name)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{highlight(voter.name, query)}</p>
        <p className="mt-0.5 text-xs text-white/50">
          {userLabel}: <span className="select-all font-mono text-sm font-semibold tracking-wide text-lime-300">{voter.username}</span>
        </p>
      </div>
      <button
        type="button"
        onClick={copy}
        className={`inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold ring-1 transition-all active:scale-95 ${copied ? 'bg-emerald-500/15 text-emerald-300 ring-emerald-400/30' : 'bg-white/5 text-white/70 ring-white/10 hover:bg-white/10 hover:text-white'}`}
        aria-label={`Copy ${userLabel} for ${voter.name}`}
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? 'Copied' : 'Copy'}
      </button>
    </li>
  )
}

function EmptyState({ icon: Icon, title, text }: { icon: any; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-white/10 px-6 py-10 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/5 text-white/40 ring-1 ring-white/10">
        <Icon className="h-6 w-6" />
      </span>
      <p className="mt-4 text-sm font-semibold text-white/85">{title}</p>
      <p className="mt-1 max-w-sm text-xs leading-relaxed text-white/45">{text}</p>
    </div>
  )
}

function initials(name: string) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}

// Bold the part of the name that matched the search (case-insensitive, like the server's ILIKE).
function highlight(name: string, query: string) {
  const q = query.trim()
  if (!q) return name
  const i = name.toLowerCase().indexOf(q.toLowerCase())
  if (i < 0) return name
  return (
    <>
      {name.slice(0, i)}
      <mark className="rounded bg-purple-500/30 px-0.5 text-white">{name.slice(i, i + q.length)}</mark>
      {name.slice(i + q.length)}
    </>
  )
}

function friendlyError(err: any, fallback: string) {
  const message = String(err?.message || '')
  if (/rate|too many|429|denied/i.test(message)) return 'Too many searches in a short time. Please wait a minute and try again.'
  return message && message.length < 200 ? message : fallback
}
