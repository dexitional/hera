import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { ArrowLeft, History } from 'lucide-react'
import { ActivityLog } from '#/components/admin/ActivityLog'

export const Route = createFileRoute('/admin/activity/')({
  beforeLoad: ({ context }: any) => {
    if (context?.user?.role !== 'super') throw redirect({ to: '/admin' })
  },
  head: () => ({ meta: [{ title: 'Activity Log | Heravote' }] }),
  component: ActivityPage,
})

function ActivityPage() {
  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <Link to="/admin/users" className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 transition-colors hover:text-white">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to Users Registry
      </Link>
      <div className="rounded-xl border border-zinc-800 bg-[#0a192a]/50 p-6">
        <h1 className="flex items-center gap-2 text-xl font-bold tracking-tight text-white">
          <History className="h-5 w-5 text-purple-400" /> Activity Log
        </h1>
        <p className="mt-1 text-xs text-zinc-400">
          Every sign-in, account change and admin action on the platform, plus what nominees do in their portal (sign-ins, profile updates, shares and chat), newest first. Times are GMT. Open a user to see only their activity.
        </p>
      </div>
      <ActivityLog />
    </div>
  )
}
