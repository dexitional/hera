import { ensurePublicData } from '#/lib/public-loader'
import { createFileRoute, Link } from '@tanstack/react-router'
import NomineeGrid from '#/components/event/NomineeGrid';
import { getPublicCategoryFn } from "#/server/tenant-events";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft, Clock, Users } from "lucide-react";
import moment from "moment";
import { PanelSkeleton } from "#/components/ui/skeleton";
import VotingClosedNotice from "#/components/event/VotingClosedNotice";

const categoryQueryOptions = (categoryId: any) => ({
  queryKey: ["category-page", categoryId],
  queryFn: () => getPublicCategoryFn({ data: categoryId } as any),
});

export const Route = createFileRoute(
  '/events/$eventId/categories/$categoryId/',
)({
  component: RouteComponent,
  loader: async ({ context, params }: any) => {
    const categoryId = params.categoryId;
    return await ensurePublicData(context.queryClient, categoryQueryOptions(categoryId));
  },
  pendingComponent: () => <PanelSkeleton />,
})

function RouteComponent() {
  const { eventId, categoryId } = Route.useParams();
  const { data: category }: any = useSuspenseQuery(categoryQueryOptions(categoryId));

  const daysLeft = category.event.endAt ? Math.max(moment(category.event.endAt).diff(moment(), "days"), 0) : null;

  return (
    <div className="min-h-screen bg-[#0d1f36] text-white antialiased font-sans">
      <main className="w-full">
        <section className="w-full max-w-7xl mx-auto px-4 sm:px-10 lg:px-12 pt-6 sm:pt-6 pb-8 animate-in fade-in slide-in-from-top-4 duration-500">
          <div className="flex flex-col sm:flex-row items-start gap-4">
            <div className="flex-1 min-w-0">
              {/* Back button on the same line as the title. */}
              <div className="flex items-center gap-3 mb-2">
                <Link
                  aria-label="Back"
                  className="p-2.5 shrink-0 rounded-2xl bg-slate-600/10 hover:bg-slate-600/20 transition-colors border border-slate-600/20 hover:border-slate-600/40 inline-flex"
                  to={category.isDefault ? "/events/$eventId" : "/events/$eventId/categories"}
                  params={{ eventId }}
                >
                  <ArrowLeft className="w-5 h-5 text-purple-400" />
                </Link>
                <h1
                  className="min-w-0 text-2xl md:text-3xl font-extrabold tracking-tight text-white leading-tight break-words"
                  style={{ fontFamily: "Inter, sans-serif" }}
                >
                  {category.name}
                </h1>
              </div>
              <p className="text-base text-zinc-400 mb-4 max-w-3xl">
                {category.description}
              </p>
              {category.event.isActive === false && <VotingClosedNotice className="mb-4 max-w-2xl" />}
              <div className="flex flex-col sm:flex-row items-start sm:items-center gap-3 sm:gap-4 text-sm text-zinc-400">
                <div className="flex flex-row items-center gap-3 sm:gap-4">
                  <span className="flex items-center gap-2">
                    <Users className="w-4 h-4" />
                    {category.contestants.length} {category.contestants.length === 1 ? "Nominee" : "Nominees"}
                  </span>
                  {daysLeft !== null && (
                    <div className="flex items-center gap-2 bg-slate-600/20 px-3 py-1.5 rounded-full backdrop-blur-sm">
                      <Clock className="w-4 h-4 text-purple-400" />
                      <span className="text-sm font-medium text-white">{daysLeft} days left</span>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </section>

        <NomineeGrid
          nominees={category.contestants.map((c: any) => ({ ...c, categoryId: category.id, categoryName: category.name }))}
          event={{ id: category.event.id, title: category.event.title, unitPrice: category.event.unitPrice, imageUrl: category.event.imageUrl }}
          emptyText="There are no nominees in this category at the moment."
          backdrop
          votingOpen={category.event.isActive !== false}
        />
      </main>
    </div>
  )
}
