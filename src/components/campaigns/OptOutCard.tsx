import type { ReactNode } from 'react'

/** The shared shell of the /unsubscribe and /stop pages. */
export default function OptOutCard({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="relative min-h-[70vh] overflow-hidden bg-[#0a192a] text-white antialiased">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        <div className="absolute -top-40 -left-32 h-[28rem] w-[28rem] rounded-full bg-purple-600/20 blur-3xl" />
        <div className="absolute top-1/3 -right-40 h-[26rem] w-[26rem] rounded-full bg-emerald-500/10 blur-3xl" />
      </div>
      <div className="relative mx-auto grid w-full max-w-md grid-cols-[minmax(0,1fr)] px-4 py-12 sm:py-20">
        <section className="rounded-[1.75rem] bg-[#0c1d33] p-6 shadow-2xl shadow-black/40 ring-1 ring-white/10 sm:p-8 animate-in fade-in slide-in-from-bottom-3 duration-500">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-purple-500/15 text-purple-300 ring-1 ring-purple-400/20">{icon}</span>
          <h1 className="mt-5 text-2xl font-bold tracking-tight">{title}</h1>
          <div className="mt-2 text-sm leading-relaxed text-white/65">{children}</div>
        </section>
      </div>
    </div>
  )
}
