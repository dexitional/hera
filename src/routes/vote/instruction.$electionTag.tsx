import { getElectionByTagFn } from '#/server/tenant-elections'
import { useSuspenseQuery } from '@tanstack/react-query'
import { createFileRoute, Link, Navigate } from '@tanstack/react-router'
import {
  AlertTriangle, ArrowLeft, ArrowRight, BadgeCheck, CalendarClock, CheckCircle2, ChevronDown, Clock3,
  EyeOff, FileSignature, KeyRound, ListChecks, Lock, Mail, MonitorSmartphone, Moon, Printer,
  Search, Send, ShieldCheck, Smartphone, Sun, TimerReset, User, UserRoundX, Vote, Wifi,
} from 'lucide-react'
import moment from 'moment'
import { useEffect, useState } from 'react'
import { electionPhase, shortDuration, SUSPENDED_MESSAGE, type ElectionPhase } from '#/lib/election-phase'
import { useNow } from '#/lib/use-now'

const electionQueryOptions = (tag: any) => ({
  queryKey: ['election-page', tag],
  queryFn: () => getElectionByTagFn({ data: tag }),
})

export const Route = createFileRoute('/vote/instruction/$electionTag')({
  component: RouteComponent,
  loader: async ({ context, params }) => {
    return await context.queryClient.ensureQueryData(electionQueryOptions(params.electionTag))
  },
  head: ({ loaderData }: any) => ({
    meta: [
      { title: loaderData?.[0]?.title ? `How to vote: ${loaderData[0].title} | Heravote` : 'How to vote | Heravote' },
      { name: 'description', content: loaderData?.[0]?.title ? `Step-by-step voter guide for ${loaderData[0].title}: what you need, how to sign in, cast and confirm your ballot.` : 'Voting instructions' },
    ],
  }),
})

function RouteComponent() {
  const { electionTag } = Route.useParams()
  const { data }: any = useSuspenseQuery(electionQueryOptions(electionTag))

  if (!data?.length) return <Navigate to="/elections" />

  return <VotingInstructions election={data[0]} />
}

// ==========================================
// THEME
// ==========================================
// Mirrors __root.tsx's boot script: same 'theme' localStorage key, same
// classList/data-theme contract, so a toggle here composes with that script
// (and with any other toggle added elsewhere later) instead of fighting it.
function useTheme() {
  const [isDark, setIsDark] = useState(true)

  useEffect(() => {
    setIsDark(document.documentElement.classList.contains('dark'))
  }, [])

  const toggle = () => {
    const next = isDark ? 'light' : 'dark'
    const root = document.documentElement
    root.classList.remove('light', 'dark')
    root.classList.add(next)
    root.setAttribute('data-theme', next)
    root.style.colorScheme = next
    window.localStorage.setItem('theme', next)
    setIsDark(next === 'dark')
  }

  return { isDark, toggle }
}

// ==========================================
// STEP MOCKUP ILLUSTRATIONS
// ==========================================
// Small stylized "screenshots" built from real UI chrome (browser bar, form
// fields, candidate rows, receipt) rather than a repeated icon-in-a-box, so
// each step actually previews the screen it describes.

function BrowserFrame({ children, url }: { children: React.ReactNode; url?: string }) {
  return (
    <div className="w-full h-full rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#0d1c30] overflow-hidden flex flex-col shadow-sm">
      <div className="flex items-center gap-1.5 px-3 py-2 border-b border-black/5 dark:border-white/5 bg-black/2 dark:bg-white/3">
        <span className="w-1.5 h-1.5 rounded-full bg-red-400/70 shrink-0" />
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400/70 shrink-0" />
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/70 shrink-0" />
        {url ? (
          <span className="ml-1.5 flex-1 min-w-0 rounded-lg bg-black/4 dark:bg-white/10 px-2 py-1 text-[7.5px] leading-tight font-medium text-black/60 dark:text-white/60 whitespace-normal break-all">
            {url}
          </span>
        ) : (
          <span className="ml-2 h-2 flex-1 max-w-28 rounded-full bg-black/10 dark:bg-white/10" />
        )}
      </div>
      <div className="flex-1 flex items-center justify-center p-5">{children}</div>
    </div>
  )
}

function LinkVisual({ url }: { url: string }) {
  return (
    <BrowserFrame url={url}>
      <div className="w-full space-y-2.5">
        <div className="h-2 w-4/5 rounded-full bg-purple-400/60" />
        <div className="h-2 w-3/5 rounded-full bg-black/10 dark:bg-white/15" />
        <div className="h-2 w-full rounded-full bg-black/10 dark:bg-white/15" />
      </div>
    </BrowserFrame>
  )
}

