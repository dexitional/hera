import { getActiveElectionsFn } from "#/server/tenant-elections";
import { useSuspenseQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import {
  ArrowRight,
  CalendarClock,
  CalendarX2,
  ChevronLeft,
  ChevronRight,
  Hourglass,
  ShieldCheck,
  Vote,
} from "lucide-react";
import moment from "moment";
import { z } from "zod";
import { CardGridSkeleton } from "#/components/ui/skeleton";
import { electionPhase, shortDuration, windowProgress, type ElectionPhase } from "#/lib/election-phase";
import { useNow } from "#/lib/use-now";

const searchSchema = z.object({
  page: z.coerce.number().int().min(1).optional(),
});

const electionsQueryOptions = (page: number) => ({
  queryKey: ["elections-page", page],
  queryFn: () => getActiveElectionsFn({ data: { page } } as any),
});

export const Route = createFileRoute("/elections")({
  component: RouteComponent,
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => search,
  loader: async ({ context, deps }) => {
    try {
      await context.queryClient.ensureQueryData(electionsQueryOptions(deps.page || 1));
    } catch {
      // getActiveElectionsFn is gated by arcjetMiddleware, which throws a
      // plain Error when Arcjet blocks the request (rate limit/bot/shield).
      // This is a public listing page bots hit constantly -- don't let an
      // unhandled throw here crash the whole page for them; the client
      // re-fetches on mount regardless (see index.tsx for the same fix).
    }
  },
  head: () => ({
    meta: [
      { title: "Elections | Heravote" },
      { name: "description", content: "Secure online elections run on Heravote. See which elections are open, upcoming or closed, and go to your ballot." },
    ],
  }),
  pendingComponent: () => (
    <div className="min-h-screen bg-[#0d1f36] text-white antialiased font-sans">
      <main className="w-full">
        <section className="w-full max-w-7xl mx-auto px-4 sm:px-10 lg:px-12 pt-6 sm:pt-10 lg:pt-14 pb-16">
          <CardGridSkeleton />
        </section>
      </main>
    </div>
  ),
});

type PublicElection = {
  id: string;
  tag: string;
  title: string;
  description: string;
  startAt: Date | string | null;
  endAt: Date | string | null;
  imageUrl: string | null;
  status: string;
};

function RouteComponent() {
  const { page } = Route.useSearch();
  const currentPage = page || 1;
  const { data }: any = useSuspenseQuery(electionsQueryOptions(currentPage));
  const now = useNow();
  const rows: PublicElection[] = data?.elections ?? [];
  const totalPages: number = Math.max(data?.pagination?.totalPages ?? 1, 1);
  const totalCount: number = data?.pagination?.totalCount ?? rows.length;

  return (
    <div className="min-h-screen bg-[#0d1f36] text-white antialiased font-sans">
      <main className="w-full">
        <section className="relative w-full max-w-7xl mx-auto px-4 sm:px-10 lg:px-12 pt-6 sm:pt-10 lg:pt-14 pb-10 animate-in fade-in slide-in-from-top-4 duration-500">
          <div aria-hidden className="pointer-events-none absolute -top-10 left-0 h-64 w-64 rounded-full bg-purple-600/20 blur-3xl" />
          <div className="relative text-left">
            <span className="inline-flex items-center gap-2 rounded-full border border-purple-500/20 bg-purple-500/10 px-3 py-1.5 text-xs font-medium text-purple-300">
              <ShieldCheck className="h-3.5 w-3.5" /> Secure, verifiable online voting
            </span>
            <h1 className="mt-4 text-3xl md:text-5xl font-extrabold tracking-tight text-white mb-4 leading-tight" style={{ fontFamily: "Inter, sans-serif" }}>
              Elections
            </h1>
            <p className="text-lg md:text-xl text-zinc-300 max-w-2xl">
              Organisation elections made public for eligible voters. Find yours, check when it opens and go straight to your ballot.
            </p>
            {totalCount > 0 && (
              <p className="mt-4 text-sm text-zinc-400">
                {totalCount.toLocaleString("en-GH")} {totalCount === 1 ? "election" : "elections"} · open elections first
              </p>
            )}
          </div>
        </section>

        <section className="w-full max-w-7xl mx-auto px-4 sm:px-10 lg:px-12 pb-24 animate-in fade-in duration-500 delay-150 fill-mode-both">
          {rows.length > 0 ? (
            <div className="grid gap-6 min-[48rem]:grid-cols-2 min-[64rem]:grid-cols-3 xl:grid-cols-4">
              {/* Not grid-cols-1 / md:/lg:grid-cols-*: the precompiled block at the end of
                  styles.css redefines those later in the utilities layer, where
                  they override the responsive column counts. */}
              {rows.map((row, index) => (
                <ElectionCard key={row.id} election={row} now={now} index={index} />
              ))}
            </div>
          ) : (
            <div className="flex items-center justify-center min-h-[40vh] py-16">
              <div className="flex flex-col items-center text-center gap-2 bg-slate-800/40 border border-slate-700/50 rounded-3xl px-12 py-10 max-w-sm animate-in fade-in zoom-in-95 duration-300">
                <Vote className="w-12 h-12 text-slate-400 mb-2" />
                <h2 className="text-xl font-bold text-white">No public elections</h2>
                <p className="text-sm text-zinc-400">There are no elections open to the public right now. If your organisation sent you a voting link, use that link to vote.</p>
              </div>
            </div>
          )}

          {totalPages > 1 && (
            <nav aria-label="Pages" className="flex items-center justify-center gap-4 mt-10">
              <Link
                to="/elections"
                search={{ page: Math.max(currentPage - 1, 1) }}
                disabled={currentPage <= 1}
                className="flex items-center gap-1 text-sm px-4 py-2 rounded-lg border border-slate-600/30 bg-slate-600/10 text-zinc-300 hover:bg-slate-600/20 transition-all aria-disabled:opacity-30 aria-disabled:pointer-events-none"
                aria-disabled={currentPage <= 1}
              >
                <ChevronLeft className="w-4 h-4" /> Previous
              </Link>
              <span className="text-sm text-zinc-400">
                Page <b className="text-white">{currentPage}</b> of <b className="text-white">{totalPages}</b>
              </span>
              <Link
                to="/elections"
                search={{ page: Math.min(currentPage + 1, totalPages) }}
                disabled={currentPage >= totalPages}
                className="flex items-center gap-1 text-sm px-4 py-2 rounded-lg border border-slate-600/30 bg-slate-600/10 text-zinc-300 hover:bg-slate-600/20 transition-all aria-disabled:opacity-30 aria-disabled:pointer-events-none"
                aria-disabled={currentPage >= totalPages}
              >
                Next <ChevronRight className="w-4 h-4" />
              </Link>
            </nav>
          )}
        </section>
      </main>
    </div>
  );
}

const PHASES: Record<ElectionPhase, { label: string; pill: string; dot: string; ring: string }> = {
  live: { label: "Live now", pill: "bg-emerald-500/90 text-white", dot: "bg-white", ring: "border-emerald-400/40 hover:border-emerald-300/70 shadow-emerald-500/10" },
  upcoming: { label: "Upcoming", pill: "bg-amber-400/95 text-[#1f1300]", dot: "bg-[#1f1300]", ring: "border-slate-600/25 hover:border-amber-300/50" },
  waiting: { label: "Opening soon", pill: "bg-sky-400/95 text-[#06202e]", dot: "bg-[#06202e]", ring: "border-slate-600/25 hover:border-sky-300/50" },
  suspended: { label: "Suspended", pill: "bg-rose-400/95 text-[#2a0710]", dot: "bg-[#2a0710]", ring: "border-slate-600/25 hover:border-rose-300/50" },
  closed: { label: "Closed", pill: "bg-slate-300/90 text-slate-800", dot: "bg-slate-600", ring: "border-slate-600/20 hover:border-slate-500/50" },
};

function ElectionCard({ election: e, now, index }: { election: PublicElection; now: Date; index: number }) {
  const phase = electionPhase(e, now);
  const look = PHASES[phase];
  const progress = windowProgress(e, now);
  const start = e.startAt ? new Date(e.startAt) : null;
  const end = e.endAt ? new Date(e.endAt) : null;
  const heading = e.tag?.replaceAll("-", " ");

  const timing =
    phase === "live" ? (end ? { icon: Hourglass, text: <>Closes in <b className="text-white">{shortDuration(end.getTime() - now.getTime())}</b> · {moment.utc(end).format("HH:mm [GMT]")}</> } : { icon: Hourglass, text: <>Voting is open</> })
    : phase === "upcoming" && start ? { icon: CalendarClock, text: <>Opens in <b className="text-white">{shortDuration(start.getTime() - now.getTime())}</b> · {moment.utc(start).format("D MMM, HH:mm [GMT]")}</> }
    : phase === "waiting" ? { icon: CalendarClock, text: <>Waiting for the organiser to open voting</> }
    : phase === "suspended" ? { icon: CalendarClock, text: <>Voting is on hold</> }
    : { icon: CalendarX2, text: <>Closed{end && end < now ? <> {moment.utc(end).format("D MMM YYYY, HH:mm [GMT]")}</> : null}</> };

  return (
    <Link
      to="/vote/election"
      search={{ page: e.tag }}
      aria-label={`${e.title}: ${look.label}`}
      style={{ animationDelay: `${Math.min(index, 8) * 60}ms`, animationDuration: "500ms" }}
      className={`group relative flex flex-col overflow-hidden rounded-3xl border bg-linear-to-b from-slate-600/15 to-slate-900/20 shadow-lg backdrop-blur-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-purple-400 animate-in fade-in slide-in-from-bottom-2 fill-mode-both ${look.ring}`}
    >
      {/* Cover */}
      <div className="relative h-[14rem] sm:h-[17rem] w-full overflow-hidden bg-linear-to-br from-purple-700/40 via-slate-700/30 to-[#0d1f36]">
        {e.imageUrl ? (
          <img
            src={e.imageUrl}
            alt=""
            loading={index < 4 ? "eager" : "lazy"}
            decoding="async"
            className={`absolute inset-0 h-full w-full object-cover object-top transition-transform duration-700 group-hover:scale-105 ${phase === "closed" ? "grayscale-[60%]" : ""}`}
          />
        ) : (
          <div className="absolute inset-0 flex items-center justify-center">
            <Vote className="h-12 w-12 text-purple-200/40" />
          </div>
        )}
        <div className="absolute inset-0 bg-linear-to-t from-[#0b1a2e] via-[#0b1a2e]/30 to-transparent" />
        <span className={`absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-bold uppercase tracking-wide shadow-lg ${look.pill}`}>
          <span className="relative flex h-1.5 w-1.5">
            {phase === "live" && <span className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${look.dot}`} />}
            <span className={`relative inline-flex h-1.5 w-1.5 rounded-full ${look.dot}`} />
          </span>
          {look.label}
        </span>
        {heading && (
          <p className="absolute bottom-3 left-4 right-4 truncate text-[11px] font-semibold uppercase tracking-[0.14em] text-purple-200/90">
            {heading}
          </p>
        )}
      </div>

      {/* Body */}
      <div className="flex flex-1 flex-col gap-4 p-5">
        <div>
          <h2 className="line-clamp-2 text-lg font-extrabold leading-snug text-white transition-colors group-hover:text-purple-300">{e.title}</h2>
          {e.description && <p className="mt-1 line-clamp-2 text-sm text-zinc-400">{e.description}</p>}
        </div>

        {/* Countdown + voting window */}
        <div>
          <p className="flex items-center gap-2 text-sm text-zinc-300" suppressHydrationWarning>
            <timing.icon className={`h-4 w-4 shrink-0 ${phase === "live" ? "text-emerald-300" : "text-purple-300"}`} />
            <span>{timing.text}</span>
          </p>
          {phase === "live" && progress !== null && (
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="Voting window used" aria-valuenow={Math.round(progress * 100)} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-linear-to-r from-purple-500 to-emerald-400 transition-[width] duration-700" style={{ width: `${Math.max(progress * 100, 2)}%` }} />
            </div>
          )}
        </div>

        {/* Call to action */}
        <span
          className={`mt-auto inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl text-sm font-bold transition-all duration-300 group-active:scale-[0.98] ${
            phase === "live"
              ? "bg-[#E3F09B] text-[#131313] shadow-[5px_5px_10px_rgba(0,0,0,0.116)] group-hover:bg-[#c0ff14]"
              : "border border-white/15 bg-white/5 text-zinc-200 group-hover:bg-white/10"
          }`}
        >
          {phase === "live" ? <><Vote className="h-4 w-4" /> Vote now</> : phase === "closed" ? "View election" : "See details"}
          <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
        </span>
      </div>
    </Link>
  );
}
