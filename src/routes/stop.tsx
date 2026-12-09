import { createFileRoute, Link } from '@tanstack/react-router'
import { useState } from 'react'
import { CheckCircle2, Loader2, MessageSquareOff, Phone } from 'lucide-react'
import OptOutCard from '#/components/campaigns/OptOutCard'
import { stopSmsFn } from '#/server/campaigns'

// Linked from the "STOP: heravote.com/stop" line on every campaign SMS.
export const Route = createFileRoute('/stop')({
  head: () => ({ meta: [{ title: 'Stop campaign texts | Heravote' }, { name: 'robots', content: 'noindex' }] }),
  component: Stop,
})

function Stop() {
  const [phone, setPhone] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null); setBusy(true)
    try { const r: any = await stopSmsFn({ data: { phone } } as any); setDone(r.shown) }
    catch (err: any) { setError(err?.message ?? 'Something went wrong. Please try again.') }
    finally { setBusy(false) }
  }

  if (done) {
    return (
      <OptOutCard icon={<CheckCircle2 className="h-6 w-6" />} title="Texts stopped">
        <p>We won't send any more campaign texts to <b className="text-white">{done}</b>. You'll still get messages you need, like voting codes and receipts.</p>
        <Link to="/" className="mt-5 inline-flex text-sm font-semibold text-purple-300 hover:text-white">Back to Heravote</Link>
      </OptOutCard>
    )
  }
  return (
    <OptOutCard icon={<MessageSquareOff className="h-6 w-6" />} title="Stop campaign texts">
      <p>Enter the phone number that got our message and we'll stop sending it news and offers.</p>
      <form onSubmit={submit} className="mt-5 space-y-3">
        <label htmlFor="stop-phone" className="block text-xs font-semibold text-white/60">Phone number</label>
        <div className="relative">
          <Phone className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/35" />
          <input id="stop-phone" type="tel" inputMode="tel" autoComplete="tel" required value={phone} onChange={(e) => { setPhone(e.target.value); setError(null) }} placeholder="e.g. 024 123 4567"
            className="block w-full rounded-2xl border border-white/10 bg-white/[0.05] py-3.5 pl-11 pr-4 text-[1rem] text-white placeholder:text-white/30 focus:border-purple-400/70 focus:outline-none focus:ring-4 focus:ring-purple-500/15" />
        </div>
        {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
        <button type="submit" disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[#E3F09B] px-5 py-3.5 text-sm font-bold text-[#131313] transition-all hover:bg-[#c0ff14] active:scale-[0.98] disabled:opacity-50">
          {busy && <Loader2 className="h-4 w-4 animate-spin" />} Stop texts to this number
        </button>
      </form>
      <p className="mt-4 text-xs text-white/45">Voting codes and receipts aren't affected.</p>
    </OptOutCard>
  )
}
