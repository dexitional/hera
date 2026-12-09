import { useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle, CheckCircle2, Clock, Coins, Loader2, MessageSquareText, Send, ShoppingCart, Sparkles, Users, Wand2, X, XCircle,
} from 'lucide-react'
import moment from 'moment'
import { formatMoney } from '#/lib/money'
import PortionPicker from '#/components/PortionPicker'
import { portionLabel, portionProblem, portionSize, type AudiencePortion } from '#/lib/campaigns'
import {
  CONTACT_SOURCE_LABELS, formatCredits, MAX_SMS_SEGMENTS, smsCredits, smsLength, smsMessageProblem, toPlainSms,
  type ContactSource, type SmsTemplate,
} from '#/lib/bulk-sms'

// Bulk SMS building blocks shared by the organiser's page and the nominee
// portal. Written with the admin's dark utility classes (the admin maps them
// for its light theme; the portal is always dark). `panel` styles the boxes.

export const errorText = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Please try again.')

const field = 'w-full rounded-lg border border-zinc-700 bg-[#0a192a]/50 px-3 py-2 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-purple-500'
const smallLabel = 'block text-[11px] font-bold uppercase tracking-wider text-zinc-500'
const primary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-purple-600 px-4 py-2 text-sm font-semibold text-white hover:bg-purple-500 disabled:opacity-50'
const secondary = 'inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50'

// ---------------------------------------------------------------------------
// Credits and buying bundles
// ---------------------------------------------------------------------------

export type Bundle = { id: string; name: string; credits: number; price: number }
export type CreditRequest = {
  id: string; bundleName: string; credits: number; price: number; note: string | null; status: string
  adminNote: string | null; createdAt: string | Date; handledAt: string | Date | null
}

const REQUEST_STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: 'Waiting for payment check', tone: 'border-amber-900/50 bg-amber-950/30 text-amber-300' },
  credited: { label: 'Credited', tone: 'border-emerald-900/50 bg-emerald-950/30 text-emerald-300' },
  declined: { label: 'Declined', tone: 'border-rose-900/50 bg-rose-950/30 text-rose-300' },
  cancelled: { label: 'Cancelled', tone: 'border-zinc-800 bg-zinc-900 text-zinc-500' },
}

