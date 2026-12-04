import { createFileRoute, Link, redirect } from '@tanstack/react-router'
import { useEffect } from 'react'
import { ArrowLeft, Printer } from 'lucide-react'
import moment from 'moment'
import { actorLabel, categoryLabel, describeDevice, normalizeActivityFilters } from '#/lib/activity'
import { getActivityPrintFn } from '#/server/activity-admin'
import { PanelSkeleton } from '#/components/ui/skeleton'

type PrintSearch = { userId?: string; category?: string; from?: string; to?: string; search?: string; auto?: string }

export const Route = createFileRoute('/admin/activity/print')({
  validateSearch: (s: Record<string, unknown>): PrintSearch => ({
    ...normalizeActivityFilters(s),
    auto: s.auto === '1' || s.auto === 1 ? '1' : undefined,
  }),
  beforeLoad: ({ context }: any) => {
    if (context?.user?.role !== 'super') throw redirect({ to: '/admin' })
  },
  loaderDeps: ({ search }) => normalizeActivityFilters(search),
  loader: ({ deps }) => getActivityPrintFn({ data: deps } as any),
  head: () => ({ meta: [{ title: 'Activity Log (print) | Heravote' }, { name: 'robots', content: 'noindex' }] }),
  pendingComponent: () => <PanelSkeleton />,
  component: ActivityPrintPage,
})

function ActivityPrintPage() {
  const log = Route.useLoaderData()
  const { auto, userId } = Route.useSearch()
  const fmt = (d: Date | string) => moment.utc(d).format('YYYY-MM-DD HH:mm:ss')

  // Opened from "Print log": bring up the print dialog straight away.
  useEffect(() => {
    if (!auto) return
    const t = setTimeout(() => window.print(), 400)
    return () => clearTimeout(t)
  }, [auto])

  return (
    <div className="print-page min-h-screen bg-zinc-900 py-8 print:bg-white print:py-0">
      <style>{`
        @media print {
          @page { size: A4 landscape; margin: 10mm; }
          html, body, #dashboard-shell, #dashboard-content, .print-page { background: #ffffff !important; }
          #dashboard-content { padding: 0 !important; }
          .print-sheet { border: none !important; border-radius: 0 !important; box-shadow: none !important; padding: 0 !important; max-width: none !important; }
          thead { display: table-header-group; }
          tr { break-inside: avoid; }
        }
      `}</style>

      <div className="mx-auto mb-5 flex max-w-6xl items-center justify-between px-4 print:hidden">
        <Link to="/admin/activity" className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-400 hover:text-white">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Activity Log
        </Link>
        <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-4 py-2 text-xs font-semibold text-white hover:bg-zinc-700">
          <Printer className="h-3.5 w-3.5" /> Print / Save as PDF
        </button>
      </div>

      <div className="print-sheet mx-auto max-w-6xl rounded-2xl bg-white p-6 text-zinc-900 shadow-2xl sm:p-8">
        <header className="mb-5 flex flex-col gap-3 border-b-2 border-zinc-900 pb-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-widest text-zinc-500">Heravote</p>
            <h1 className="text-xl font-extrabold tracking-tight">{log.userLabel ? `Activity log: ${log.userLabel}` : 'Platform activity log'}</h1>
            <p className="mt-1 text-xs text-zinc-600">{log.filters}</p>
          </div>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[11px] text-zinc-600">
            <dt className="font-semibold">Generated</dt><dd>{fmt(log.generatedAt)} GMT</dd>
            <dt className="font-semibold">By</dt><dd>{log.generatedBy}</dd>
            <dt className="font-semibold">Entries</dt>
            <dd>{log.total > log.rows.length ? `Latest ${log.rows.length.toLocaleString()} of ${log.total.toLocaleString()}` : log.total.toLocaleString()}</dd>
          </dl>
        </header>

        {log.total > log.rows.length && (
          <p className="mb-4 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Only the latest {log.limit.toLocaleString()} entries fit in a printout. Narrow the dates, or use Export Excel for the full log.
          </p>
        )}

        {log.rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-zinc-500">No activity matches these filters.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[11px] leading-snug">
              <thead>
                <tr className="border-b border-zinc-400 text-[10px] uppercase tracking-wider text-zinc-600">
                  <th className="py-2 pr-3 font-bold">Date (GMT)</th>
                  {!log.userLabel && <th className="py-2 pr-3 font-bold">User</th>}
                  <th className="py-2 pr-3 font-bold">Category</th>
                  <th className="py-2 pr-3 font-bold">Activity</th>
                  <th className="py-2 pr-3 font-bold">IP address</th>
                  <th className="py-2 font-bold">Device</th>
                </tr>
              </thead>
              <tbody>
                {log.rows.map((r) => (
                  <tr key={r.id} className="border-b border-zinc-200 align-top">
                    <td className="whitespace-nowrap py-1.5 pr-3 font-mono">{fmt(r.createdAt)}</td>
                    {!log.userLabel && (
                      <td className="py-1.5 pr-3">
                        <span className="block font-semibold">{actorLabel(r)}</span>
                        {r.actorEmail && r.actorName && <span className="block text-zinc-500">{r.actorEmail}</span>}
                      </td>
                    )}
                    <td className="whitespace-nowrap py-1.5 pr-3">{categoryLabel(r.category)}</td>
                    <td className="py-1.5 pr-3">
                      {r.summary}
                      {userId && r.userId && r.userId !== userId && <span className="text-zinc-500"> · by {actorLabel(r)}</span>}
                    </td>
                    <td className="whitespace-nowrap py-1.5 pr-3 font-mono">{r.ipAddress ?? ''}</td>
                    <td className="whitespace-nowrap py-1.5">{describeDevice(r.userAgent)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <footer className="mt-6 border-t border-zinc-200 pt-3 text-center text-[10px] text-zinc-400">
          Heravote activity log · generated {fmt(log.generatedAt)} GMT · confidential
        </footer>
      </div>
    </div>
  )
}