function CredentialSignInVisual({ userLabel, passLabel }: { userLabel: string; passLabel: string }) {
  return (
    <BrowserFrame>
      <div className="w-full space-y-3">
        <div>
          <span className="block text-[9px] font-bold uppercase tracking-wider text-black/40 dark:text-white/40 mb-1">{userLabel}</span>
          <div className="h-5 w-full rounded-md border border-black/15 dark:border-white/20 bg-black/3 dark:bg-white/5" />
        </div>
        <div>
          <span className="block text-[9px] font-bold uppercase tracking-wider text-black/40 dark:text-white/40 mb-1">{passLabel}</span>
          <div className="h-5 w-full rounded-md border border-black/15 dark:border-white/20 bg-black/3 dark:bg-white/5" />
        </div>
        <div className="h-5 w-full rounded-md bg-purple-400" />
      </div>
    </BrowserFrame>
  )
}

function OtpSignInVisual({ userLabel }: { userLabel: string }) {
  return (
    <BrowserFrame>
      <div className="w-full space-y-3">
        <div>
          <span className="block text-[9px] font-bold uppercase tracking-wider text-black/40 dark:text-white/40 mb-1">{userLabel}</span>
          <div className="h-5 w-full rounded-md border border-black/15 dark:border-white/20 bg-black/3 dark:bg-white/5" />
        </div>
        <div className="flex gap-1.5 justify-center pt-1">
          {[0, 1, 2, 3].map((i) => (
            <span key={i} className="w-4 h-6 rounded-md border border-black/15 dark:border-white/20 bg-black/3 dark:bg-white/5" />
          ))}
        </div>
      </div>
    </BrowserFrame>
  )
}

function GoogleSignInVisual() {
  return (
    <BrowserFrame>
      <div className="flex items-center gap-2 rounded-md border border-black/15 dark:border-white/20 bg-white dark:bg-white px-3.5 py-2.5 shadow-sm">
        <svg xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#18181b" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20.945 11a9 9 0 1 1 -3.284 -5.997l-2.655 2.392a5.5 5.5 0 1 0 2.119 6.605h-4.125v-3h7.945"></path>
        </svg>
        <span className="text-[9px] font-bold text-black/70">Login with Google Account</span>
      </div>
    </BrowserFrame>
  )
}

// Mirrors LiveBallotSimulation's actual layout: one position at a time, a
// grid of photo-first candidate cards, the chosen one picked out with a
// purple ring + checkmark badge on the photo -- not a generic radio list.
function BallotVisual() {
  return (
    <BrowserFrame>
      <div className="w-full space-y-1.5">
        <div className="h-1.5 w-2/5 rounded-full bg-black/15 dark:bg-white/20" />
        <div className="grid grid-cols-3 gap-1.5">
          {[0, 1, 2].map((i) => {
            const isSelected = i === 1
            return (
              <div
                key={i}
                className={`rounded-md border overflow-hidden ${isSelected ? 'border-purple-400 ring-1 ring-purple-400/30' : 'border-black/10 dark:border-white/15'}`}
              >
                <div className="h-7 bg-black/5 dark:bg-white/10 relative flex items-center justify-center">
                  <User className="w-2.5 h-2.5 text-black/20 dark:text-white/25" />
                  {isSelected && (
                    <span className="absolute top-0.5 right-0.5 bg-purple-400 rounded-full p-[1.5px] shadow-sm">
                      <CheckCircle2 className="w-2 h-2 text-white" />
                    </span>
                  )}
                </div>
                <div className="h-1 mx-1 my-1 rounded-full bg-black/15 dark:bg-white/20" />
              </div>
            )
          })}
        </div>
      </div>
    </BrowserFrame>
  )
}

// Mirrors LiveBallotSimulation's "FINAL STEP SUMMARY CONFIRMATION MODULE":
// one thumbnail + position label + chosen-candidate row per position
// (abstained ones called out in amber), then the actual green "confirm &
// cast" submit button.
function ReviewVisual() {
  const rows = [
    { label: 'PRESIDENT', value: 'A. Mensah', abstained: false },
    { label: 'CHAIRMAN', value: 'Abstained', abstained: true },
  ]
  return (
    <BrowserFrame>
      <div className="w-full space-y-1.5">
        {rows.map((row, i) => (
          <div key={i} className="flex items-center gap-1.5 rounded-md border border-black/10 dark:border-white/10 px-1.5 py-1">
            <div className="w-4 h-4 rounded bg-black/5 dark:bg-white/10 flex items-center justify-center shrink-0">
              <User className="w-2 h-2 text-black/25 dark:text-white/30" />
            </div>
            <div className="min-w-0 flex-1">
              <span className="block text-[5.5px] font-bold uppercase tracking-wider text-purple-400">{row.label}</span>
              <span className={`block text-[7px] font-bold truncate ${row.abstained ? 'text-amber-500' : 'text-black/70 dark:text-white/80'}`}>
                {row.value}
              </span>
            </div>
          </div>
        ))}
        <div className="h-5 w-full rounded-md bg-emerald-600 flex items-center justify-center text-white text-[6px] font-bold uppercase tracking-wide">
          Confirm &amp; Cast Ballot
        </div>
      </div>
    </BrowserFrame>
  )
}