export function CreditsPanel({ panel, balance, bundles, instructions, requests, note, onRequest, onCancel }: {
  panel: string
  balance: number
  bundles: Bundle[]
  instructions: string
  requests: CreditRequest[]
  /** A line under the balance, e.g. whose account pays. */
  note?: React.ReactNode
  onRequest: (bundleId: string, note: string) => Promise<unknown>
  onCancel: (id: string) => Promise<unknown>
}) {
  const [picked, setPicked] = useState<Bundle | null>(null)
  const [payNote, setPayNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  const submit = async () => {
    if (!picked) return
    setBusy(true); setError(null)
    try {
      await onRequest(picked.id, payNote)
      setDone(`Request sent for ${picked.name}. Your credits are added as soon as the platform admin confirms your payment.`)
      setPicked(null); setPayNote('')
    } catch (e) {
      setError(errorText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={`${panel} space-y-4 p-5`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className={smallLabel}>SMS credits</p>
          <p className="mt-1 flex items-baseline gap-2 text-3xl font-black tabular-nums text-white">
            {balance.toLocaleString('en-GH')} <span className="text-sm font-semibold text-zinc-400">credit{balance === 1 ? '' : 's'}</span>
          </p>
          <p className="mt-1 text-xs text-zinc-500">1 credit sends one SMS page (up to 160 characters) to one phone.</p>
          {note && <p className="mt-1 text-xs text-zinc-400">{note}</p>}
        </div>
        <Coins className="h-8 w-8 shrink-0 text-amber-300/70" aria-hidden />
      </div>

      {bundles.length > 0 ? (
        <div>
          <p className={`${smallLabel} mb-2`}>Buy a bundle</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {bundles.map((b) => (
              <button
                key={b.id}
                type="button"
                onClick={() => { setPicked(b); setDone(null); setError(null) }}
                aria-pressed={picked?.id === b.id}
                className={`rounded-xl border p-3 text-left transition-colors ${picked?.id === b.id ? 'border-purple-500 bg-purple-500/15' : 'border-zinc-800 bg-zinc-900/60 hover:border-zinc-600'}`}
              >
                <span className="block truncate text-xs font-semibold text-zinc-300">{b.name}</span>
                <span className="mt-1 block text-lg font-black tabular-nums text-white">{b.credits.toLocaleString('en-GH')}</span>
                <span className="block text-[11px] text-zinc-500">SMS · {formatMoney(b.price)}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <p className="text-xs text-zinc-500">No SMS bundles are on sale yet. Please contact the platform admin.</p>
      )}

      {picked && (
        <div className="space-y-3 rounded-xl border border-purple-900/50 bg-purple-950/20 p-4">
          <p className="text-sm font-semibold text-white">
            {picked.name}: {formatCredits(picked.credits)} for {formatMoney(picked.price)}
          </p>
          {instructions ? (
            <div>
              <p className={smallLabel}>How to pay</p>
              <p className="mt-1 whitespace-pre-line text-sm text-zinc-300">{instructions}</p>
            </div>
          ) : (
            <p className="text-xs text-zinc-400">Pay the platform admin as agreed, then send this request so they can credit you.</p>
          )}
          <label className="block space-y-1">
            <span className={smallLabel}>Payment reference (optional)</span>
            <input value={payNote} onChange={(e) => setPayNote(e.target.value)} maxLength={300} placeholder="e.g. MoMo transaction ID, or the number you paid from" className={field} />
          </label>
          {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={submit} disabled={busy} className={primary}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShoppingCart className="h-4 w-4" />} I've paid: request credits
            </button>
            <button type="button" onClick={() => setPicked(null)} className={secondary}>Cancel</button>
          </div>
        </div>
      )}
      {done && <p role="status" className="flex items-start gap-2 text-xs text-emerald-300"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />{done}</p>}

      {requests.length > 0 && (
        <div>
          <p className={`${smallLabel} mb-2`}>Your bundle requests</p>
          <ul className="divide-y divide-zinc-800/70 rounded-xl border border-zinc-800">
            {requests.map((r) => {
              const s = REQUEST_STATUS[r.status] ?? REQUEST_STATUS.pending
              return (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                  <div className="min-w-0">
                    <p className="font-semibold text-zinc-200">{r.bundleName} · {formatCredits(r.credits)} · {formatMoney(r.price)}</p>
                    <p className="text-zinc-500">
                      {moment.utc(r.createdAt).format('D MMM YYYY, HH:mm [GMT]')}
                      {r.adminNote ? ` · ${r.adminNote}` : ''}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${s.tone}`}>{s.label}</span>
                    {r.status === 'pending' && (
                      <button type="button" onClick={() => void onCancel(r.id)} title="Cancel this request" className="rounded p-1 text-zinc-500 hover:bg-zinc-800 hover:text-white"><X className="h-3.5 w-3.5" /></button>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </div>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Composer
// ---------------------------------------------------------------------------

export type SendGroup = { id: string; name: string; source: string; size: number }
export type SmsQuote = { recipients: number; segments: number; credits: number; people?: Record<string, number>; copyTo?: string | null }
/** Part of a group only, by group id (missing = the whole group). */
export type GroupPortions = Record<string, AudiencePortion>

export function SmsComposer({ panel, groups, templates, balance, smsReady, emptyGroups, history = [], onQuote, onSend, onSent }: {
  panel: string
  groups: SendGroup[]
  templates: (SmsTemplate & { group?: string })[]
  balance: number
  smsReady: boolean
  emptyGroups: React.ReactNode
  /** Recent sent messages: their portions mark batches already sent to a group. */
  history?: BroadcastRow[]
  onQuote: (groupIds: string[], message: string, portions: GroupPortions) => Promise<SmsQuote>
  onSend: (groupIds: string[], message: string, portions: GroupPortions) => Promise<SmsQuote>
  onSent?: () => void
}) {
  const [selected, setSelected] = useState<string[]>([])
  const [portions, setPortions] = useState<GroupPortions>({})
  const [message, setMessage] = useState('')
  const [quote, setQuote] = useState<SmsQuote | null>(null)
  const [quoting, setQuoting] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sent, setSent] = useState<string | null>(null)

  // Messages are sent as plain text, so count (and charge) that version.
  const plain = toPlainSms(message)
  const changedChars = plain !== message.trim() ? smsLength(message).unicodeChars : []
  const len = smsLength(plain)
  const problem = message.trim() ? smsMessageProblem(plain) : null
  // Portions of groups that are still ticked.
  const chosenPortions = useMemo(() => Object.fromEntries(Object.entries(portions).filter(([id]) => selected.includes(id))), [portions, selected])
  const roughPhones = groups.filter((g) => selected.includes(g.id)).reduce((n, g) => n + portionSize(chosenPortions[g.id], g.size), 0)
  const portionIssue = groups.filter((g) => selected.includes(g.id)).map((g) => portionProblem(chosenPortions[g.id], `"${g.name}"`)).find(Boolean) ?? null

  // The exact count (numbers in more than one group count once) comes from the server.
  useEffect(() => {
    setConfirming(false)
    if (!selected.length) { setQuote(null); return }
    let cancelled = false
    setQuoting(true)
    const t = setTimeout(() => {
      onQuote(selected, message, chosenPortions)
        .then((q) => { if (!cancelled) setQuote(q) })
        .catch(() => { if (!cancelled) setQuote(null) })
        .finally(() => { if (!cancelled) setQuoting(false) })
    }, 350)
    return () => { cancelled = true; clearTimeout(t) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected.join(','), message, JSON.stringify(chosenPortions)])

  const recipients = quote?.recipients ?? roughPhones
  const credits = smsCredits(len.segments, recipients)
  const short = credits > balance
  const canSend = smsReady && selected.length > 0 && Boolean(message.trim()) && !problem && !portionIssue && recipients > 0 && !short && !quoting

  const send = async () => {
    setSending(true); setError(null)
    try {
      const r = await onSend(selected, message, chosenPortions)
      setSent(`Sending to ${r.recipients.toLocaleString('en-GH')} phone${r.recipients === 1 ? '' : 's'}${r.copyTo ? ', including a copy to your phone' : ''}. ${formatCredits(r.credits)} used; any that fail are refunded.`)
      setMessage(''); setSelected([]); setPortions({}); setConfirming(false)
      onSent?.()
    } catch (e) {
      setError(errorText(e))
      setConfirming(false)
    } finally {
      setSending(false)
    }
  }

  const byGroup = useMemo(() => {
    const m = new Map<string, (SmsTemplate & { group?: string })[]>()
    for (const t of templates) m.set(t.group ?? '', [...(m.get(t.group ?? '') ?? []), t])
    return [...m]
  }, [templates])

  return (
    <section className={`${panel} space-y-5 p-5`}>
      <h2 className="flex items-center gap-2 text-sm font-bold text-white"><MessageSquareText className="h-4 w-4 text-purple-400" /> Write a message</h2>
      {!smsReady && (
        <p className="flex items-start gap-2 rounded-lg border border-amber-900/40 bg-amber-950/20 p-3 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> SMS sending isn't switched on for the platform yet. You can prepare your message and groups meanwhile.
        </p>
      )}

      {/* 1. Who */}
      <div className="space-y-2">
        <p className={smallLabel}>1. Send to</p>
        {groups.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-800 p-4 text-xs text-zinc-500">{emptyGroups}</div>
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            {groups.map((g) => {
              const on = selected.includes(g.id)
              return (
                <label key={g.id} className={`flex cursor-pointer items-center gap-3 rounded-xl border p-3 transition-colors ${on ? 'border-purple-500 bg-purple-500/10' : 'border-zinc-800 bg-zinc-900/50 hover:border-zinc-600'} ${g.size === 0 ? 'opacity-60' : ''}`}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={g.size === 0}
                    onChange={() => setSelected((s) => (on ? s.filter((x) => x !== g.id) : [...s, g.id]))}
                    className="h-4 w-4 accent-purple-500"
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-white">{g.name}</span>
                    <span className="block text-[11px] text-zinc-500">
                      {CONTACT_SOURCE_LABELS[g.source as ContactSource] ?? 'Contact list'} · {g.size.toLocaleString('en-GH')} phone{g.size === 1 ? '' : 's'}
                    </span>
                  </span>
                  <Users className="h-4 w-4 shrink-0 text-zinc-500" />
                </label>
              )
            })}
          </div>
        )}
        {groups.filter((g) => selected.includes(g.id)).map((g) => (
          <PortionPicker
            key={g.id}
            id={g.id}
            label={g.name}
            people={quote?.people?.[g.id] ?? g.size}
            portion={portions[g.id]}
            setPortion={(p) => setPortions((all) => { const next = { ...all }; if (p) next[g.id] = p; else delete next[g.id]; return next })}
            previous={history.filter((b) => b.portions?.[g.id] && b.status !== 'failed').map((b) => ({ portion: b.portions![g.id], at: b.createdAt }))}
          />
        ))}
      </div>

      {/* 2. Templates */}
      {templates.length > 0 && (
        <div className="space-y-2">
          <p className={`${smallLabel} flex items-center gap-1.5`}><Sparkles className="h-3 w-3" /> 2. Start from a ready-made message</p>
          {byGroup.map(([group, list]) => (
            <div key={group} className="space-y-1.5">
              {group && <p className="text-[11px] text-zinc-500">{group}</p>}
              <div className="flex flex-wrap gap-2">
                {list.map((t) => (
                  <button key={t.id} type="button" title={t.hint} onClick={() => setMessage(t.text)} className="rounded-full border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs font-medium text-zinc-200 hover:border-purple-500 hover:text-white">
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 3. Message */}
      <label className="block space-y-1.5">
        <span className={smallLabel}>{templates.length ? '3.' : '2.'} Message</span>
        <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={5} maxLength={1200} placeholder="Type your message, or pick a ready-made one above and edit it." className={`${field} resize-y leading-relaxed`} />
      </label>
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
        <span>
          {len.characters} character{len.characters === 1 ? '' : 's'} · {len.segments} SMS page{len.segments === 1 ? '' : 's'}
          {len.segments > 0 && ` · ${len.remaining} left on this page`}
        </span>
        <span>Up to {MAX_SMS_SEGMENTS} pages</span>
      </div>
      {changedChars.length > 0 && (
        <p className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-900/40 bg-amber-950/20 px-3 py-2 text-xs text-amber-200">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          <span>
            SMS is sent as plain text: {changedChars.map((c) => `"${c}"`).join(' ')} will be changed or left out.
          </span>
          <button type="button" onClick={() => setMessage(plain)} className="inline-flex items-center gap-1 rounded-md border border-amber-800 px-2 py-0.5 font-semibold hover:bg-amber-900/30">
            <Wand2 className="h-3 w-3" /> Show what will be sent
          </button>
        </p>
      )}
      {problem && <p className="text-xs text-rose-400">{problem}</p>}
      {!problem && portionIssue && <p className="text-xs text-rose-400">{portionIssue}</p>}

      {/* Cost */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3">
        <p className="text-xs text-zinc-300">
          {selected.length === 0 ? 'Choose who to send to.' : (
            <>
              {quoting && <Loader2 className="mr-1 inline h-3 w-3 animate-spin" />}
              <b className="text-white">{recipients.toLocaleString('en-GH')}</b> phone{recipients === 1 ? '' : 's'} × <b className="text-white">{len.segments || '–'}</b> page{len.segments === 1 ? '' : 's'} = <b className="text-white">{formatCredits(credits)}</b>
              <span className="text-zinc-500"> · you have {balance.toLocaleString('en-GH')}</span>
              {quote?.copyTo && <span className="block text-[11px] text-zinc-400" data-copy-note>Includes a copy to your own phone ({quote.copyTo}).</span>}
            </>
          )}
        </p>
        {short && <span className="text-xs font-semibold text-rose-400">Not enough credits: buy a bundle first.</span>}
      </div>

      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
      {sent && <p role="status" className="flex items-start gap-2 text-xs text-emerald-300"><CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />{sent}</p>}

      {confirming ? (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-purple-900/50 bg-purple-950/20 p-3">
          <p className="mr-auto text-sm text-white">Send this message to {recipients.toLocaleString('en-GH')} phone{recipients === 1 ? '' : 's'} for {formatCredits(credits)}?</p>
          <button type="button" onClick={send} disabled={sending} className={primary}>
            {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Yes, send now
          </button>
          <button type="button" onClick={() => setConfirming(false)} disabled={sending} className={secondary}>Not yet</button>
        </div>
      ) : (
        <button type="button" onClick={() => { setSent(null); setError(null); setConfirming(true) }} disabled={!canSend} className={primary}>
          <Send className="h-4 w-4" /> Send SMS
        </button>
      )}
    </section>
  )
}

// ---------------------------------------------------------------------------
// Sent messages
// ---------------------------------------------------------------------------

export type BroadcastRow = {
  id: string; senderType: string; senderName?: string | null; groupNames: string[]; portions?: Record<string, AudiencePortion & { name?: string }>; message: string; segments: number
  recipients: number; creditsCharged: number; creditsRefunded: number; status: string; sent: number; failed: number
  createdAt: string | Date; completedAt: string | Date | null
}

export function BroadcastList({ panel, broadcasts, showSender }: { panel: string; broadcasts: BroadcastRow[]; showSender?: boolean }) {
  return (
    <section className={`${panel} p-5`}>
      <h2 className="flex items-center gap-2 text-sm font-bold text-white"><Clock className="h-4 w-4 text-purple-400" /> Sent messages</h2>
      {broadcasts.length === 0 ? (
        <p className="mt-4 text-xs text-zinc-500">Nothing sent yet.</p>
      ) : (
        <ul className="mt-4 space-y-3">
          {broadcasts.map((b) => {
            const done = b.sent + b.failed
            const pct = b.recipients ? Math.round((done / b.recipients) * 100) : 0
            return (
              <li key={b.id} className="rounded-xl border border-zinc-800 bg-zinc-900/40 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                  <span>
                    {moment.utc(b.createdAt).format('D MMM YYYY, HH:mm [GMT]')}
                    {showSender && <> · {b.senderType === 'nominee' ? 'Nominee ' : ''}<b className="text-zinc-300">{b.senderName ?? (b.senderType === 'nominee' ? 'a nominee' : 'Organiser')}</b></>}
                    {' '}· to {b.groupNames.join(', ')}
                    {Object.values(b.portions ?? {}).map((p, i) => <span key={i} className="block text-zinc-400">{p.name ? `${p.name}: ` : ''}{portionLabel(p)}</span>)}
                  </span>
                  <StatusPill status={b.status} />
                </div>
                <p className="mt-2 whitespace-pre-line text-sm text-zinc-200 wrap-break-word">{b.message}</p>
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-400">
                  <span>{b.recipients.toLocaleString('en-GH')} phones · {b.segments} page{b.segments === 1 ? '' : 's'}</span>
                  <span className="text-emerald-400">{b.sent.toLocaleString('en-GH')} sent</span>
                  {b.failed > 0 && <span className="text-rose-400">{b.failed.toLocaleString('en-GH')} failed</span>}
                  <span>{formatCredits(b.creditsCharged - b.creditsRefunded)} used{b.creditsRefunded > 0 ? ` (${b.creditsRefunded.toLocaleString('en-GH')} refunded)` : ''}</span>
                </div>
                {b.status === 'sending' && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-800" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
                    <div className="h-full rounded-full bg-purple-500 transition-all" style={{ width: `${pct}%` }} />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

function StatusPill({ status }: { status: string }) {
  if (status === 'sending') return <span className="inline-flex items-center gap-1 rounded-full border border-purple-900/50 bg-purple-950/30 px-2 py-0.5 font-semibold text-purple-300"><Loader2 className="h-3 w-3 animate-spin" /> Sending</span>
  if (status === 'failed') return <span className="inline-flex items-center gap-1 rounded-full border border-rose-900/50 bg-rose-950/30 px-2 py-0.5 font-semibold text-rose-300"><XCircle className="h-3 w-3" /> Not sent</span>
  return <span className="inline-flex items-center gap-1 rounded-full border border-emerald-900/50 bg-emerald-950/30 px-2 py-0.5 font-semibold text-emerald-300"><CheckCircle2 className="h-3 w-3" /> Done</span>
}
