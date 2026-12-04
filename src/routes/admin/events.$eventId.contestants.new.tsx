import ContestantAdminForm from "#/components/event/ContestantAdminForm";
import { getCategoriesFn } from "#/server/tenant-events";
import { createFileRoute } from "@tanstack/react-router";
import { FormSkeleton } from "#/components/ui/skeleton";

export const Route = createFileRoute("/admin/events/$eventId/contestants/new")({
  component: CreateContestant,
  loader: async ({ params }: any) => {
    const eventId = params.eventId;
    const result: any = await getCategoriesFn({ data: { eventId, page: 1, pageSize: 500, searchQuery: "" } } as any);
    const categories = (result?.categories ?? []).map((r: any) => ({ id: r.category.id, name: r.category.name }));
    // Pageants and reality shows: no category to pick (their hidden one is used).
    const withCategories = !(result?.categories ?? []).some((r: any) => r.category.isDefault);
    // Beauty pageants don't use taglines.
    const hideTagline = (result?.categories ?? []).some((r: any) => r.event?.eventType === 'pageant');
    return { categories, withCategories, hideTagline };
  },
  pendingComponent: () => <FormSkeleton />,
});

function CreateContestant() {
  const { eventId } = Route.useParams();
  const { categories, withCategories, hideTagline }: any = Route.useLoaderData();
  return <ContestantAdminForm data={{ data: null, categories, eventId, withCategories, hideTagline }} />;
}