function SuccessVisual() {
  return (
    <BrowserFrame>
      <div className="flex flex-col items-center gap-2">
        <div className="w-10 h-10 rounded-full bg-emerald-500/15 flex items-center justify-center">
          <CheckCircle2 className="w-6 h-6 text-emerald-500" strokeWidth={1.5} />
        </div>
        <div className="h-1.5 w-20 rounded-full bg-black/10 dark:bg-white/15" />
      </div>
    </BrowserFrame>
  )
}

function ReceiptVisual() {
  return (
    <BrowserFrame>
      <div className="flex flex-col items-center gap-1.5">
        <Mail className="w-9 h-9 text-emerald-500" strokeWidth={1.5} />
        <div className="h-1.5 w-20 rounded-full bg-black/10 dark:bg-white/15" />
        <div className="h-1.5 w-14 rounded-full bg-black/10 dark:bg-white/15" />
      </div>
    </BrowserFrame>
  )
}


// ==========================================
// PAGE
// ==========================================

type Mode = 'credential' | 'otp' | 'google'

const PHASE_LOOK: Record<ElectionPhase, { label: string; chip: string; dot: string }> = {
  live: { label: 'Voting is open', chip: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 ring-emerald-500/30', dot: 'bg-emerald-500' },
  upcoming: { label: 'Opens soon', chip: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 ring-amber-500/30', dot: 'bg-amber-500' },
  waiting: { label: 'Waiting to open', chip: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 ring-sky-500/30', dot: 'bg-sky-500' },
  suspended: { label: 'Voting suspended', chip: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 ring-rose-500/30', dot: 'bg-rose-500' },
  closed: { label: 'Voting has closed', chip: 'bg-slate-500/15 text-slate-600 dark:text-slate-300 ring-slate-500/30', dot: 'bg-slate-400' },
}

const SECTIONS = [
  { id: 'before', label: 'Before you start' },
  { id: 'steps', label: 'Step by step' },
  { id: 'rules', label: 'Ballot rules' },
  { id: 'help', label: 'If something goes wrong' },
] as const

function VotingInstructions({ election }: any) {
  const { isDark, toggle } = useTheme()
  const now = useNow()
  const raw = (election?.authMode || 'credential').toLowerCase()
  const mode: Mode = raw === 'google' ? 'google' : raw === 'otp' || raw === 'aotp' ? 'otp' : 'credential'
  const userLabel: string = election?.placeholder?.username || 'Username'
  const passLabel: string = election?.placeholder?.password || 'Password'
  const u = userLabel.toLowerCase()
  const p = passLabel.toLowerCase()
  const phase = electionPhase(election, now)
  const look = PHASE_LOOK[phase]
  const start = election.startAt ? new Date(election.startAt) : null
  const end = election.endAt ? new Date(election.endAt) : null
  const canLookUp = mode !== 'google' && election.showFeed && !['staged', 'ended'].includes(election.status)

  const countdown =
    phase === 'live' && end ? `Closes in ${shortDuration(end.getTime() - now.getTime())} · ${moment.utc(end).format('HH:mm [GMT]')}`
    : phase === 'upcoming' && start ? `Opens in ${shortDuration(start.getTime() - now.getTime())} · ${moment.utc(start).format('HH:mm [GMT]')}`
    : phase === 'waiting' ? 'The organiser will open voting shortly'
    : phase === 'suspended' ? 'Voting is on hold'
    : phase === 'closed' && end ? `Closed ${moment.utc(end).format('D MMM YYYY, HH:mm [GMT]')}`
    : null

  const signInMethod = {
    credential: { icon: KeyRound, title: `${userLabel} & ${passLabel}`, text: 'Sent to you by the election administrator' },
    otp: { icon: Smartphone, title: `${userLabel} & SMS code`, text: 'Code goes to your registered phone' },
    google: { icon: Mail, title: 'Google account', text: 'The email on the voters register' },
  }[mode]

  const needs = [
    ...(mode === 'credential' ? [{ icon: KeyRound, title: `Your ${u} and ${p}`, text: `The election administrator sends these to you, usually by SMS. Keep the message handy.` }] : []),
    ...(mode === 'otp' ? [{ icon: Smartphone, title: `Your ${u} and registered phone`, text: `You'll enter your ${u} and the phone number on the voters register, then the code sent to that phone by SMS.` }] : []),
    ...(mode === 'google' ? [{ icon: Mail, title: 'The right Google account', text: 'Sign in with the Google account whose email address is on the voters register. Other accounts are turned away.' }] : []),
    { icon: MonitorSmartphone, title: 'Any phone, tablet or computer', text: 'It works in any modern browser. There is no app to install.' },
    { icon: Wifi, title: 'A steady connection', text: 'Your choices are only saved when you submit, so finish in one sitting.' },
    { icon: EyeOff, title: 'A private moment', text: 'Your vote is secret. Vote where no one can see your screen.' },
  ]

  const signInStep = {
    credential: {
      title: `Sign in with your ${u} and ${p}`,
      description: `Enter the ${u} and ${p} the administrator sent you, then continue.`,
      tips: [`Capital letters and spaces in your ${u} don't matter; your ${p} must be typed exactly as sent.`, ...(canLookUp ? [`Forgot your ${u}? Look it up by name on the voters register.`] : [])],
      icon: KeyRound,
      visual: <CredentialSignInVisual userLabel={userLabel} passLabel={passLabel} />,
    },
    otp: {
      title: `Enter your ${u} and phone, then your code`,
      description: `Type your ${u} and the phone number on the voters register. A voting code is sent to that phone by SMS. Enter it to open your ballot.`,
      tips: ['Your code is sent once. If you already got an SMS invitation for this election, the code is in it.', 'Use the same phone number the organisers have on the register.'],
      icon: Smartphone,
      visual: <OtpSignInVisual userLabel={userLabel} />,
    },
    google: {
      title: 'Sign in with Google',
      description: 'Tap "Login with Google Account" and choose the account registered for this election. There is no password to remember.',
      tips: ['If you have several Google accounts, pick the one with the email the organisers have on the register.'],
      icon: BadgeCheck,
      visual: <GoogleSignInVisual />,
    },
  }[mode]

  const steps: { title: string; description: string; tips: string[]; icon: any; visual: React.ReactNode }[] = [
    {
      title: 'Open the voting page',
      description: `Use the link shared with you for ${election.title}, or the button at the top of this guide.`,
      tips: ['Check the address begins with heravote.com before you sign in.'],
      icon: Search,
      visual: <LinkVisual url={`heravote.com/vote/election?page=${election.tag}`} />,
    },
    signInStep,
    {
      title: 'Choose your candidates',
      description: 'Positions come one at a time. Tap the candidate you want for each one, then move to the next.',
      tips: ["Don't want to choose for a position? Abstain. It's recorded as an abstention, not as a vote for anyone."],
      icon: ListChecks,
      visual: <BallotVisual />,
    },
    {
      title: 'Review, then cast your ballot',
      description: 'A summary shows every choice you made. Go back and change anything you like, then press Confirm & Cast Ballot.',
      tips: ['Once cast, your ballot is final. You cannot change it or vote again.'],
      icon: ShieldCheck,
      visual: <ReviewVisual />,
    },
    mode === 'google'
      ? {
          title: 'Check your email receipt',
          description: 'A confirmation appears on screen, and a receipt with your submission details is emailed to your Google address.',
          tips: ['No email after a few minutes? Check your spam or promotions folder.'],
          icon: Send,
          visual: <ReceiptVisual />,
        }
      : {
          title: "You're done",
          description: 'A confirmation appears on screen the moment your ballot is recorded. Thank you for voting!',
          tips: [],
          icon: CheckCircle2,
          visual: <SuccessVisual />,
        },
  ]

  const rules = [
    { icon: Vote, title: 'One ballot per voter', text: 'After you cast your ballot, you cannot sign in to vote again.' },
    { icon: Lock, title: 'Nothing is saved until you cast', text: 'Close the page before the final step and nothing is recorded. Sign in again and start over.' },
    { icon: UserRoundX, title: 'Abstaining is allowed', text: 'You can skip any position. It counts as an abstention.' },
    { icon: EyeOff, title: 'Your choices are secret', text: 'Your selections are stored without your name or voter ID attached.' },
    { icon: FileSignature, title: 'Every ballot is signed', text: 'Each recorded choice carries a digital signature, so tampering would show.' },
    { icon: Clock3, title: 'An hour to finish', text: 'After signing in you have up to an hour to cast your ballot; after that, sign in again.' },
  ]

  const help = [
    ...(mode !== 'google' ? [{
      q: 'It says my details are incorrect',
      a: mode === 'otp'
        ? `Check your ${u} and that the phone number is the one on the voters register. Capital letters and spaces in your ${u} don't matter.`
        : `Check your ${u} and type your ${p} exactly as it was sent to you. Capital letters and spaces in your ${u} don't matter, but they do in your ${p}.`,
    }] : []),
    { q: 'It says "Too many failed attempts"', a: 'Sign-in pauses for 15 minutes after repeated wrong attempts, to protect your vote. Wait, then try again carefully.' },
    ...(mode === 'otp' ? [{ q: "I didn't get my code", a: 'The code is sent once, to the phone number on the register. If you received an SMS invitation for this election, look for the code there. Still nothing? Contact the election administrator.' }] : []),
    ...(mode === 'google' ? [{ q: "My Google account isn't accepted", a: "Only the email on the voters register can vote. Sign out of Google, choose the right account, or ask the administrator which email they have for you." }] : []),
    ...(canLookUp ? [{ q: `I forgot my ${u}`, a: `Search the voters register by your name to find it.`, link: true }] : []),
    { q: 'It says I have already voted', a: 'A ballot has already been cast with your details. If that was not you, tell the election administrator right away.' },
    { q: 'The page says voting is not open', a: start && end ? `Voting runs from ${moment.utc(start).format('D MMM YYYY, HH:mm [GMT]')} to ${moment.utc(end).format('D MMM YYYY, HH:mm [GMT]')}, once the organiser opens it.` : 'Voting is only possible once the organiser opens the election.' },
    { q: 'My connection dropped while voting', a: "If you hadn't pressed Confirm & Cast Ballot, nothing was recorded: sign in and vote again. If you had, your ballot counts, and signing in again will say you have already voted." },
  ]

  const ctaLabel = phase === 'live' ? 'Start voting' : phase === 'closed' ? 'View the election page' : 'Go to the sign-in page'

  return (
    <div className="min-h-screen bg-[#f3f5fa] dark:bg-[#0a192a] text-[#0a192a] dark:text-white transition-colors duration-300 print:bg-white print:text-black">
      {/* Toolbar */}
      <div className="sticky top-0 z-30 print:hidden backdrop-blur-md bg-[#f3f5fa]/80 dark:bg-[#0a192a]/80 border-b border-black/5 dark:border-white/10">
        <div className="max-w-6xl mx-auto px-4 sm:px-8 h-14 flex items-center justify-between gap-3">
          <Link
            to="/vote/election"
            search={{ page: election.tag }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-black/55 dark:text-white/55 hover:text-purple-500 dark:hover:text-purple-300 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to sign in
          </Link>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-xs font-medium text-black/55 dark:text-white/55 hover:text-purple-500 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            >
              <Printer className="w-4 h-4" /> <span className="max-[30rem]:hidden">Print guide</span>
            </button>
            <button
              type="button"
              onClick={toggle}
              aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
              className="p-2 rounded-lg text-black/55 dark:text-white/55 hover:text-purple-500 dark:hover:text-white hover:bg-black/5 dark:hover:bg-white/10 transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Hero */}
      <header className="relative overflow-hidden border-b border-black/5 dark:border-white/10 print:border-0">
        <div aria-hidden className="pointer-events-none absolute inset-0 print:hidden">
          <div className="absolute -top-32 left-1/2 h-80 w-[42rem] -translate-x-1/2 rounded-full bg-purple-500/20 blur-3xl" />
          <div className="absolute -bottom-40 -right-20 h-72 w-72 rounded-full bg-emerald-400/10 blur-3xl" />
          <div className="absolute inset-0 opacity-[0.35] dark:opacity-[0.25] [background-image:radial-gradient(currentColor_1px,transparent_1px)] [background-size:22px_22px] text-black/10 dark:text-white/10 [mask-image:linear-gradient(to_bottom,black,transparent)]" />
        </div>

        <div className="relative max-w-6xl mx-auto px-4 sm:px-8 pt-12 pb-10 sm:pt-16 sm:pb-14 print:pt-2 print:pb-4">
          <div className="flex flex-col items-center text-center gap-4">
            {election.imageUrl ? (
              <img
                src={election.imageUrl}
                alt=""
                className="h-20 w-20 rounded-2xl bg-white object-contain p-1 shadow-xl shadow-black/10 dark:shadow-black/40 ring-1 ring-black/5 dark:ring-white/10"
              />
            ) : (
              <div className="w-20 h-20 rounded-2xl bg-purple-500 flex items-center justify-center text-white text-2xl font-bold shadow-xl">
                {election.title?.charAt(0)?.toUpperCase()}
              </div>
            )}
            <span className="inline-flex items-center gap-2 rounded-full bg-white/70 dark:bg-white/5 px-3 py-1 text-[11px] font-bold uppercase tracking-[0.18em] text-purple-600 dark:text-purple-300 ring-1 ring-black/5 dark:ring-white/10">
              <ShieldCheck className="h-3.5 w-3.5" /> Official voter guide
            </span>
            <h1 style={{ fontFamily: "'Fraunces', serif" }} className="max-w-3xl text-3xl sm:text-5xl font-medium tracking-tight text-balance leading-[1.1]">
              How to vote in <span className="text-purple-600 dark:text-purple-300">{election.title}</span>
            </h1>
            <p className="max-w-xl text-sm sm:text-base text-black/60 dark:text-white/60 text-pretty">
              Everything you need to cast your ballot with confidence, in five short steps. It takes just a few minutes.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-2 print:hidden">
              <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ring-1 ${look.chip}`}>
                <span className="relative flex h-2 w-2">
                  {phase === 'live' && <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-70 ${look.dot}`} />}
                  <span className={`relative inline-flex h-2 w-2 rounded-full ${look.dot}`} />
                </span>
                {look.label}
              </span>
              {countdown && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-black/5 dark:bg-white/5 px-3 py-1.5 text-xs font-medium text-black/70 dark:text-white/70" suppressHydrationWarning>
                  <TimerReset className="h-3.5 w-3.5" /> {countdown}
                </span>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center justify-center gap-3 print:hidden">
              <Link
                to="/vote/election"
                search={{ page: election.tag }}
                className="group inline-flex items-center gap-2 rounded-full bg-purple-600 hover:bg-purple-500 text-white text-sm font-semibold px-6 py-3 shadow-lg shadow-purple-600/25 transition-all active:scale-[0.97]"
              >
                {ctaLabel}
                <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
              </Link>
              <a href="#steps" className="inline-flex items-center gap-1.5 rounded-full px-5 py-3 text-sm font-semibold text-black/70 dark:text-white/75 ring-1 ring-black/10 dark:ring-white/15 hover:bg-black/5 dark:hover:bg-white/5 transition-colors">
                Read the steps <ChevronDown className="h-4 w-4" />
              </a>
            </div>
          </div>

          {/* Key facts */}
          <dl className="mt-10 grid gap-3 min-[40rem]:grid-cols-3 print:mt-4">
            <Fact icon={CalendarClock} label="Voting window">
              {start ? moment.utc(start).format('D MMM, HH:mm [GMT]') : 'Set by the organiser'}
              {end && <span className="block text-xs font-normal text-black/50 dark:text-white/50">until {moment.utc(end).format('D MMM YYYY, HH:mm [GMT]')}</span>}
            </Fact>
            <Fact icon={signInMethod.icon} label="How you sign in">
              {signInMethod.title}
              <span className="block text-xs font-normal text-black/50 dark:text-white/50">{signInMethod.text}</span>
            </Fact>
            <Fact icon={MonitorSmartphone} label="Where to vote">
              Any device, any browser
              <span className="block text-xs font-normal text-black/50 dark:text-white/50">No app or download needed</span>
            </Fact>
          </dl>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-4 sm:px-8 py-12 sm:py-16 print:py-4 grid gap-10 min-[64rem]:grid-cols-[13rem_minmax(0,1fr)] min-[64rem]:gap-14">
        {/* On this page */}
        <nav aria-label="On this page" className="max-[64rem]:hidden print:hidden">
          <div className="sticky top-24">
            <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-black/40 dark:text-white/40">On this page</p>
            <ol className="mt-3 space-y-1 border-l border-black/10 dark:border-white/10">
              {SECTIONS.map((s, i) => (
                <li key={s.id}>
                  <a href={`#${s.id}`} className="-ml-px flex items-center gap-2 border-l-2 border-transparent py-1.5 pl-3 text-sm text-black/60 dark:text-white/60 hover:border-purple-500 hover:text-purple-600 dark:hover:text-purple-300 transition-colors">
                    <span className="font-mono text-[11px] text-black/35 dark:text-white/35">0{i + 1}</span> {s.label}
                  </a>
                </li>
              ))}
            </ol>
            <Link
              to="/vote/election"
              search={{ page: election.tag }}
              className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-purple-600 hover:bg-purple-500 px-4 py-2.5 text-sm font-semibold text-white transition-colors"
            >
              {ctaLabel} <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </nav>

        <main className="min-w-0 flex flex-col gap-16 print:gap-6">
          {/* Before you start */}
          <Section id="before" index={1} title="Before you start" lead="Have these ready and voting takes only a few minutes.">
            <ul className="grid gap-3 min-[40rem]:grid-cols-2">
              {needs.map((n) => (
                <li key={n.title} className="flex gap-3 rounded-2xl bg-white dark:bg-white/[0.04] p-4 ring-1 ring-black/5 dark:ring-white/10 print:ring-black/20 print:break-inside-avoid">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-300">
                    <n.icon className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold">{n.title}</p>
                    <p className="mt-0.5 text-sm leading-relaxed text-black/60 dark:text-white/60">{n.text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Section>

          {/* Steps */}
          <Section id="steps" index={2} title="Step by step" lead={`${steps.length} steps from opening the page to a recorded ballot.`}>
            <ol className="relative flex flex-col gap-5">
              {steps.map((step, i) => {
                const Icon = step.icon
                const isLast = i === steps.length - 1
                return (
                  <li key={step.title} className="relative pl-14 sm:pl-16 print:break-inside-avoid">
                    {!isLast && (
                      <span aria-hidden className="absolute left-[1.2rem] sm:left-[1.45rem] top-12 bottom-[-1.25rem] w-px bg-gradient-to-b from-purple-500/40 to-purple-500/0 print:hidden" />
                    )}
                    <span
                      style={{ fontFamily: "'Fraunces', serif" }}
                      className="absolute left-0 top-0 flex h-10 w-10 sm:h-12 sm:w-12 items-center justify-center rounded-2xl bg-purple-600 text-lg sm:text-xl font-medium text-white shadow-lg shadow-purple-600/25 print:shadow-none"
                    >
                      {i + 1}
                    </span>
                    <article className="rounded-2xl bg-white dark:bg-white/[0.04] ring-1 ring-black/5 dark:ring-white/10 print:ring-black/20 overflow-hidden">
                      <div className="grid gap-5 p-5 min-[48rem]:grid-cols-[minmax(0,1fr)_16rem] min-[48rem]:items-center">
                        <div className="min-w-0">
                          <h3 className="flex items-center gap-2 text-base sm:text-lg font-semibold tracking-tight">
                            <Icon className="h-4 w-4 shrink-0 text-purple-600 dark:text-purple-300" />
                            {step.title}
                          </h3>
                          <p className="mt-1.5 text-sm leading-relaxed text-black/65 dark:text-white/65 text-pretty">{step.description}</p>
                          {step.tips.length > 0 && (
                            <ul className="mt-3 space-y-1.5">
                              {step.tips.map((tip) => (
                                <li key={tip} className="flex items-start gap-2 rounded-lg bg-purple-500/[0.07] px-3 py-2 text-xs leading-relaxed text-black/70 dark:text-white/70">
                                  <CheckCircle2 className="mt-px h-3.5 w-3.5 shrink-0 text-purple-600 dark:text-purple-300" />
                                  <span>{tip}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        <div className="h-36 w-full print:hidden">{step.visual}</div>
                      </div>
                    </article>
                  </li>
                )
              })}
            </ol>
          </Section>

          {/* Rules */}
          <Section id="rules" index={3} title="Ballot rules" lead="How your vote is handled, and what you can and can't do.">
            <ul className="grid gap-3 min-[40rem]:grid-cols-2 min-[80rem]:grid-cols-3">
              {rules.map((r) => (
                <li key={r.title} className="rounded-2xl bg-white dark:bg-white/[0.04] p-4 ring-1 ring-black/5 dark:ring-white/10 print:ring-black/20 print:break-inside-avoid">
                  <r.icon className="h-5 w-5 text-purple-600 dark:text-purple-300" />
                  <p className="mt-3 text-sm font-semibold">{r.title}</p>
                  <p className="mt-1 text-sm leading-relaxed text-black/60 dark:text-white/60">{r.text}</p>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex gap-3 rounded-2xl bg-amber-500/10 p-4 ring-1 ring-amber-500/25 print:break-inside-avoid">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-300" />
              <p className="text-sm leading-relaxed text-black/75 dark:text-white/80">
                <b className="font-semibold">Never share your {mode === 'google' ? 'Google sign-in' : mode === 'otp' ? 'voting code' : `${u} or ${p}`}.</b>{' '}
                Anyone who has it can cast your ballot, and once cast it can't be undone. Election staff will never ask you for it.
              </p>
            </div>
          </Section>

          {/* Help */}
          <Section id="help" index={4} title="If something goes wrong" lead="Quick fixes for the most common problems.">
            <div className="divide-y divide-black/5 dark:divide-white/10 overflow-hidden rounded-2xl bg-white dark:bg-white/[0.04] ring-1 ring-black/5 dark:ring-white/10 print:ring-black/20">
              {help.map((h) => (
                <HelpItem key={h.q} question={h.q}>
                  {h.a}
                  {'link' in h && h.link && (
                    <>
                      {' '}
                      <Link to="/vote/register/$electionTag" params={{ electionTag: election.tag }} className="font-semibold text-purple-600 dark:text-purple-300 hover:underline">
                        Open the voters register
                      </Link>
                    </>
                  )}
                </HelpItem>
              ))}
            </div>
          </Section>

          {/* Closing call to action */}
          <section className="relative overflow-hidden rounded-3xl bg-[#0a192a] dark:bg-white/[0.06] px-6 py-10 text-center ring-1 ring-white/10 print:hidden">
            <div aria-hidden className="absolute -top-24 left-1/2 h-56 w-96 -translate-x-1/2 rounded-full bg-purple-500/30 blur-3xl" />
            <div className="relative flex flex-col items-center gap-3">
              <Vote className="h-8 w-8 text-purple-300" />
              <h2 style={{ fontFamily: "'Fraunces', serif" }} className="text-2xl sm:text-3xl font-medium text-[#fff]">
                {phase === 'closed' ? 'This election has closed' : 'Ready to make your voice count?'}
              </h2>
              <p className="max-w-md text-sm text-[#fff]/70" suppressHydrationWarning>
                {phase === 'live' ? `Voting is open now${countdown ? `. ${countdown.toLowerCase()}` : ''}.` : phase === 'closed' ? 'Thank you to everyone who voted.' : phase === 'suspended' ? SUSPENDED_MESSAGE : 'Keep this guide handy and come back when voting opens.'}
              </p>
              {phase !== 'closed' && (
                <Link
                  to="/vote/election"
                  search={{ page: election.tag }}
                  className="group mt-2 inline-flex items-center gap-2 rounded-full bg-[#E3F09B] hover:bg-[#c0ff14] px-7 py-3 text-sm font-bold text-[#131313] transition-all active:scale-[0.97]"
                >
                  {ctaLabel} <ArrowRight className="h-4 w-4 group-hover:translate-x-0.5 transition-transform" />
                </Link>
              )}
            </div>
          </section>
        </main>
      </div>
    </div>
  )
}

function Fact({ icon: Icon, label, children }: { icon: React.ComponentType<{ className?: string }>; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-white/80 dark:bg-white/[0.04] p-4 ring-1 ring-black/5 dark:ring-white/10 backdrop-blur-sm print:ring-black/20">
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-purple-500/10 text-purple-600 dark:text-purple-300">
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0 text-left">
        <dt className="text-[11px] font-bold uppercase tracking-[0.14em] text-black/45 dark:text-white/45">{label}</dt>
        <dd className="mt-0.5 text-sm font-semibold">{children}</dd>
      </div>
    </div>
  )
}

function Section({ id, index, title, lead, children }: { id: string; index: number; title: string; lead: string; children: React.ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-20">
      <p className="font-mono text-xs font-semibold text-purple-600 dark:text-purple-300">0{index}</p>
      <h2 id={`${id}-title`} style={{ fontFamily: "'Fraunces', serif" }} className="mt-1 text-2xl sm:text-3xl font-medium tracking-tight">
        {title}
      </h2>
      <p className="mt-1.5 mb-6 text-sm text-black/55 dark:text-white/55">{lead}</p>
      {children}
    </section>
  )
}

/** An expandable answer; printing shows every answer. */
function HelpItem({ question, children }: { question: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  const id = `help-${question.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
  return (
    <div className="print:break-inside-avoid">
      <h3>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
          className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold hover:bg-black/[0.02] dark:hover:bg-white/[0.03] transition-colors"
        >
          {question}
          <ChevronDown className={`h-4 w-4 shrink-0 text-black/40 dark:text-white/40 transition-transform duration-200 print:hidden ${open ? 'rotate-180' : ''}`} />
        </button>
      </h3>
      <div id={id} className={`${open ? 'block' : 'hidden'} print:block px-5 pb-4 -mt-1 text-sm leading-relaxed text-black/65 dark:text-white/65`}>
        {children}
      </div>
    </div>
  )
}
