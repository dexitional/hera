import { createFileRoute, Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { CheckCircle2, Loader2, MailX } from 'lucide-react'
import OptOutCard from '#/components/campaigns/OptOutCard'
import { readUnsubscribeLinkFn, unsubscribeByLinkFn } from '#/server/campaigns'

// From the link in a campaign email. Asks to confirm rather than
// unsubscribing on page load, so email link scanners can't unsubscribe anyone.
export const Route = createFileRoute('/unsubscribe')({
  validateSearch: (s: Record<string, unknown>) => ({ t: typeof s.t === 'string' ? s.t : undefined }),
  head: () => ({ meta: [{ title: 'Unsubscribe | Heravote' }, { name: 'robots', content: 'noindex' }] }),
  component: Unsubscribe,
})

function Unsubscribe() {
  const { t } = Route.useSearch()
  const { data, isLoading } = useQuery({ queryKey: ['unsubscribe-link', t], queryFn: () => readUnsubscribeLinkFn({ data: { t } } as any), enabled: !!t })
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle')
  const [error, setError] = useState<string | null>(null)

  const confirm = async () => {
    setError(null); setState('busy')
    try { await unsubscribeByLinkFn({ data: { t } } as any); setState('done') }
    catch (e: any) { setError(e?.message ?? 'Something went wrong. Please try again.'); setState('idle') }
  }

  if (state === 'done') {
    return (
      <OptOutCard icon={<CheckCircle2 className="h-6 w-6" />} title="You're unsubscribed">
        <p>We won't send {data?.valid ? data.shown : 'you'} any more campaign {data?.valid && data.channel === 'sms' ? 'texts' : 'emails'}. You'll still get messages you need, like voting codes and receipts.</p>
        <Link to="/" className="mt-5 inline-flex text-sm font-semibold text-purple-300 hover:text-white">Back to Heravote</Link>
      </OptOutCard>
    )
  }
  if (!t || (!isLoading && !data?.valid)) {
    return (
      <OptOutCard icon={<MailX className="h-6 w-6" />} title="Link not valid">
        <p>This unsubscribe link is incomplete or has been changed. Use the link at the bottom of our latest email.</p>
        <p className="mt-3">For text messages, you can opt out at <Link to="/stop" className="font-semibold text-purple-300 hover:text-white">heravote.com/stop</Link>.</p>
      </OptOutCard>
    )
  }
  return (
    <OptOutCard icon={<MailX className="h-6 w-6" />} title="Unsubscribe from campaigns?">
      <p>
        {isLoading ? 'Checking your link…' : <>Stop sending Heravote news and offers to <b className="text-white">{data?.valid ? data.shown : ''}</b>?</>}
      </p>
      <p className="mt-2 text-xs text-white/45">Voting codes, receipts and account emails aren't affected.</p>
      {error && <p role="alert" className="mt-3 text-xs text-rose-300">{error}</p>}
      <button type="button" onClick={confirm} disabled={isLoading || state === 'busy'} className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-[#E3F09B] px-5 py-3.5 text-sm font-bold text-[#131313] transition-all hover:bg-[#c0ff14] active:scale-[0.98] disabled:opacity-50">
        {state === 'busy' && <Loader2 className="h-4 w-4 animate-spin" />} Yes, unsubscribe me
      </button>
    </OptOutCard>
  )
}
